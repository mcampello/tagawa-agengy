import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  syncSettingsTable,
  syncRunsTable,
  clientsTable,
  productsTable,
  objectivesTable,
  vehiclesTable,
  campaignsTable,
} from "@workspace/db";
import {
  UpdateSyncSettingsBody,
  TestMetaConnectionBody as MetaTestBody,
  PreviewImportFromSourceBody as PreviewFromSourceBody,
} from "@workspace/api-zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";
import { metaAdapter } from "../lib/ingestion/meta-adapter";
import { TokenInvalidError } from "../lib/ingestion/types";
import { isoWeekRange } from "@workspace/csv-parser";
import { getOrCreateSettings, computeNextRunAt, computeNextRunAtForClient } from "../lib/sync/settings";
import { buildDiffAgainstLastImport } from "../lib/sync/preview-from-source";
import { persistAutoConfirm } from "../lib/sync/persist";

const router: IRouter = Router();
router.use(requireAuth);

async function userOwnsClient(userId: string, clientId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: clientsTable.id })
    .from(clientsTable)
    .where(and(eq(clientsTable.id, clientId), eq(clientsTable.userId, userId)));
  return !!row;
}

function tokenIsConfigured(dbToken: string | null | undefined): boolean {
  if (dbToken && dbToken.trim()) return true;
  const env = process.env.META_SYSTEM_USER_TOKEN;
  return !!(env && env.trim());
}

router.get("/settings/sync", async (req: Request, res: Response) => {
  const s = await getOrCreateSettings(req.user!.id);
  const next = computeNextRunAt(s);
  res.json({
    autoSyncDayOfWeek: s.autoSyncDayOfWeek,
    autoSyncHour: s.autoSyncHour,
    autoSyncMinute: s.autoSyncMinute,
    autoSyncWindow: s.autoSyncWindow,
    timezone: s.timezone,
    metaAllowCsvFallback: s.metaAllowCsvFallback,
    metaSystemUserTokenConfigured: tokenIsConfigured(s.metaSystemUserToken),
    tokenStatus: s.tokenStatus,
    tokenStatusCheckedAt: s.tokenStatusCheckedAt,
    tokenStatusMessage: s.tokenStatusMessage,
    nextRunAt: next.toISOString(),
  });
});

router.put("/settings/sync", async (req: Request, res: Response) => {
  const body = UpdateSyncSettingsBody.parse(req.body);
  await getOrCreateSettings(req.user!.id);
  // Normalize token: trim + treat empty string as null (clears the value).
  const patch: Record<string, unknown> = { ...body, updatedAt: new Date() };
  if ("metaSystemUserToken" in body) {
    const t = typeof body.metaSystemUserToken === "string" ? body.metaSystemUserToken.trim() : body.metaSystemUserToken;
    patch.metaSystemUserToken = t ? t : null;
  }
  const [updated] = await db
    .update(syncSettingsTable)
    .set(patch)
    .where(eq(syncSettingsTable.userId, req.user!.id))
    .returning();
  const next = computeNextRunAt(updated);
  res.json({
    autoSyncDayOfWeek: updated.autoSyncDayOfWeek,
    autoSyncHour: updated.autoSyncHour,
    autoSyncMinute: updated.autoSyncMinute,
    autoSyncWindow: updated.autoSyncWindow,
    timezone: updated.timezone,
    metaAllowCsvFallback: updated.metaAllowCsvFallback,
    metaSystemUserTokenConfigured: tokenIsConfigured(updated.metaSystemUserToken),
    tokenStatus: updated.tokenStatus,
    tokenStatusCheckedAt: updated.tokenStatusCheckedAt,
    tokenStatusMessage: updated.tokenStatusMessage,
    nextRunAt: next.toISOString(),
  });
});

router.post("/clients/:id/meta/test", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!(await userOwnsClient(req.user!.id, id))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const body = MetaTestBody.parse(req.body ?? {});
  const adAcct = body.metaAdAccountId ?? null;
  const result = await metaAdapter.testConnection(adAcct, req.user!.id);
  // Update token status snapshot.
  await getOrCreateSettings(req.user!.id);
  await db
    .update(syncSettingsTable)
    .set({
      tokenStatus: result.tokenStatus === "ok" ? "ok" : (result.tokenStatus === "missing" ? "invalid" : result.tokenStatus),
      tokenStatusCheckedAt: new Date(),
      tokenStatusMessage: result.message,
    })
    .where(eq(syncSettingsTable.userId, req.user!.id));
  res.json(result);
});

