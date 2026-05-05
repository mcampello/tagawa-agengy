import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  importsTable,
  recordsTable,
  weeksTable,
  campaignsTable,
  productsTable,
  clientsTable,
  objectivesTable,
  vehiclesTable,
} from "@workspace/db";
import {
  PreviewImportBody,
  ConfirmImportBody,
} from "@workspace/api-zod";
import { parseCsv, getIsoWeek, isoWeekRange } from "@workspace/csv-parser";
import type { Platform } from "@workspace/csv-parser";
import { and, eq, desc, inArray } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();
router.use(requireAuth);

// -------------------- Ownership helpers --------------------

async function userOwnsProduct(userId: string, productId: string): Promise<boolean> {
  const [row] = await db
    .select({ uid: clientsTable.userId })
    .from(productsTable)
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId))
    .where(eq(productsTable.id, productId));
  return !!row && row.uid === userId;
}

async function userOwnsClient(userId: string, clientId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: clientsTable.id })
    .from(clientsTable)
    .where(and(eq(clientsTable.id, clientId), eq(clientsTable.userId, userId)));
  return !!row;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// -------------------- Routes --------------------

router.get("/imports", async (req: Request, res: Response) => {
  const productId = req.query.productId as string;
  if (!productId || !(await userOwnsProduct(req.user!.id, productId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const rows = await db
    .select()
    .from(importsTable)
    .where(eq(importsTable.productId, productId))
    .orderBy(desc(importsTable.importedAt));
  res.json(rows);
});

router.post("/imports/preview", async (req: Request, res: Response) => {
  const body = PreviewImportBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const parsed = parseCsv(body.csvText);

  const products = await db
    .select({ id: productsTable.id, name: productsTable.name })
    .from(productsTable)
    .where(eq(productsTable.clientId, body.clientId));

  const objectives = await db
    .select()
    .from(objectivesTable)
    .where(eq(objectivesTable.clientId, body.clientId));

  const vehicles = await db
    .select()
    .from(vehiclesTable)
    .where(eq(vehiclesTable.clientId, body.clientId));

  // Index existing (non-archived) campaigns for this client by (platform, platformCampaignId).
  const existingCampaigns = await db
    .select({
      id: campaignsTable.id,
      name: campaignsTable.name,
      productId: campaignsTable.productId,
      productName: productsTable.name,
      platform: campaignsTable.platform,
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
      eq(campaignsTable.platform, parsed.platform),
      eq(campaignsTable.isArchived, false),
    ));

  const existingByExtId = new Map<string, typeof existingCampaigns[number]>();
  for (const c of existingCampaigns) {
    if (c.platformCampaignId) existingByExtId.set(c.platformCampaignId, c);
  }

  const campaigns = parsed.records.map((rec) => {
    const ignoredByDefault = (rec.spend ?? 0) === 0;
    const existing = rec.platformCampaignId ? existingByExtId.get(rec.platformCampaignId) : null;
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

  res.json({
    platform: parsed.platform,
    isoWeek: parsed.isoWeek,
    year: parsed.year,
    weekStart: parsed.weekStart,
    weekEnd: parsed.weekEnd,
    periodStart: parsed.periodStart,
    periodEnd: parsed.periodEnd,
    warnings: parsed.warnings,
    campaigns,
    existingProducts: products,
    existingObjectives: objectives,
    existingVehicles: vehicles,
  });
});

interface ResolvedBinding {
  campaignNameRaw: string;
  platformCampaignId: string | null;
  campaignId: string;
  productId: string;
  productName: string;
  ignored: boolean;
}

router.post("/imports/confirm", async (req: Request, res: Response) => {
  const body = ConfirmImportBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  // Strict ID-native flow: every non-ignored binding MUST carry a
  // platformCampaignId (no name fallback) and must be linked to either an
  // existing campaign or a fully-specified new campaign.
  for (const b of body.bindings) {
    if (b.ignored) continue;
    if (!b.platformCampaignId || !b.platformCampaignId.trim()) {
      res.status(400).json({
        error: "BadRequest",
        message: `A linha "${b.campaignNameRaw}" não tem ID de campanha da plataforma. Reexporte o relatório incluindo a coluna de ID nativo ou ignore essa linha.`,
      });
      return;
    }
    if (!b.existingCampaignId && !b.newCampaign) {
      res.status(400).json({
        error: "BadRequest",
        message: `A linha "${b.campaignNameRaw}" precisa estar vinculada a uma campanha existente ou ter produto/objetivo/veículo definidos.`,
      });
      return;
    }
  }

  type Conflict = { productId: string; productName: string; existingImportId: string };

  const result = await db.transaction(async (tx: Tx) => {
    // Resolve referenced existing campaigns and validate ownership.
    const existingIds = body.bindings
      .map((b) => b.existingCampaignId)
      .filter((v): v is string => !!v);
    const existingMap = new Map<string, { id: string; productId: string; productName: string; platform: string; platformCampaignId: string | null }>();
    if (existingIds.length > 0) {
      const owned = await tx
        .select({
          id: campaignsTable.id,
          productId: campaignsTable.productId,
          productName: productsTable.name,
          platform: campaignsTable.platform,
          platformCampaignId: campaignsTable.platformCampaignId,
          clientId: productsTable.clientId,
        })
        .from(campaignsTable)
        .innerJoin(productsTable, eq(productsTable.id, campaignsTable.productId))
        .where(inArray(campaignsTable.id, existingIds));
      for (const r of owned) {
        if (r.clientId !== body.clientId) {
          throw new Error(`FORBIDDEN_CAMPAIGN:${r.id}`);
        }
        if (r.platform !== body.platform) {
          throw new Error(`PLATFORM_MISMATCH:${r.id}`);
        }
        existingMap.set(r.id, { id: r.id, productId: r.productId, productName: r.productName, platform: r.platform, platformCampaignId: r.platformCampaignId });
      }
      for (const id of existingIds) {
        if (!existingMap.has(id)) throw new Error(`FORBIDDEN_CAMPAIGN:${id}`);
      }
      // Strict equality: the platformCampaignId supplied in the binding must
      // match the campaign record's stored platformCampaignId. This prevents a
      // crafted payload from binding CSV rows to a campaign whose native ID
      // differs from the one declared on the binding.
      for (const b of body.bindings) {
        if (!b.existingCampaignId) continue;
        const ex = existingMap.get(b.existingCampaignId)!;
        const bindingId = (b.platformCampaignId ?? "").trim();
        const storedId = (ex.platformCampaignId ?? "").trim();
        if (bindingId !== storedId) {
          throw new Error(`PLATFORM_ID_MISMATCH:${ex.id}`);
        }
      }
    }

    // Validate referenced products / objectives / vehicles for new campaigns.
    const newProductIds = new Set<string>();
    const newObjectiveIds = new Set<string>();
    const newVehicleIds = new Set<string>();
    for (const b of body.bindings) {
      if (b.ignored || !b.newCampaign) continue;
      newProductIds.add(b.newCampaign.productId);
      newObjectiveIds.add(b.newCampaign.objectiveId);
      newVehicleIds.add(b.newCampaign.vehicleId);
    }
    const productMap = new Map<string, string>();
    if (newProductIds.size > 0) {
      const owned = await tx
        .select({ id: productsTable.id, name: productsTable.name })
        .from(productsTable)
        .where(and(eq(productsTable.clientId, body.clientId), inArray(productsTable.id, Array.from(newProductIds))));
      for (const p of owned) productMap.set(p.id, p.name);
      for (const id of newProductIds) if (!productMap.has(id)) throw new Error(`FORBIDDEN_PRODUCT:${id}`);
    }
    if (newObjectiveIds.size > 0) {
      const owned = await tx
        .select({ id: objectivesTable.id, isArchived: objectivesTable.isArchived })
        .from(objectivesTable)
        .where(and(eq(objectivesTable.clientId, body.clientId), inArray(objectivesTable.id, Array.from(newObjectiveIds))));
      const ownedMap = new Map(owned.map((o) => [o.id, o.isArchived]));
      for (const id of newObjectiveIds) {
        if (!ownedMap.has(id)) throw new Error(`FORBIDDEN_OBJECTIVE:${id}`);
        if (ownedMap.get(id)) throw new Error(`ARCHIVED_OBJECTIVE:${id}`);
      }
    }
    if (newVehicleIds.size > 0) {
      const owned = await tx
        .select({ id: vehiclesTable.id, isArchived: vehiclesTable.isArchived })
        .from(vehiclesTable)
        .where(and(eq(vehiclesTable.clientId, body.clientId), inArray(vehiclesTable.id, Array.from(newVehicleIds))));
      const ownedMap = new Map(owned.map((o) => [o.id, o.isArchived]));
      for (const id of newVehicleIds) {
        if (!ownedMap.has(id)) throw new Error(`FORBIDDEN_VEHICLE:${id}`);
        if (ownedMap.get(id)) throw new Error(`ARCHIVED_VEHICLE:${id}`);
      }
    }

    // Resolve every binding to a (productId, campaignId).
    const resolved: ResolvedBinding[] = [];
    for (const b of body.bindings) {
      if (b.ignored) {
        resolved.push({
          campaignNameRaw: b.campaignNameRaw,
          platformCampaignId: b.platformCampaignId ?? null,
          campaignId: "",
          productId: "",
          productName: "",
          ignored: true,
        });
        continue;
      }
      const platformCampaignId = (b.platformCampaignId ?? "").trim();
      if (b.existingCampaignId) {
        const ex = existingMap.get(b.existingCampaignId)!;
        resolved.push({
          campaignNameRaw: b.campaignNameRaw,
          platformCampaignId,
          campaignId: ex.id,
          productId: ex.productId,
          productName: ex.productName,
          ignored: false,
        });
      } else if (b.newCampaign) {
        const [created] = await tx
          .insert(campaignsTable)
          .values({
            clientId: body.clientId,
            productId: b.newCampaign.productId,
            objectiveId: b.newCampaign.objectiveId,
            vehicleId: b.newCampaign.vehicleId,
            name: b.newCampaign.name,
            platform: body.platform,
            platformCampaignId,
          })
          .onConflictDoUpdate({
            target: [campaignsTable.clientId, campaignsTable.platform, campaignsTable.platformCampaignId],
            set: {
              name: b.newCampaign.name,
              productId: b.newCampaign.productId,
              objectiveId: b.newCampaign.objectiveId,
              vehicleId: b.newCampaign.vehicleId,
              isArchived: false,
            },
          })
          .returning();
        resolved.push({
          campaignNameRaw: b.campaignNameRaw,
          platformCampaignId,
          campaignId: created.id,
          productId: created.productId,
          productName: productMap.get(created.productId) ?? "",
          ignored: false,
        });
      }
    }

    // Group records by productId to create one Import row per (product, week).
    const byProduct = new Map<string, { productId: string; productName: string; resolved: ResolvedBinding[] }>();
    for (const r of resolved) {
      if (r.ignored || !r.productId) continue;
      let g = byProduct.get(r.productId);
      if (!g) { g = { productId: r.productId, productName: r.productName, resolved: [] }; byProduct.set(r.productId, g); }
      g.resolved.push(r);
    }

    // Pre-flight conflict detection.
    if (!body.overwrite) {
      const conflicts: Conflict[] = [];
      for (const [, g] of byProduct) {
        const [week] = await tx.select().from(weeksTable).where(and(
          eq(weeksTable.productId, g.productId),
          eq(weeksTable.year, body.year),
          eq(weeksTable.isoWeek, body.isoWeek),
        ));
        if (!week) continue;
        const [existing] = await tx.select().from(importsTable).where(and(
          eq(importsTable.productId, g.productId),
          eq(importsTable.platform, body.platform as Platform),
          eq(importsTable.weekId, week.id),
        ));
        if (existing) conflicts.push({ productId: g.productId, productName: g.productName, existingImportId: existing.id });
      }
      if (conflicts.length > 0) return { conflict: true as const, conflicts };
    }

    // Map records to their resolved binding strictly by platformCampaignId.
    const bindingByExtId = new Map<string, ResolvedBinding>();
    for (const r of resolved) {
      if (r.ignored) continue;
      if (r.platformCampaignId) bindingByExtId.set(r.platformCampaignId, r);
    }

    const results: { productId: string; productName: string; importId: string; weekId: string; rowCount: number; overwritten: boolean }[] = [];

    for (const [, g] of byProduct) {
      // Ensure week (with backfill of intermediate weeks)
      let [week] = await tx.select().from(weeksTable).where(and(
        eq(weeksTable.productId, g.productId),
        eq(weeksTable.year, body.year),
        eq(weeksTable.isoWeek, body.isoWeek),
      ));
      if (!week) {
        const today = new Date();
        const currentIso = getIsoWeek(today);
        const importedRange = isoWeekRange(body.year, body.isoWeek);
        const currentRange = isoWeekRange(currentIso.year, currentIso.week);
        const cursor = new Date(`${importedRange.start}T00:00:00.000Z`);
        cursor.setUTCDate(cursor.getUTCDate() + 7);
        const stop = new Date(`${currentRange.start}T00:00:00.000Z`);
        if (cursor.getTime() <= stop.getTime()) {
          const existingPairs = new Set(
            (await tx.select({ y: weeksTable.year, w: weeksTable.isoWeek })
              .from(weeksTable).where(eq(weeksTable.productId, g.productId)))
              .map((r) => `${r.y}-${r.w}`),
          );
          let safety = 520;
          while (cursor.getTime() <= stop.getTime() && safety-- > 0) {
            const iso = getIsoWeek(cursor);
            const range = isoWeekRange(iso.year, iso.week);
            const k = `${iso.year}-${iso.week}`;
            if (!existingPairs.has(k)) {
              await tx.insert(weeksTable).values({
                productId: g.productId,
                isoWeek: iso.week,
                year: iso.year,
                weekStart: range.start,
                weekEnd: range.end,
                status: "pendente",
              }).onConflictDoNothing();
            }
            cursor.setUTCDate(cursor.getUTCDate() + 7);
          }
        }
        const [w2] = await tx.insert(weeksTable).values({
          productId: g.productId,
          isoWeek: body.isoWeek,
          year: body.year,
          weekStart: body.weekStart,
          weekEnd: body.weekEnd,
          status: "importada",
        }).returning();
        week = w2;
      } else if (week.status !== "importada") {
        await tx.update(weeksTable).set({ status: "importada", noDataReason: null }).where(eq(weeksTable.id, week.id));
      }

      // Replace any existing import for (product, platform, week)
      const [existingImport] = await tx.select().from(importsTable).where(and(
        eq(importsTable.productId, g.productId),
        eq(importsTable.platform, body.platform as Platform),
        eq(importsTable.weekId, week.id),
      ));
      let overwritten = false;
      if (existingImport) {
        await tx.delete(importsTable).where(eq(importsTable.id, existingImport.id));
        overwritten = true;
      }

      const [imp] = await tx.insert(importsTable).values({
        productId: g.productId,
        weekId: week.id,
        platform: body.platform as Platform,
        periodStart: body.periodStart,
        periodEnd: body.periodEnd,
        importedBy: req.user!.id,
        rowCount: 0,
      }).returning();

      // Build records for this product's bindings — match strictly by platform ID.
      const rowsForProduct = body.records.flatMap((r) => {
        if (!r.platformCampaignId) return [];
        const binding = bindingByExtId.get(r.platformCampaignId);
        if (!binding || binding.ignored) return [];
        if (binding.productId !== g.productId) return [];
        return [{
          importId: imp.id,
          campaignId: binding.campaignId,
          productId: g.productId,
          weekId: week!.id,
          platform: body.platform as Platform,
          platformCampaignId: r.platformCampaignId ?? null,
          campaignNameRaw: r.campaignNameRaw,
          status: r.status ?? null,
          spend: String(r.spend ?? 0),
          impressions: r.impressions ?? 0,
          clicks: r.clicks ?? 0,
          ctr: r.ctr != null ? String(r.ctr) : null,
          cpm: r.cpm != null ? String(r.cpm) : null,
          cpc: r.cpc != null ? String(r.cpc) : null,
          conversions: String(r.conversions ?? 0),
          costPerConversion: r.costPerConversion != null ? String(r.costPerConversion) : null,
          reach: r.reach ?? null,
          budget: r.budget != null ? String(r.budget) : null,
        }];
      });

      if (rowsForProduct.length > 0) {
        for (let i = 0; i < rowsForProduct.length; i += 500) {
          await tx.insert(recordsTable).values(rowsForProduct.slice(i, i + 500));
        }
      }
      await tx.update(importsTable).set({ rowCount: rowsForProduct.length }).where(eq(importsTable.id, imp.id));

      results.push({
        productId: g.productId,
        productName: g.productName,
        importId: imp.id,
        weekId: week.id,
        rowCount: rowsForProduct.length,
        overwritten,
      });
    }

    return { conflict: false as const, results };
  });

  if (result.conflict) { res.status(409).json(result); return; }
  res.json({ results: result.results });
});

router.use((err: unknown, _req: Request, res: Response, next: (e?: unknown) => void) => {
  if (err instanceof Error) {
    if (err.message.startsWith("FORBIDDEN_CAMPAIGN:")) {
      res.status(403).json({ error: "Forbidden", message: "Campanha vinculada não pertence ao cliente." });
      return;
    }
    if (err.message.startsWith("FORBIDDEN_PRODUCT:")) {
      res.status(403).json({ error: "Forbidden", message: "Produto vinculado não pertence ao cliente." });
      return;
    }
    if (err.message.startsWith("FORBIDDEN_OBJECTIVE:")) {
      res.status(403).json({ error: "Forbidden", message: "Objetivo vinculado não pertence ao cliente." });
      return;
    }
    if (err.message.startsWith("FORBIDDEN_VEHICLE:")) {
      res.status(403).json({ error: "Forbidden", message: "Veículo vinculado não pertence ao cliente." });
      return;
    }
    if (err.message.startsWith("ARCHIVED_OBJECTIVE:")) {
      res.status(400).json({ error: "BadRequest", message: "Objetivo arquivado não pode ser usado em novas campanhas. Reative-o em Configurações ou escolha outro." });
      return;
    }
    if (err.message.startsWith("ARCHIVED_VEHICLE:")) {
      res.status(400).json({ error: "BadRequest", message: "Veículo arquivado não pode ser usado em novas campanhas. Reative-o em Configurações ou escolha outro." });
      return;
    }
    if (err.message.startsWith("PLATFORM_MISMATCH:")) {
      res.status(400).json({ error: "BadRequest", message: "Plataforma da campanha existente difere da plataforma do CSV." });
      return;
    }
    if (err.message.startsWith("PLATFORM_ID_MISMATCH:")) {
      res.status(400).json({ error: "BadRequest", message: "ID nativo da campanha existente difere do ID enviado no binding. Recarregue a pré-visualização." });
      return;
    }
  }
  next(err);
});

export default router;
