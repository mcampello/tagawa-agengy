import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  recordsTable,
  weeksTable,
  campaignsTable,
  objectivesTable,
  vehiclesTable,
  alertsTable,
  productsTable,
  clientsTable,
} from "@workspace/db";
import { PersistAlertsBody } from "@workspace/api-zod";
import { and, eq, desc, inArray } from "drizzle-orm";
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

const num = (v: string | null | undefined): number => (v == null ? 0 : Number(v));

interface Agg {
  spend: number; impressions: number; clicks: number; conversions: number;
}
const emptyAgg = (): Agg => ({ spend: 0, impressions: 0, clicks: 0, conversions: 0 });

function aggDerive(a: Agg) {
  return {
    cpm: a.impressions > 0 ? (a.spend / a.impressions) * 1000 : null,
    cpc: a.clicks > 0 ? a.spend / a.clicks : null,
    ctr: a.impressions > 0 ? (a.clicks / a.impressions) * 100 : null,
    cpa: a.conversions > 0 ? a.spend / a.conversions : null,
  };
}

function kpi(current: number, previous: number | null): { current: number; previous: number | null; deltaPct: number | null } {
  let deltaPct: number | null = null;
  if (previous != null && previous !== 0) deltaPct = ((current - previous) / previous) * 100;
  return { current, previous, deltaPct };
}