router.get("/sync-runs", async (req: Request, res: Response) => {
  const limit = Math.min(Number(req.query.limit ?? 50), 200);
  const clientId = (req.query.clientId as string | undefined) || null;
  const productId = (req.query.productId as string | undefined) || null;
  const status = (req.query.status as string | undefined) || null;
  const source = (req.query.source as string | undefined) || null;
  const conds: Array<ReturnType<typeof eq>> = [eq(syncRunsTable.userId, req.user!.id)];
  if (clientId) conds.push(eq(syncRunsTable.clientId, clientId));
  if (productId) conds.push(eq(syncRunsTable.productId, productId));
  if (status) conds.push(eq(syncRunsTable.status, status));
  if (source) conds.push(eq(syncRunsTable.source, source));
  const where = conds.length === 1 ? conds[0] : and(...conds);
  const rows = await db
    .select({
      id: syncRunsTable.id,
      userId: syncRunsTable.userId,
      clientId: syncRunsTable.clientId,
      clientName: clientsTable.name,
      productId: syncRunsTable.productId,
      productName: productsTable.name,
      platform: syncRunsTable.platform,
      year: syncRunsTable.year,
      isoWeek: syncRunsTable.isoWeek,
      source: syncRunsTable.source,
      triggeredBy: syncRunsTable.triggeredBy,
      startedAt: syncRunsTable.startedAt,
      finishedAt: syncRunsTable.finishedAt,
      status: syncRunsTable.status,
      summary: syncRunsTable.summary,
      errorMessage: syncRunsTable.errorMessage,
    })
    .from(syncRunsTable)
    .leftJoin(clientsTable, eq(clientsTable.id, syncRunsTable.clientId))
    .leftJoin(productsTable, eq(productsTable.id, syncRunsTable.productId))
    .where(where)
    .orderBy(desc(syncRunsTable.startedAt))
    .limit(limit);
  res.json(rows);
});

router.get("/sync-runs/:id", async (req: Request, res: Response) => {
  const [row] = await db
    .select({
      id: syncRunsTable.id,
      userId: syncRunsTable.userId,
      clientId: syncRunsTable.clientId,
      clientName: clientsTable.name,
      productId: syncRunsTable.productId,
      productName: productsTable.name,
      platform: syncRunsTable.platform,
      year: syncRunsTable.year,
      isoWeek: syncRunsTable.isoWeek,
      source: syncRunsTable.source,
      triggeredBy: syncRunsTable.triggeredBy,
      startedAt: syncRunsTable.startedAt,
      finishedAt: syncRunsTable.finishedAt,
      status: syncRunsTable.status,
      summary: syncRunsTable.summary,
      errorMessage: syncRunsTable.errorMessage,
    })
    .from(syncRunsTable)
    .leftJoin(clientsTable, eq(clientsTable.id, syncRunsTable.clientId))
    .leftJoin(productsTable, eq(productsTable.id, syncRunsTable.productId))
    .where(and(eq(syncRunsTable.id, String(req.params.id)), eq(syncRunsTable.userId, req.user!.id)));
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(row);
});

