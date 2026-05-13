import type { ParsedRecord } from "@workspace/csv-parser";
import {
  type IngestionAdapter,
  type IngestionFetchResult,
  type IngestionTestResult,
  type FetchRange,
  TokenInvalidError,
  AdapterRequestError,
} from "./types";
import { actionTypesForObjective, isKnownObjective } from "./objective-mapping";

const META_API_BASE = "https://graph.facebook.com/v20.0";

interface MetaInsightAction {
  action_type: string;
  value: string;
}

interface MetaInsightRow {
  campaign_id: string;
  campaign_name: string;
  objective?: string;
  effective_status?: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  ctr?: string;
  cpm?: string;
  cpc?: string;
  reach?: string;
  actions?: MetaInsightAction[];
  cost_per_action_type?: MetaInsightAction[];
  date_start?: string;
  date_stop?: string;
}

interface MetaCampaignRow {
  id: string;
  name: string;
  objective?: string;
  effective_status?: string;
  daily_budget?: string;
  lifetime_budget?: string;
}

interface MetaAccountRow {
  id: string;
  name?: string;
  account_id?: string;
  currency?: string;
}

interface MetaPagedResponse<T> {
  data: T[];
  paging?: {
    next?: string;
    cursors?: { after?: string; before?: string };
  };
  error?: { message: string; code: number; type?: string };
}

async function getToken(userId?: string): Promise<string | null> {
  // Prefer per-user DB-stored token (editable via UI) over env var.
  // SECURITY: only read DB token when we have a specific userId — never do a
  // global scan, otherwise we could hand a different tenant's token to a
  // caller that didn't authenticate as that user.
  if (userId) {
    try {
      const { db, syncSettingsTable } = await import("@workspace/db");
      const { eq } = await import("drizzle-orm");
      const rows = await db
        .select({ t: syncSettingsTable.metaSystemUserToken })
        .from(syncSettingsTable)
        .where(eq(syncSettingsTable.userId, userId));
      for (const r of rows) {
        if (r.t && r.t.trim()) return r.t.trim();
      }
    } catch { /* fall back to env */ }
  }
  const t = process.env.META_SYSTEM_USER_TOKEN;
  return t && t.trim() ? t.trim() : null;
}

function normalizeAccountId(id: string): string {
  const trimmed = id.trim();
  if (!trimmed) return trimmed;
  return trimmed.startsWith("act_") ? trimmed : `act_${trimmed}`;
}

async function metaFetch<T>(url: string, token: string, attempt = 0): Promise<MetaPagedResponse<T>> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 429 || res.status === 500 || res.status === 503) {
    if (attempt < 3) {
      const delay = 500 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, delay));
      return metaFetch<T>(url, token, attempt + 1);
    }
  }
  const text = await res.text();
  let json: MetaPagedResponse<T>;
  try {
    json = JSON.parse(text) as MetaPagedResponse<T>;
  } catch {
    throw new AdapterRequestError(`Resposta inválida da Meta (HTTP ${res.status})`, res.status);
  }
  if (json.error) {
    if (json.error.code === 190 || json.error.code === 102 || json.error.code === 463) {
      throw new TokenInvalidError(json.error.message);
    }
    throw new AdapterRequestError(json.error.message, res.status);
  }
  return json;
}

async function metaFetchAll<T>(initialUrl: string, token: string): Promise<T[]> {
  const out: T[] = [];
  let url: string | undefined = initialUrl;
  let pages = 0;
  while (url && pages < 50) {
    const resp: MetaPagedResponse<T> = await metaFetch<T>(url, token);
    out.push(...resp.data);
    url = resp.paging?.next;
    pages++;
  }
  return out;
}

export class MetaAdapter implements IngestionAdapter {
  readonly platform = "meta" as const;

  // Inspect the token's data_access_expires_at via debug_token. Returns
  // "expiring_soon" when expiry is within the next 14 days, "ok" otherwise,
  // and null when the inspection cannot be performed (network/permissions).
  private async classifyTokenExpiry(token: string): Promise<{ status: "ok" | "expiring_soon"; message: string | null } | null> {
    try {
      const url = `${META_API_BASE}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(token)}`;
      const resp = await metaFetch<{ data?: { data_access_expires_at?: number; expires_at?: number; is_valid?: boolean } }>(url, token) as unknown as {
        data?: { data_access_expires_at?: number; expires_at?: number; is_valid?: boolean };
      };
      const data = resp.data ?? {};
      const candidates = [data.data_access_expires_at, data.expires_at].filter((v): v is number => typeof v === "number" && v > 0);
      if (candidates.length === 0) return { status: "ok", message: null };
      const earliestSec = Math.min(...candidates);
      const now = Math.floor(Date.now() / 1000);
      const daysLeft = Math.floor((earliestSec - now) / 86400);
      if (daysLeft <= 14) {
        return { status: "expiring_soon", message: `Token expira em ${Math.max(0, daysLeft)} dias.` };
      }
      return { status: "ok", message: null };
    } catch {
      return null;
    }
  }

