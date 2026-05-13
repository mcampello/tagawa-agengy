import {
  db,
  importsTable,
  recordsTable,
  weeksTable,
  productsTable,
  campaignsTable,
} from "@workspace/db";
import { isoWeekRange } from "@workspace/csv-parser";
import type { IngestionFetchResult } from "../ingestion/types";
import { and, eq, desc, lt, or, sql } from "drizzle-orm";

export interface DiffCampaign {
  platformCampaignId: string;
  campaignNameRaw: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  prevSpend: number | null;
  prevImpressions: number | null;
  prevClicks: number | null;
  prevConversions: number | null;
  deltaSpendPct: number | null;
  deltaImpressionsPct: number | null;
  deltaConversionsPct: number | null;
  status: string | null;
  prevStatus: string | null;
  budget: number | null;
  prevBudget: number | null;
}

export interface DiffResult {
  newCampaigns: DiffCampaign[];
  updatedCampaigns: DiffCampaign[];
  missingCampaigns: DiffCampaign[];
  warnings: string[];
  totals: { spend: number; impressions: number; clicks: number; conversions: number };
  baselineYear: number | null;
  baselineIsoWeek: number | null;
}

function pct(curr: number, prev: number | null): number | null {
  if (prev == null) return null;
  if (prev === 0) return curr === 0 ? 0 : null;
  return ((curr - prev) / prev) * 100;
}