router.post("/imports/from-source/preview", async (req: Request, res: Response) => {
  const body = PreviewFromSourceBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  if (body.platform !== "meta") {
    res.status(400).json({ error: "BadRequest", message: "Apenas a plataforma Meta está disponível para sync direta no momento." });
    return;
  }

  const [client] = await db
    .select()
    .from(clientsTable)
    .where(and(eq(clientsTable.id, body.clientId), eq(clientsTable.userId, req.user!.id)));
  if (!client) { res.status(404).json({ error: "Not found" }); return; }
  if (!client.metaAdAccountId) {
    res.status(400).json({ error: "BadRequest", message: "Cliente sem ad_account_id da Meta configurado." });
    return;
  }

  // IDOR guard: when productId is provided it MUST belong to this client
  // (transitively to the authenticated user). Reject otherwise.
  if (body.productId) {
    const [prod] = await db
      .select({ id: productsTable.id })
      .from(productsTable)
      .where(and(eq(productsTable.id, body.productId), eq(productsTable.clientId, body.clientId)));
    if (!prod) { res.status(403).json({ error: "Forbidden", message: "Produto não pertence ao cliente informado." }); return; }
  }

  const range = isoWeekRange(body.year, body.isoWeek);
  const dryRun = body.dryRun !== false; // default true

  // Create sync_run record (running).
  const [run] = await db
    .insert(syncRunsTable)
    .values({
      userId: req.user!.id,
      clientId: body.clientId,
      productId: body.productId ?? null,
      platform: body.platform,
      year: body.year,
      isoWeek: body.isoWeek,
      source: dryRun ? "dry_run" : "manual",
      triggeredBy: req.user!.id,
      status: "running",
    })
    .returning();

  try {
    const fetched = await metaAdapter.fetchCampaignsForRange(client.metaAdAccountId, {
      year: body.year,
      isoWeek: body.isoWeek,
      weekStart: range.start,
      weekEnd: range.end,
    }, req.user!.id);

    const diff = await buildDiffAgainstLastImport({
      clientId: body.clientId,
      productId: body.productId ?? null,
      platform: body.platform,
      year: body.year,
      isoWeek: body.isoWeek,
      fetched,
    });

    // When the caller explicitly opts out of dry-run, persist immediately
    // (auto-confirm only mapped campaigns; unmapped surfaced via summary).
    let persisted: { imported: number; skipped: number; unmappedExtIds: string[] } | null = null;
    if (!dryRun) {
      persisted = await persistAutoConfirm({
        userId: req.user!.id,
        clientId: body.clientId,
        productId: body.productId ?? null,
        platform: body.platform,
        year: body.year,
        isoWeek: body.isoWeek,
        weekStart: range.start,
        weekEnd: range.end,
        fetched,
      });
    }

    // Build the campaigns block matching /imports/preview shape (with existingCampaign join).
    // When a productId filter is active we need two sets:
    //   1. existingCampaigns filtered to the selected product — for the "mapped" status display.
    //   2. allMappedExtIds — ALL mapped platform IDs for this client, so we can exclude campaigns
    //      that belong to OTHER products (they would incorrectly appear as "new" otherwise).
    const existingCampaigns = await db
      .select({
        id: campaignsTable.id,
        name: campaignsTable.name,
        productId: campaignsTable.productId,
        productName: productsTable.name,
        platformCampaignId: campaignsTable.platformCampaignId,
        objectiveId: campaignsTable.objectiveId,
        objectiveName: objectivesTable.name,
        vehicleId: campaignsTable.vehicleId,
        vehicleName: vehiclesTable.name,
      })
      .from(campaignsTable)
      .innerJoin(productsTable, eq(productsTable.id, campaignsTable.productId))
      .innerJoin(objectivesTable, eq(objectivesTable.id, campaignsTable.objectiveId))
      .innerJoin(vehiclesTable, eq(vehiclesTable.id, campaignsTable.vehicleId))
      .where(and(
        eq(campaignsTable.clientId, body.clientId),
        eq(campaignsTable.platform, body.platform),
        eq(campaignsTable.isArchived, false),
        ...(body.productId ? [eq(campaignsTable.productId, body.productId)] : []),
      ));
    const byExtId = new Map<string, typeof existingCampaigns[number]>();
    for (const c of existingCampaigns) if (c.platformCampaignId) byExtId.set(c.platformCampaignId, c);

    // When filtering by product, collect ALL mapped ext-IDs (any product) so we can
    // exclude campaigns that are already mapped to a different product.
    const allMappedExtIds = new Set<string>();
    if (body.productId) {
      const allMapped = await db
        .select({ platformCampaignId: campaignsTable.platformCampaignId })
        .from(campaignsTable)
        .where(and(
          eq(campaignsTable.clientId, body.clientId),
          eq(campaignsTable.platform, body.platform),
          eq(campaignsTable.isArchived, false),
        ));
      for (const c of allMapped) if (c.platformCampaignId) allMappedExtIds.add(c.platformCampaignId);
    }

    // Filter fetched records: when productId is active, exclude campaigns mapped
    // to other products. Truly unmapped campaigns (not in allMappedExtIds at all)
    // are kept — they are candidates for mapping to the selected product.
    const filteredRecords = body.productId
      ? fetched.records.filter((rec) => {
          if (!rec.platformCampaignId) return true;
          // Keep if mapped to this product OR not mapped to any product.
          return byExtId.has(rec.platformCampaignId) || !allMappedExtIds.has(rec.platformCampaignId);
        })
      : fetched.records;

    // Re-run the diff with the filtered record set so counts/totals are consistent.
    const filteredDiff = body.productId
      ? await (await import("../lib/sync/preview-from-source")).buildDiffAgainstLastImport({
          clientId: body.clientId,
          productId: body.productId,
          platform: body.platform,
          year: body.year,
          isoWeek: body.isoWeek,
          fetched: { ...fetched, records: filteredRecords },
        })
      : diff;

    const campaigns = filteredRecords.map((rec) => {
      const ignoredByDefault = (rec.spend ?? 0) === 0;
      const existing = rec.platformCampaignId ? byExtId.get(rec.platformCampaignId) : null;
      return {
        platformCampaignId: rec.platformCampaignId,
        campaignNameRaw: rec.campaignNameRaw,
        ignoredByDefault,
        status: rec.status ?? null,
        metrics: rec,
        existingCampaign: existing
          ? {
              id: existing.id,
              name: existing.name,
              productId: existing.productId,
              productName: existing.productName,
              objectiveId: existing.objectiveId,
              objectiveName: existing.objectiveName,
              vehicleId: existing.vehicleId,
              vehicleName: existing.vehicleName,
            }
          : null,
      };
    });

    const products = await db
      .select({ id: productsTable.id, name: productsTable.name })
      .from(productsTable)
      .where(eq(productsTable.clientId, body.clientId));
    const objectives = await db
      .select()
      .from(objectivesTable)
      .where(eq(objectivesTable.userId, req.user!.id));
    const vehicles = await db
      .select()
      .from(vehiclesTable)
      .where(eq(vehiclesTable.userId, req.user!.id));

    const runStatus = persisted ? (persisted.skipped > 0 ? "partial" : "success") : "success";
    await db
      .update(syncRunsTable)
      .set({
        source: dryRun ? "dry_run" : "manual",
        status: runStatus,
        finishedAt: new Date(),
        summary: {
          fetched: filteredRecords.length,
          newCount: filteredDiff.newCampaigns.length,
          updatedCount: filteredDiff.updatedCampaigns.length,
          missingCount: filteredDiff.missingCampaigns.length,
          baselineYear: filteredDiff.baselineYear,
          baselineIsoWeek: filteredDiff.baselineIsoWeek,
          totals: filteredDiff.totals,
          imported: persisted?.imported ?? 0,
          unmappedSkipped: persisted?.skipped ?? 0,
          unmappedExtIds: persisted ? persisted.unmappedExtIds.slice(0, 50) : [],
          warnings: filteredDiff.warnings.slice(0, 50),
          newCampaigns: filteredDiff.newCampaigns.slice(0, 200),
          updatedCampaigns: filteredDiff.updatedCampaigns.slice(0, 200),
          missingCampaigns: filteredDiff.missingCampaigns.slice(0, 200),
        },
      })
      .where(eq(syncRunsTable.id, run.id));

    res.json({
      platform: body.platform,
      isoWeek: body.isoWeek,
      year: body.year,
      weekStart: range.start,
      weekEnd: range.end,
      periodStart: range.start,
      periodEnd: range.end,
      warnings: filteredDiff.warnings,
      campaigns,
      existingProducts: products,
      existingObjectives: objectives,
      existingVehicles: vehicles,
      diff: filteredDiff,
      syncRunId: run.id,
      persisted: persisted ? { imported: persisted.imported, skipped: persisted.skipped } : null,
    });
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
        .where(eq(syncSettingsTable.userId, req.user!.id));
      res.status(401).json({ error: "TokenInvalid", message });
      return;
    }
    req.log.error({ err }, "Meta fetch failed");
    res.status(502).json({ error: "FetchFailed", message });
  }
});

export default router;