  async testConnection(adAccountId: string | null, userId?: string): Promise<IngestionTestResult> {
    const token = await getToken(userId);
    if (!token) {
      return {
        ok: false,
        accountName: null,
        accountId: null,
        currency: null,
        tokenStatus: "missing",
        message: "Token do Sistema Meta não configurado (META_SYSTEM_USER_TOKEN).",
      };
    }
    if (!adAccountId) {
      // Token-only check: probe /me
      try {
        const url = `${META_API_BASE}/me?fields=id,name`;
        const resp: { name?: string } = await metaFetch<MetaAccountRow>(url, token) as unknown as { name?: string };
        const expiry = await this.classifyTokenExpiry(token);
        return {
          ok: true,
          accountName: null,
          accountId: null,
          currency: null,
          tokenStatus: expiry?.status ?? "ok",
          message: expiry?.message ?? `Token válido (${resp.name ?? "OK"}).`,
        };
      } catch (err) {
        if (err instanceof TokenInvalidError) {
          return { ok: false, accountName: null, accountId: null, currency: null, tokenStatus: "invalid", message: err.message };
        }
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, accountName: null, accountId: null, currency: null, tokenStatus: "invalid", message: msg };
      }
    }
    const acct = normalizeAccountId(adAccountId);
    try {
      const url = `${META_API_BASE}/${acct}?fields=id,name,account_id,currency`;
      const resp = (await metaFetch<MetaAccountRow>(url, token)) as unknown as MetaAccountRow;
      const expiry = await this.classifyTokenExpiry(token);
      return {
        ok: true,
        accountName: resp.name ?? null,
        accountId: resp.account_id ?? acct.replace(/^act_/, ""),
        currency: resp.currency ?? null,
        tokenStatus: expiry?.status ?? "ok",
        message: expiry?.message ?? null,
      };
    } catch (err) {
      if (err instanceof TokenInvalidError) {
        return { ok: false, accountName: null, accountId: null, currency: null, tokenStatus: "invalid", message: err.message };
      }
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, accountName: null, accountId: null, currency: null, tokenStatus: "invalid", message: msg };
    }
  }

  // Convenience alias matching the IngestionAdapter contract; for Meta the
  // insights are merged into fetchCampaignsForRange already.
  async fetchInsightsForRange(adAccountId: string, range: FetchRange, userId?: string): Promise<IngestionFetchResult> {
    return this.fetchCampaignsForRange(adAccountId, range, userId);
  }

  async fetchCampaignsForRange(adAccountId: string, range: FetchRange, userId?: string): Promise<IngestionFetchResult> {
    const token = await getToken(userId);
    if (!token) {
      throw new TokenInvalidError("Token do Sistema Meta não configurado (META_SYSTEM_USER_TOKEN).");
    }
    const acct = normalizeAccountId(adAccountId);
    const warnings: string[] = [];

    // Mock mode: useful for tests / when no token is set in dev. Triggered by
    // setting META_SYSTEM_USER_TOKEN=mock. Hard-disabled in production so a
    // misconfigured prod env can never silently inject fabricated data.
    if (token === "mock" && process.env.NODE_ENV !== "production") {
      const records: ParsedRecord[] = [
        {
          platformCampaignId: "mock_1",
          campaignNameRaw: `[TW][Lead Form][Mock] ${range.weekStart}`,
          status: "ACTIVE",
          spend: 1234.56,
          impressions: 50000,
          clicks: 800,
          ctr: 1.6,
          cpm: 24.69,
          cpc: 1.54,
          conversions: 25,
          costPerConversion: 49.38,
          reach: 30000,
          budget: 100,
        },
      ];
      return { records, warnings: ["Modo mock ativo (META_SYSTEM_USER_TOKEN=mock)."] };
    }

    // 1. Fetch campaign metadata (objective, status, budget) for the account.
    const campaignsUrl =
      `${META_API_BASE}/${acct}/campaigns?fields=id,name,objective,effective_status,daily_budget,lifetime_budget&limit=200`;
    const campaigns = await metaFetchAll<MetaCampaignRow>(campaignsUrl, token);
    const meta = new Map<string, MetaCampaignRow>();
    for (const c of campaigns) meta.set(c.id, c);

    // 2. Fetch insights for the date range, broken down by campaign.
    const params = new URLSearchParams({
      level: "campaign",
      time_range: JSON.stringify({ since: range.weekStart, until: range.weekEnd }),
      time_increment: "all_days",
      fields: "campaign_id,campaign_name,objective,spend,impressions,clicks,ctr,cpm,cpc,reach,actions,cost_per_action_type,date_start,date_stop",
      limit: "500",
    });
    const insightsUrl = `${META_API_BASE}/${acct}/insights?${params.toString()}`;
    const insights = await metaFetchAll<MetaInsightRow>(insightsUrl, token);

    // Currency check: warn if account currency is not BRL.
    try {
      const acctUrl = `${META_API_BASE}/${acct}?fields=currency`;
      const acctResp = (await metaFetch<MetaAccountRow>(acctUrl, token)) as unknown as { currency?: string };
      if (acctResp.currency && acctResp.currency.toUpperCase() !== "BRL") {
        warnings.push(`Conta de anúncios em ${acctResp.currency} (esperado BRL). Valores podem precisar de conversão.`);
      }
    } catch { /* non-fatal */ }

    const unknownObjectives = new Set<string>();
    const records: ParsedRecord[] = insights.map((row) => {
      const campMeta = meta.get(row.campaign_id);
      const objective = row.objective ?? campMeta?.objective ?? null;
      const targetTypes = actionTypesForObjective(objective);
      if (objective && !isKnownObjective(objective)) {
        unknownObjectives.add(objective);
      }
      let conversions = 0;
      if (row.actions && row.actions.length > 0) {
        if (targetTypes && targetTypes.length > 0) {
          // Pick the first preferred action_type that is present in the row.
          for (const t of targetTypes) {
            const a = row.actions.find((x) => x.action_type === t);
            if (a) { conversions = Number(a.value); break; }
          }
        } else if (targetTypes && targetTypes.length === 0) {
          // Known awareness/reach objective: no conversion action by design.
          conversions = 0;
        } else {
          // Unknown objective: sum all actions as best-effort.
          conversions = row.actions.reduce((sum, a) => sum + Number(a.value || 0), 0);
        }
      }

      const spend = Number(row.spend ?? 0);
      const impressions = Number(row.impressions ?? 0);
      const clicks = Number(row.clicks ?? 0);
      const ctr = row.ctr != null ? Number(row.ctr) : null;
      const cpm = row.cpm != null ? Number(row.cpm) : null;
      const cpc = row.cpc != null ? Number(row.cpc) : null;
      const reach = row.reach != null ? Number(row.reach) : null;
      const costPerConversion = conversions > 0 ? spend / conversions : null;

      let budget: number | null = null;
      if (campMeta?.daily_budget) budget = Number(campMeta.daily_budget) / 100;
      else if (campMeta?.lifetime_budget) budget = Number(campMeta.lifetime_budget) / 100;

      return {
        platformCampaignId: row.campaign_id,
        campaignNameRaw: row.campaign_name ?? campMeta?.name ?? row.campaign_id,
        status: row.effective_status ?? campMeta?.effective_status ?? null,
        spend,
        impressions,
        clicks,
        ctr,
        cpm,
        cpc,
        conversions,
        costPerConversion,
        reach,
        budget,
      };
    });

    // Per requisito de produto: trazer apenas campanhas ATIVAS no período
    // requisitado (i.e., que tiveram entrega/insights na janela). Campanhas
    // sem dados de insight no período são consideradas "inativas no período"
    // e não entram no resultado — evita poluir a UI de mapeamento com
    // dezenas de campanhas paradas.

    if (insights.length === 0) {
      warnings.push("Nenhuma campanha com entrega no período.");
    } else {
      // Zero-week warning: when total spend across all campaigns is exactly 0.
      const totalSpend = records.reduce((s, r) => s + (r.spend ?? 0), 0);
      if (totalSpend === 0) {
        warnings.push("Dados zerados na semana inteira (gasto total = R$ 0). Verifique entrega/atribuição.");
      }
    }
    if (unknownObjectives.size > 0) {
      warnings.push(
        `Objetivo(s) Meta não mapeado(s): ${Array.from(unknownObjectives).join(", ")}. ` +
        `Conversões foram contabilizadas como soma de todas as ações — confira o mapeamento em objective-mapping.ts.`
      );
    }

    return { records, warnings };
  }
}

export const metaAdapter = new MetaAdapter();
