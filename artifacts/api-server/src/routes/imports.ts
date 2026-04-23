import { Router, type IRouter, type Request, type Response } from "express";
import { db, importsTable, recordsTable, weeksTable, campaignsTable, campaignMappingsTable, productsTable, clientsTable } from "@workspace/db";
import { CreateImportBody } from "@workspace/api-zod";
import { and, eq, desc, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();
router.use(requireAuth);

async function userOwnsProduct(userId: string, productId: string): Promise<boolean> {
  const [row] = await db
    .select({ uid: clientsTable.userId })
    .from(productsTable)
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId))
    .where(eq(productsTable.id, productId));
  return !!row && row.uid === userId;
}

router.get("/imports", async (req: Request, res: Response) => {
  const productId = req.query.productId as string;
  if (!productId || !(await userOwnsProduct(req.user!.id, productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const rows = await db.select().from(importsTable).where(eq(importsTable.productId, productId)).orderBy(desc(importsTable.importedAt));
  res.json(rows);
});

router.post("/imports", async (req: Request, res: Response) => {
  const body = CreateImportBody.parse(req.body);
  if (!(await userOwnsProduct(req.user!.id, body.productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }

  const result = await db.transaction(async (tx) => {
    // Get or create week
    let [week] = await tx.select().from(weeksTable).where(and(
      eq(weeksTable.productId, body.productId),
      eq(weeksTable.year, body.year),
      eq(weeksTable.isoWeek, body.isoWeek),
    ));
    if (!week) {
      [week] = await tx.insert(weeksTable).values({
        productId: body.productId,
        isoWeek: body.isoWeek,
        year: body.year,
        weekStart: body.weekStart,
        weekEnd: body.weekEnd,
        status: "importada",
      }).returning();
    } else {
      [week] = await tx.update(weeksTable).set({ status: "importada", noDataReason: null }).where(eq(weeksTable.id, week.id)).returning();
    }

    // Check existing import for product+platform+week
    const [existing] = await tx.select().from(importsTable).where(and(
      eq(importsTable.productId, body.productId),
      eq(importsTable.platform, body.platform),
      eq(importsTable.weekId, week.id),
    ));
    let overwritten = false;
    if (existing) {
      if (!body.overwrite) {
        return { conflict: true, existingImportId: existing.id };
      }
      await tx.delete(recordsTable).where(eq(recordsTable.importId, existing.id));
      await tx.delete(importsTable).where(eq(importsTable.id, existing.id));
      overwritten = true;
    }

    // Resolve campaign bindings
    const nameToCampaignId = new Map<string, string>();
    for (const b of body.bindings) {
      if (b.campaignId) {
        nameToCampaignId.set(b.campaignNameRaw, b.campaignId);
      } else {
        // Try mapping
        const [map] = await tx.select().from(campaignMappingsTable).where(and(
          eq(campaignMappingsTable.productId, body.productId),
          eq(campaignMappingsTable.platform, body.platform),
          eq(campaignMappingsTable.campaignNameRaw, b.campaignNameRaw),
        ));
        if (map) {
          nameToCampaignId.set(b.campaignNameRaw, map.campaignId);
        } else {
          const [c] = await tx.insert(campaignsTable).values({
            productId: body.productId,
            name: b.campaignNameRaw,
            platform: body.platform,
          }).returning();
          nameToCampaignId.set(b.campaignNameRaw, c.id);
          await tx.insert(campaignMappingsTable).values({
            productId: body.productId,
            platform: body.platform,
            campaignNameRaw: b.campaignNameRaw,
            campaignId: c.id,
          }).onConflictDoNothing();
        }
      }
    }

    // Create import
    const [imp] = await tx.insert(importsTable).values({
      productId: body.productId,
      weekId: week.id,
      platform: body.platform,
      periodStart: body.periodStart,
      periodEnd: body.periodEnd,
      importedBy: req.user!.id,
      rowCount: body.records.length,
    }).returning();

    if (body.records.length > 0) {
      const rows = body.records.map((r) => {
        const cid = nameToCampaignId.get(r.campaignNameRaw);
        if (!cid) throw new Error(`Missing campaign binding for ${r.campaignNameRaw}`);
        return {
          importId: imp.id,
          campaignId: cid,
          productId: body.productId,
          weekId: week.id,
          platform: body.platform,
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
        };
      });
      // Chunked insert
      for (let i = 0; i < rows.length; i += 500) {
        await tx.insert(recordsTable).values(rows.slice(i, i + 500));
      }
    }

    return { importId: imp.id, weekId: week.id, rowCount: body.records.length, overwritten };
  });

  if ("conflict" in result && result.conflict) {
    res.status(409).json(result);
    return;
  }
  res.json(result);
});

export default router;