export async function buildDiffAgainstLastImport(opts: {
  clientId: string;
  productId: string | null;
  platform: "meta" | "google" | "tiktok";
  year: number;
  isoWeek: number;
  fetched: IngestionFetchResult;
}): Promise<DiffResult> {
  const { clientId, productId, platform, year, isoWeek, fetched } = opts;
  const curRange = isoWeekRange(year, isoWeek);

  // Locate the latest prior import (strictly before the current week) for
  // this client+platform (and product, if specified). Always tenant-scoped
  // through productsTable.clientId so productId from request is double-checked.
  const baseWhere = and(
    eq(importsTable.platform, platform),
    eq(productsTable.clientId, clientId),
    lt(weeksTable.weekStart, curRange.start),
    productId ? eq(importsTable.productId, productId) : sql`TRUE`,
  );

  const [latestPrior] = await db
    .select({ year: weeksTable.year, isoWeek: weeksTable.isoWeek, weekStart: weeksTable.weekStart })
    .from(importsTable)
    .innerJoin(weeksTable, eq(weeksTable.id, importsTable.weekId))
    .innerJoin(productsTable, eq(productsTable.id, importsTable.productId))
    .where(baseWhere)
    .orderBy(desc(weeksTable.weekStart))
    .limit(1);

  let prevByExtId = new Map<string, { spend: number; impressions: number; clicks: number; conversions: number; status: string | null; budget: number | null; campaignNameRaw: string; platformCampaignId: string; baselineYear: number; baselineIsoWeek: number }>();
  let baselineYear: number | null = null;
  let baselineIsoWeek: number | null = null;

  if (latestPrior) {
    baselineYear = latestPrior.year;
    baselineIsoWeek = latestPrior.isoWeek;

    const prevRecs = await db
      .select({
        platformCampaignId: recordsTable.platformCampaignId,
        campaignNameRaw: recordsTable.campaignNameRaw,
        spend: recordsTable.spend,
        impressions: recordsTable.impressions,
        clicks: recordsTable.clicks,
        conversions: recordsTable.conversions,
        status: recordsTable.status,
        budget: recordsTable.budget,
      })
      .from(recordsTable)
      .innerJoin(importsTable, eq(importsTable.id, recordsTable.importId))
      .innerJoin(weeksTable, eq(weeksTable.id, importsTable.weekId))
      .innerJoin(productsTable, eq(productsTable.id, importsTable.productId))
      .where(and(
        eq(productsTable.clientId, clientId),
        eq(recordsTable.platform, platform),
        eq(weeksTable.year, latestPrior.year),
        eq(weeksTable.isoWeek, latestPrior.isoWeek),
        productId ? eq(recordsTable.productId, productId) : sql`TRUE`,
      ));

    // If a campaign appears in multiple imports for the same prior week
    // (e.g. split across products) sum metrics by platformCampaignId.
    for (const r of prevRecs) {
      if (!r.platformCampaignId) continue;
      const existing = prevByExtId.get(r.platformCampaignId);
      if (existing) {
        existing.spend += Number(r.spend);
        existing.impressions += Number(r.impressions);
        existing.clicks += Number(r.clicks);
        existing.conversions += Number(r.conversions);
      } else {
        prevByExtId.set(r.platformCampaignId, {
          spend: Number(r.spend),
          impressions: Number(r.impressions),
          clicks: Number(r.clicks),
          conversions: Number(r.conversions),
          status: r.status ?? null,
          budget: r.budget != null ? Number(r.budget) : null,
          campaignNameRaw: r.campaignNameRaw,
          platformCampaignId: r.platformCampaignId,
          baselineYear: latestPrior.year,
          baselineIsoWeek: latestPrior.isoWeek,
        });
      }
    }
  }

  const newCampaigns: DiffCampaign[] = [];
  const updatedCampaigns: DiffCampaign[] = [];
  const seenIds = new Set<string>();
  let totSpend = 0, totImp = 0, totClk = 0, totConv = 0;

  for (const rec of fetched.records) {
    if (!rec.platformCampaignId) continue;
    seenIds.add(rec.platformCampaignId);
    totSpend += rec.spend;
    totImp += rec.impressions;
    totClk += rec.clicks;
    totConv += rec.conversions;

    const prev = prevByExtId.get(rec.platformCampaignId) ?? null;
    const dc: DiffCampaign = {
      platformCampaignId: rec.platformCampaignId,
      campaignNameRaw: rec.campaignNameRaw,
      spend: rec.spend,
      impressions: rec.impressions,
      clicks: rec.clicks,
      conversions: rec.conversions,
      prevSpend: prev?.spend ?? null,
      prevImpressions: prev?.impressions ?? null,
      prevClicks: prev?.clicks ?? null,
      prevConversions: prev?.conversions ?? null,
      deltaSpendPct: prev ? pct(rec.spend, prev.spend) : null,
      deltaImpressionsPct: prev ? pct(rec.impressions, prev.impressions) : null,
      deltaConversionsPct: prev ? pct(rec.conversions, prev.conversions) : null,
      status: rec.status ?? null,
      prevStatus: prev?.status ?? null,
      budget: rec.budget,
      prevBudget: prev?.budget ?? null,
    };
    if (prev) updatedCampaigns.push(dc);
    else newCampaigns.push(dc);
  }

  const missing: DiffCampaign[] = [];
  for (const [extId, prev] of prevByExtId) {
    if (seenIds.has(extId)) continue;
    missing.push({
      platformCampaignId: extId,
      campaignNameRaw: prev.campaignNameRaw,
      spend: 0,
      impressions: 0,
      clicks: 0,
      conversions: 0,
      prevSpend: prev.spend,
      prevImpressions: prev.impressions,
      prevClicks: prev.clicks,
      prevConversions: prev.conversions,
      deltaSpendPct: -100,
      deltaImpressionsPct: -100,
      deltaConversionsPct: prev.conversions > 0 ? -100 : null,
      status: null,
      prevStatus: prev.status,
      budget: null,
      prevBudget: prev.budget,
    });
  }

  return {
    newCampaigns,
    updatedCampaigns,
    missingCampaigns: missing,
    warnings: fetched.warnings,
    totals: { spend: totSpend, impressions: totImp, clicks: totClk, conversions: totConv },
    baselineYear,
    baselineIsoWeek,
  };
}

export function rangeFor(year: number, isoWeek: number): { weekStart: string; weekEnd: string } {
  const r = isoWeekRange(year, isoWeek);
  return { weekStart: r.start, weekEnd: r.end };
}
