import {
  db,
  campaignsTable,
  weeksTable,
  importsTable,
  recordsTable,
} from "@workspace/db";
import { and, eq } from "drizzle-orm";
import type { IngestionFetchResult } from "../ingestion/types";
import { isCampaignComplete } from "../isCampaignComplete";

export interface PersistResult {
  imported: number;
  skipped: number;
  unmappedExtIds: string[];
}

export async function persistAutoConfirm(opts: {
  userId: string;
  clientId: string;
  productId?: string | null;
  platform: "meta" | "google" | "tiktok";
  year: number;
  isoWeek: number;
  weekStart: string;
  weekEnd: string;
  fetched: IngestionFetchResult;
  weekStatus?: "pendente" | "importada";
}): Promise<PersistResult> {
  const { userId, clientId, productId, platform, year, isoWeek, weekStart, weekEnd, fetched, weekStatus = "pendente" } = opts;

  const known = await db
    .select()
    .from(campaignsTable)
    .where(and(
      eq(campaignsTable.clientId, clientId),
      eq(campaignsTable.platform, platform),
      eq(campaignsTable.isArchived, false),
      // Product scoping: when a productId is provided, only known campaigns
      // belonging to that product are eligible for auto-confirm. Campaigns
      // owned by other products on the same client are treated as unmapped
      // (skipped) so a product-scoped sync cannot write outside its scope.
      ...(productId ? [eq(campaignsTable.productId, productId)] : []),
    ));
  const knownByExtId = new Map(known.filter((k) => k.platformCampaignId).map((k) => [k.platformCampaignId!, k]));

  let imported = 0;
  let skipped = 0;
  const unmappedExtIds: string[] = [];
  const byProduct = new Map<string, typeof fetched.records>();

  for (const rec of fetched.records) {
    if (!rec.platformCampaignId) { skipped++; continue; }
    const camp = knownByExtId.get(rec.platformCampaignId);
    if (!camp) {
      skipped++;
      unmappedExtIds.push(rec.platformCampaignId);
      continue;
    }
    // Completeness guard (shared rule): only write campaigns that have all three
    // required mapping fields. DB-stored campaigns always satisfy this by construction,
    // but the check is made explicit here so both flows enforce the identical rule.
    if (!isCampaignComplete({ productId: camp.productId, objectiveId: camp.objectiveId, vehicleId: camp.vehicleId })) {
      skipped++;
      unmappedExtIds.push(rec.platformCampaignId);
      continue;
    }
    if (!byProduct.has(camp.productId)) byProduct.set(camp.productId, []);
    byProduct.get(camp.productId)!.push(rec);
    imported++;
  }

  for (const [productId, recs] of byProduct) {
    const [week] = await db
      .insert(weeksTable)
      .values({ productId, isoWeek, year, weekStart, weekEnd, status: weekStatus })
      .onConflictDoUpdate({
        target: [weeksTable.productId, weeksTable.year, weeksTable.isoWeek],
        set: { weekStart, weekEnd, status: weekStatus },
      })
      .returning();

    const [imp] = await db
      .insert(importsTable)
      .values({
        productId, platform, weekId: week.id,
        periodStart: weekStart, periodEnd: weekEnd,
        importedBy: userId, rowCount: recs.length,
      })
      .onConflictDoUpdate({
        target: [importsTable.productId, importsTable.platform, importsTable.weekId],
        set: {
          periodStart: weekStart, periodEnd: weekEnd,
          importedBy: userId, importedAt: new Date(), rowCount: recs.length,
        },
      })
      .returning();

    await db.delete(recordsTable).where(eq(recordsTable.importId, imp.id));
    if (recs.length > 0) {
      await db.insert(recordsTable).values(recs.map((r) => {
        const camp = knownByExtId.get(r.platformCampaignId!)!;
        return {
          importId: imp.id,
          campaignId: camp.id,
          productId,
          weekId: week.id,
          platform,
          platformCampaignId: r.platformCampaignId,
          campaignNameRaw: r.campaignNameRaw,
          status: r.status,
          spend: String(r.spend),
          impressions: r.impressions,
          clicks: r.clicks,
          ctr: r.ctr != null ? String(r.ctr) : null,
          cpm: r.cpm != null ? String(r.cpm) : null,
          cpc: r.cpc != null ? String(r.cpc) : null,
          conversions: String(r.conversions),
          costPerConversion: r.costPerConversion != null ? String(r.costPerConversion) : null,
          reach: r.reach,
          budget: r.budget != null ? String(r.budget) : null,
        };
      }));
    }
  }

  return { imported, skipped, unmappedExtIds };
}