router.get("/performance", async (req: Request, res: Response) => {
  const productId = req.query.productId as string;
  if (!productId || !(await userOwnsProduct(req.user!.id, productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }

  const allWeeks = await db.select().from(weeksTable).where(eq(weeksTable.productId, productId))
    .orderBy(desc(weeksTable.year), desc(weeksTable.isoWeek));
  if (allWeeks.length === 0) {
    res.json({
      weekId: null, previousWeekId: null,
      kpis: {
        spend: kpi(0, null), impressions: kpi(0, null), clicks: kpi(0, null), conversions: kpi(0, null),
        cpm: kpi(0, null), cpc: kpi(0, null), ctr: kpi(0, null), cpa: kpi(0, null),
      },
      platforms: [], timeseries: [], campaigns: [],
    });
    return;
  }

  const weekId = (req.query.weekId as string | undefined) ?? allWeeks.find(w => w.status === "importada")?.id ?? allWeeks[0].id;

  const importedWeeks = allWeeks.filter(w => w.status === "importada");
  const idx = importedWeeks.findIndex(w => w.id === weekId);
  const prevWeek = idx >= 0 && idx + 1 < importedWeeks.length ? importedWeeks[idx + 1] : null;

  const recs = await db.select().from(recordsTable).where(and(eq(recordsTable.productId, productId), eq(recordsTable.weekId, weekId)));
  const prevRecs = prevWeek ? await db.select().from(recordsTable).where(and(eq(recordsTable.productId, productId), eq(recordsTable.weekId, prevWeek.id))) : [];

  // KPIs
  const cur = emptyAgg();
  for (const r of recs) { cur.spend += num(r.spend); cur.impressions += r.impressions; cur.clicks += r.clicks; cur.conversions += num(r.conversions); }
  const prev = emptyAgg();
  for (const r of prevRecs) { prev.spend += num(r.spend); prev.impressions += r.impressions; prev.clicks += r.clicks; prev.conversions += num(r.conversions); }
  const curD = aggDerive(cur); const prevD = aggDerive(prev);

  const kpis = {
    spend: kpi(cur.spend, prevWeek ? prev.spend : null),
    impressions: kpi(cur.impressions, prevWeek ? prev.impressions : null),
    clicks: kpi(cur.clicks, prevWeek ? prev.clicks : null),
    conversions: kpi(cur.conversions, prevWeek ? prev.conversions : null),
    cpm: kpi(curD.cpm ?? 0, prevWeek ? prevD.cpm : null),
    cpc: kpi(curD.cpc ?? 0, prevWeek ? prevD.cpc : null),
    ctr: kpi(curD.ctr ?? 0, prevWeek ? prevD.ctr : null),
    cpa: kpi(curD.cpa ?? 0, prevWeek ? prevD.cpa : null),
  };

  // Platforms
  const byPlatform = new Map<string, Agg>();
  const prevByPlatform = new Map<string, Agg>();
  for (const r of recs) {
    const a = byPlatform.get(r.platform) ?? emptyAgg(); a.spend += num(r.spend); a.impressions += r.impressions; a.clicks += r.clicks; a.conversions += num(r.conversions); byPlatform.set(r.platform, a);
  }
  for (const r of prevRecs) {
    const a = prevByPlatform.get(r.platform) ?? emptyAgg(); a.spend += num(r.spend); a.impressions += r.impressions; a.clicks += r.clicks; a.conversions += num(r.conversions); prevByPlatform.set(r.platform, a);
  }
  const platforms = Array.from(byPlatform.entries()).map(([platform, a]) => {
    const d = aggDerive(a);
    const p = prevByPlatform.get(platform);
    return {
      platform,
      spend: a.spend, impressions: a.impressions, clicks: a.clicks, conversions: a.conversions,
      cpm: d.cpm, cpc: d.cpc, ctr: d.ctr, cpa: d.cpa,
      prevSpend: p?.spend ?? null,
      prevImpressions: p?.impressions ?? null,
      prevClicks: p?.clicks ?? null,
      prevConversions: p?.conversions ?? null,
    };
  });

  // Timeseries
  const tsImported = importedWeeks.slice().reverse();
  const tsAggMap = new Map<string, Agg>();
  if (tsImported.length > 0) {
    const allTsRecs = await db.select({
      weekId: recordsTable.weekId,
      spend: recordsTable.spend,
      conversions: recordsTable.conversions,
    }).from(recordsTable).where(eq(recordsTable.productId, productId));
    for (const r of allTsRecs) {
      const a = tsAggMap.get(r.weekId) ?? emptyAgg();
      a.spend += num(r.spend); a.conversions += num(r.conversions);
      tsAggMap.set(r.weekId, a);
    }
  }
  const timeseries = tsImported.map(w => {
    const a = tsAggMap.get(w.id) ?? emptyAgg();
    return { weekId: w.id, label: `S${w.isoWeek}`, spend: a.spend, conversions: a.conversions };
  });

  // Campaigns + objective + vehicle
  type CampMeta = Agg & {
    campaignId: string;
    campaignName: string;
    platform: string;
    status: string | null;
    budget: number | null;
    reach: number | null;
  };
  const campaignAgg = new Map<string, CampMeta>();
  for (const r of recs) {
    const k = r.campaignId ?? `__orphan__:${r.platform}:${r.campaignNameRaw}`;
    let entry = campaignAgg.get(k);
    if (!entry) {
      entry = { ...emptyAgg(), campaignId: k, campaignName: r.campaignNameRaw, platform: r.platform, status: r.status, budget: r.budget != null ? num(r.budget) : null, reach: r.reach };
      campaignAgg.set(k, entry);
    }
    entry.spend += num(r.spend); entry.impressions += r.impressions; entry.clicks += r.clicks; entry.conversions += num(r.conversions);
  }
  const prevCampaignAgg = new Map<string, Agg>();
  for (const r of prevRecs) {
    const k = r.campaignId ?? `__orphan__:${r.platform}:${r.campaignNameRaw}`;
    const e = prevCampaignAgg.get(k) ?? emptyAgg();
    e.spend += num(r.spend); e.impressions += r.impressions; e.clicks += r.clicks; e.conversions += num(r.conversions);
    prevCampaignAgg.set(k, e);
  }

  // Objective + vehicle lookup for non-orphan campaigns
  const realIds = Array.from(campaignAgg.keys()).filter((k) => !k.startsWith("__orphan__:"));
  const metaRows = realIds.length === 0 ? [] : await db
    .select({
      id: campaignsTable.id,
      name: campaignsTable.name,
      objectiveId: campaignsTable.objectiveId,
      objectiveName: objectivesTable.name,
      objectiveColor: objectivesTable.color,
      objectiveSortOrder: objectivesTable.sortOrder,
      vehicleId: campaignsTable.vehicleId,
      vehicleName: vehiclesTable.name,
      vehicleColor: vehiclesTable.color,
      vehicleSortOrder: vehiclesTable.sortOrder,
    })
    .from(campaignsTable)
    .innerJoin(objectivesTable, eq(objectivesTable.id, campaignsTable.objectiveId))
    .innerJoin(vehiclesTable, eq(vehiclesTable.id, campaignsTable.vehicleId))
    .where(inArray(campaignsTable.id, realIds));
  const metaById = new Map(metaRows.map((m) => [m.id, m]));

  const campaigns = Array.from(campaignAgg.values()).map((c) => {
    const d = aggDerive(c);
    const p = prevCampaignAgg.get(c.campaignId);
    const pd = p ? aggDerive(p) : null;
    const meta = metaById.get(c.campaignId);
    return {
      campaignId: c.campaignId,
      campaignName: meta?.name ?? c.campaignName,
      platform: c.platform,
      objectiveId: meta?.objectiveId ?? null,
      objectiveName: meta?.objectiveName ?? null,
      objectiveColor: meta?.objectiveColor ?? null,
      objectiveSortOrder: meta?.objectiveSortOrder ?? null,
      vehicleId: meta?.vehicleId ?? null,
      vehicleName: meta?.vehicleName ?? null,
      vehicleColor: meta?.vehicleColor ?? null,
      vehicleSortOrder: meta?.vehicleSortOrder ?? null,
      status: c.status,
      spend: c.spend, impressions: c.impressions, clicks: c.clicks,
      ctr: d.ctr, cpm: d.cpm, cpc: d.cpc,
      conversions: c.conversions,
      cpa: d.cpa,
      budget: c.budget,
      reach: c.reach,
      prevSpend: p?.spend ?? null,
      prevImpressions: p?.impressions ?? null,
      prevClicks: p?.clicks ?? null,
      prevConversions: p?.conversions ?? null,
      prevCpa: pd?.cpa ?? null,
      prevCtr: pd?.ctr ?? null,
      prevCpm: pd?.cpm ?? null,
    };
  });

  res.json({
    weekId,
    previousWeekId: prevWeek?.id ?? null,
    kpis, platforms, timeseries, campaigns,
  });
});

router.get("/alerts", async (req: Request, res: Response) => {
  const productId = req.query.productId as string;
  const weekId = req.query.weekId as string | undefined;
  if (!productId || !(await userOwnsProduct(req.user!.id, productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const conds = weekId
    ? and(eq(alertsTable.productId, productId), eq(alertsTable.weekId, weekId))
    : eq(alertsTable.productId, productId);
  const rows = await db.select().from(alertsTable).where(conds).orderBy(desc(alertsTable.createdAt));
  res.json(rows);
});

router.post("/alerts", async (req: Request, res: Response) => {
  const body = PersistAlertsBody.parse(req.body);
  if (!(await userOwnsProduct(req.user!.id, body.productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const conds = body.weekId
    ? and(eq(alertsTable.productId, body.productId), eq(alertsTable.weekId, body.weekId))
    : eq(alertsTable.productId, body.productId);
  await db.delete(alertsTable).where(conds);
  if (body.alerts.length > 0) {
    await db.insert(alertsTable).values(body.alerts.map(a => ({
      productId: body.productId,
      weekId: body.weekId ?? null,
      campaignId: a.campaignId ?? null,
      kind: a.kind,
      level: a.level,
      title: a.title,
      message: a.message,
    })));
  }
  res.json({ ok: true });
});

export default router;
