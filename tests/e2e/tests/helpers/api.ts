import type { APIRequestContext } from "@playwright/test";

export interface ApiClient {
  post<T = unknown>(path: string, body?: unknown): Promise<T>;
  patch<T = unknown>(path: string, body?: unknown): Promise<T>;
  delete<T = unknown>(path: string): Promise<T>;
  get<T = unknown>(path: string): Promise<T>;
}

export function makeApi(request: APIRequestContext, baseUrl: string): ApiClient {
  const url = (p: string) => `${baseUrl}${p}`;
  const handle = async (res: { ok(): boolean; status(): number; text(): Promise<string>; json(): Promise<unknown> }) => {
    if (!res.ok()) {
      throw new Error(`API ${res.status()}: ${await res.text()}`);
    }
    return res.json();
  };
  return {
    async post<T>(path: string, body?: unknown): Promise<T> {
      const res = await request.post(url(path), {
        data: body ?? {},
        headers: { "content-type": "application/json" },
      });
      return (await handle(res)) as T;
    },
    async patch<T>(path: string, body?: unknown): Promise<T> {
      const res = await request.patch(url(path), {
        data: body ?? {},
        headers: { "content-type": "application/json" },
      });
      return (await handle(res)) as T;
    },
    async delete<T>(path: string): Promise<T> {
      const res = await request.delete(url(path));
      return (await handle(res)) as T;
    },
    async get<T>(path: string): Promise<T> {
      const res = await request.get(url(path));
      return (await handle(res)) as T;
    },
  };
}

// ---------------------------------------------------------------------------
// CSV builder — emits a minimal Google Ads-flavoured CSV that the project's
// `parseCsv` can consume. One row per (date,campaign).
// ---------------------------------------------------------------------------

export interface CsvRow {
  date: string; // YYYY-MM-DD inside the target ISO week
  campaignId: string;
  campaignName: string;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
}

export function buildGoogleCsv(rows: CsvRow[]): string {
  const header = ["Dia", "Campanha", "ID da campanha", "Custo", "Impr.", "Cliques", "Conversões"];
  const lines = ["Relatório semanal — Google Ads", header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.date,
        JSON.stringify(r.campaignName),
        r.campaignId,
        r.cost.toFixed(2).replace(".", ","),
        r.impressions,
        r.clicks,
        r.conversions,
      ].join(","),
    );
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Domain wrappers — create entities through the public REST surface.
// ---------------------------------------------------------------------------

export interface FixtureIds {
  clientId: string;
  productId: string;
  objectiveId: string;
  vehicleId: string;
}

export async function createFixture(
  api: ApiClient,
  suffix: string,
): Promise<FixtureIds> {
  const client = await api.post<{ id: string }>("/api/clients", {
    name: `WoW E2E Client ${suffix}`,
  });
  const product = await api.post<{ id: string }>("/api/products", {
    clientId: client.id,
    name: `WoW E2E Produto ${suffix}`,
  });
  const objective = await api.post<{ id: string }>("/api/objectives", {
    name: `WoW E2E Obj ${suffix}`,
  });
  const vehicle = await api.post<{ id: string }>("/api/vehicles", {
    name: `WoW E2E Veh ${suffix}`,
  });
  return {
    clientId: client.id,
    productId: product.id,
    objectiveId: objective.id,
    vehicleId: vehicle.id,
  };
}

export async function deleteFixture(api: ApiClient, ids: FixtureIds): Promise<void> {
  // Deleting the client cascades through products → weeks/campaigns →
  // imports → records. Objectives + vehicles are user-scoped, so wipe them
  // explicitly. Swallow individual errors so cleanup is best-effort.
  try { await api.delete(`/api/clients/${ids.clientId}`); } catch {}
  try { await api.delete(`/api/objectives/${ids.objectiveId}`); } catch {}
  try { await api.delete(`/api/vehicles/${ids.vehicleId}`); } catch {}
}

// ---------------------------------------------------------------------------
// CSV import: preview + confirm.
// ---------------------------------------------------------------------------

interface PreviewCampaign {
  platformCampaignId: string | null;
  campaignNameRaw: string;
  ignoredByDefault: boolean;
  metrics: Record<string, unknown>;
  existingCampaign: { id: string } | null;
}

interface PreviewResponse {
  platform: string;
  isoWeek: number;
  year: number;
  weekStart: string;
  weekEnd: string;
  periodStart: string;
  periodEnd: string;
  warnings: string[];
  campaigns: PreviewCampaign[];
}

export interface ImportedWeek {
  isoWeek: number;
  year: number;
  weekStart: string;
  weekEnd: string;
}

/**
 * Drives the full preview → confirm import pipeline for a single CSV.
 * Returns the (year, isoWeek) the API decided this CSV belongs to.
 */
export async function importCsv(
  api: ApiClient,
  fx: FixtureIds,
  csvText: string,
): Promise<ImportedWeek> {
  const preview = await api.post<PreviewResponse>("/api/imports/preview", {
    clientId: fx.clientId,
    platform: "google",
    csvText,
  });

  const bindings = preview.campaigns.map((c) => ({
    platformCampaignId: c.platformCampaignId,
    campaignNameRaw: c.campaignNameRaw,
    ignored: false,
    existingCampaignId: c.existingCampaign?.id ?? null,
    newCampaign: c.existingCampaign
      ? null
      : {
          productId: fx.productId,
          objectiveId: fx.objectiveId,
          vehicleId: fx.vehicleId,
          name: c.campaignNameRaw,
        },
  }));

  const records = preview.campaigns.map((c) => ({
    platformCampaignId: c.platformCampaignId,
    campaignNameRaw: c.campaignNameRaw,
    ...(c.metrics as object),
  }));

  await api.post("/api/imports/confirm", {
    clientId: fx.clientId,
    platform: "google",
    isoWeek: preview.isoWeek,
    year: preview.year,
    weekStart: preview.weekStart,
    weekEnd: preview.weekEnd,
    periodStart: preview.periodStart,
    periodEnd: preview.periodEnd,
    overwrite: true,
    bindings,
    records,
  });

  return {
    isoWeek: preview.isoWeek,
    year: preview.year,
    weekStart: preview.weekStart,
    weekEnd: preview.weekEnd,
  };
}

// ---------------------------------------------------------------------------
// Week status helpers — exercise the real PATCH /weeks/:id endpoint.
// ---------------------------------------------------------------------------

export interface WeekRow {
  id: string;
  year: number;
  isoWeek: number;
  status: "pendente" | "importada" | "sem_veiculacao";
}

export async function listWeeks(api: ApiClient, productId: string): Promise<WeekRow[]> {
  return api.get<WeekRow[]>(`/api/weeks?productId=${encodeURIComponent(productId)}`);
}

export async function setWeekStatus(
  api: ApiClient,
  weekId: string,
  status: WeekRow["status"],
): Promise<void> {
  await api.patch(`/api/weeks/${weekId}`, { status });
}
