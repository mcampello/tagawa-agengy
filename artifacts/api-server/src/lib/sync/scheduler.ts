import {
  db,
  syncSettingsTable,
  syncRunsTable,
  clientsTable,
  productsTable,
  alertsTable,
  type SyncSettings,
} from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { isoWeekRange } from "@workspace/csv-parser";
import { metaAdapter } from "../ingestion/meta-adapter";
import { TokenInvalidError } from "../ingestion/types";
import { computeNextRunAtForClient, effectiveWindowForClient, rangeForWindow, getOrCreateSettings } from "./settings";
import { persistAutoConfirm } from "./persist";
import { logger } from "../logger";

const TICK_MS = 60_000;
const TOKEN_CHECK_MS = 30 * 60_000;

let timer: NodeJS.Timeout | null = null;
let tokenTimer: NodeJS.Timeout | null = null;
interface UserClientWithSettings {
  userId: string;
  settings: SyncSettings;
  clients: Array<typeof clientsTable.$inferSelect>;
}

async function loadAllUsersWithAutoSync(): Promise<UserClientWithSettings[]> {
  // Discover users from BOTH existing sync_settings rows AND the set of users
  // who currently own at least one auto-sync-eligible client. This way users
  // who never visited /sync/configuracoes still get the system defaults
  // applied automatically (lazily inserted via getOrCreateSettings).
  const eligible = await db
    .selectDistinct({ userId: clientsTable.userId })
    .from(clientsTable)
    .where(and(
      eq(clientsTable.metaAutoSyncEnabled, true),
    ));
  const fromSettings = await db.select({ userId: syncSettingsTable.userId }).from(syncSettingsTable);
  const userIds = Array.from(new Set([...eligible.map((e) => e.userId), ...fromSettings.map((s) => s.userId)]));

  const out: UserClientWithSettings[] = [];
  for (const userId of userIds) {
    const settings = await getOrCreateSettings(userId);
    const clients = await db
      .select()
      .from(clientsTable)
      .where(and(
        eq(clientsTable.userId, userId),
        eq(clientsTable.metaAutoSyncEnabled, true),
      ));
    const filtered = clients.filter((c) => !!c.metaAdAccountId);
    if (filtered.length > 0) out.push({ userId, settings, clients: filtered });
  }
  return out;
}

const lastRunByClient = new Map<string, number>();

async function tick() {
  try {
    const now = new Date();
    const groups = await loadAllUsersWithAutoSync();
    for (const g of groups) {
      // Per-client schedule (with override fallback to user defaults).
      for (const c of g.clients) {
        const next = computeNextRunAtForClient(g.settings, c, new Date(now.getTime() - 24 * 60 * 60_000));
        const due = Math.abs(now.getTime() - next.getTime()) < 90_000;
        if (!due) continue;
        const last = lastRunByClient.get(c.id) ?? 0;
        if (now.getTime() - last < 5 * 60_000) continue;
        lastRunByClient.set(c.id, now.getTime());

        const window = effectiveWindowForClient(g.settings, c);
        const weeks = rangeForWindow(window, now);
        logger.info({ userId: g.userId, clientId: c.id, weeks: weeks.length, window }, "Scheduled sync tick (client)");
        for (const w of weeks) {
          await runOneAuto(g.userId, c, w.year, w.isoWeek).catch((err) => {
            logger.error({ err, clientId: c.id }, "Scheduled run failed");
          });
        }
      }
    }
  } catch (err) {
    logger.error({ err }, "Scheduler tick error");
  }
}

async function runOneAuto(
  userId: string,
  client: typeof clientsTable.$inferSelect,
  year: number,
  isoWeek: number,
) {
  if (!client.metaAdAccountId) return;
  const range = isoWeekRange(year, isoWeek);

  const [run] = await db
    .insert(syncRunsTable)
    .values({
      userId,
      clientId: client.id,
      productId: null,
      platform: "meta",
      year,
      isoWeek,
      source: "auto",
      triggeredBy: null,
      status: "running",
    })
    .returning();

  try {
    const fetched = await metaAdapter.fetchCampaignsForRange(client.metaAdAccountId, {
      year, isoWeek, weekStart: range.start, weekEnd: range.end,
    }, userId);
    const result = await persistAutoConfirm({
      userId,
      clientId: client.id,
      platform: "meta",
      year, isoWeek,
      weekStart: range.start, weekEnd: range.end,
      fetched,
      weekStatus: "importada",
    });

    await db
      .update(syncRunsTable)
      .set({
        status: result.skipped > 0 ? "partial" : "success",
        finishedAt: new Date(),
        summary: {
          fetched: fetched.records.length,
          imported: result.imported,
          skipped: result.skipped,
          unmappedSkipped: result.skipped,
          unmappedExtIds: result.unmappedExtIds.slice(0, 50),
        },
      })
      .where(eq(syncRunsTable.id, run.id));
  } catch (err) {
    const isToken = err instanceof TokenInvalidError;
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(syncRunsTable)
      .set({ status: "failed", finishedAt: new Date(), errorMessage: message })
      .where(eq(syncRunsTable.id, run.id));
    if (isToken) {
      await db
        .update(syncSettingsTable)
        .set({ tokenStatus: "invalid", tokenStatusCheckedAt: new Date(), tokenStatusMessage: message })
        .where(eq(syncSettingsTable.userId, userId));
    }
    // Surface failure as alerts on each product of this client so it shows up on the home/overview.
    try {
      const prods = await db.select().from(productsTable).where(eq(productsTable.clientId, client.id));
      if (prods.length > 0) {
        await db.insert(alertsTable).values(prods.map((p) => ({
          productId: p.id,
          weekId: null,
          campaignId: null,
          kind: "auto_sync_failed",
          level: "critical",
          title: isToken ? "Token Meta inválido" : "Sincronização automática falhou",
          message: `Sem dados para semana ${isoWeek}/${year} — ${message}`,
          payload: { clientId: client.id, year, isoWeek, syncRunId: run.id, isToken },
        })));
      }
    } catch (alertErr) {
      logger.error({ err: alertErr }, "Failed to insert auto-sync alert");
    }
  }
}

async function checkToken() {
  try {
    // Token can be per-user (DB) — test each user's row independently so the
    // chip in the UI reflects that user's actual token, not a shared one.
    const settings = await db.select({ userId: syncSettingsTable.userId }).from(syncSettingsTable);
    for (const s of settings) {
      const result = await metaAdapter.testConnection(null, s.userId);
      const status = result.tokenStatus === "ok" ? "ok" : (result.tokenStatus === "missing" ? "invalid" : result.tokenStatus);
      await db
        .update(syncSettingsTable)
        .set({ tokenStatus: status, tokenStatusCheckedAt: new Date(), tokenStatusMessage: result.message })
        .where(eq(syncSettingsTable.userId, s.userId));
    }
  } catch (err) {
    logger.error({ err }, "Token check error");
  }
}

export function startScheduler() {
  if (timer) return;
  timer = setInterval(tick, TICK_MS);
  tokenTimer = setInterval(checkToken, TOKEN_CHECK_MS);
  // Fire token check immediately at boot.
  checkToken().catch(() => {});
  logger.info({ tickMs: TICK_MS }, "Sync scheduler started");
}

export function stopScheduler() {
  if (timer) { clearInterval(timer); timer = null; }
  if (tokenTimer) { clearInterval(tokenTimer); tokenTimer = null; }
}
