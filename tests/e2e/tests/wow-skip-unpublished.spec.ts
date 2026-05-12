import { test, expect, request as pwRequest } from "@playwright/test";
import { nanoid } from "nanoid";
import { loginAsDevUser } from "./helpers/auth";
import {
  buildGoogleCsv,
  createFixture,
  deleteFixture,
  importCsv,
  listWeeks,
  makeApi,
  setWeekStatus,
  type FixtureIds,
} from "./helpers/api";

/**
 * E2E: Week-over-Week (WoW) skips weeks that are not "published"
 * (status != 'importada').
 *
 * This proves the rule documented in
 * `artifacts/api-server/src/routes/performance.ts`: the previous week
 * used by the dashboard must be the most recent week with status
 * 'importada' BEFORE the current one — pending / sem_veiculacao weeks
 * are skipped.
 *
 * The test exercises the real public surface end-to-end:
 *   - Creates client / product / objective / vehicle through `/api/*`.
 *   - Drives Google Ads CSV imports through `/api/imports/preview` +
 *     `/api/imports/confirm` for weeks N and N+2 (the import endpoint
 *     auto-backfills the intermediate week N+1 as `pendente`).
 *   - Reads + asserts the variation rendered by `KpiGrid` on
 *     `/produtos/:productId`.
 *   - For Scenario 2, runs another CSV import for week N+1 (which flips
 *     it from `pendente` to `importada`).
 *   - For Scenario 3, uses `PATCH /api/weeks/:id` to set N and N+1 back
 *     to `pendente` — exercising the supported status-change endpoint.
 *
 * Note on coverage: the only surface where WoW comparison is rendered
 * today is the product dashboard (`/produtos/:productId`). The client
 * overview (`/`) shows status badges and alert counts but does not
 * surface WoW deltas, so it is intentionally out of scope here.
 */

const WEB_BASE =
  process.env.E2E_BASE_URL ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:22333");

// Recent past ISO weeks so the import endpoint will backfill the intermediate
// pendente week. (For 2026: week 5 = Jan 26–Feb 1, week 6 = Feb 2–8,
// week 7 = Feb 9–15.)
const WEEK_N_DATE = "2026-01-26";
const WEEK_NPLUS1_DATE = "2026-02-02";
const WEEK_NPLUS2_DATE = "2026-02-09";

test.describe("WoW skips non-published weeks", () => {
  let fx: FixtureIds | null = null;
  let cleanupApi: ReturnType<typeof makeApi> | null = null;
  let cleanupApiContext: Awaited<ReturnType<typeof pwRequest.newContext>> | null = null;
  const suffix = nanoid(6);
  const campaignId = `wow-e2e-${suffix}`;
  const campaignName = `WoW E2E Camp ${suffix}`;

  test("variation correctly skips pendente, follows publish, and shows — when no previous", async ({
    browser,
  }) => {
    // ---- 1. Auth + isolated fixture (real REST APIs) ---------------------
    const apiContext = await pwRequest.newContext();
    const api = makeApi(apiContext, WEB_BASE);
    cleanupApi = api;
    cleanupApiContext = apiContext;
    const browserContext = await browser.newContext({ baseURL: WEB_BASE });
    await loginAsDevUser(apiContext, browserContext, WEB_BASE);

    fx = await createFixture(api, suffix);

    // ---- 2. Import week N (1000) and week N+2 (3000) via real CSV --------
    const csvN = buildGoogleCsv([
      {
        date: WEEK_N_DATE,
        campaignId,
        campaignName,
        cost: 1000,
        impressions: 1000,
        clicks: 100,
        conversions: 10,
      },
    ]);
    const csvNp2 = buildGoogleCsv([
      {
        date: WEEK_NPLUS2_DATE,
        campaignId,
        campaignName,
        cost: 3000,
        impressions: 3000,
        clicks: 300,
        conversions: 30,
      },
    ]);

    const wN = await importCsv(api, fx, csvN);
    const wNp2 = await importCsv(api, fx, csvNp2);

    // Confirm the API treated these as adjacent ISO weeks with N+1 backfilled.
    expect(wN.year).toBe(2026);
    expect(wN.isoWeek).toBe(5);
    expect(wNp2.year).toBe(2026);
    expect(wNp2.isoWeek).toBe(7);
    const weeks = await listWeeks(api, fx.productId);
    const byKey = new Map(weeks.map((w) => [`${w.year}-${w.isoWeek}`, w]));
    expect(byKey.get("2026-5")?.status).toBe("importada");
    expect(byKey.get("2026-6")?.status).toBe("pendente"); // auto-backfilled
    expect(byKey.get("2026-7")?.status).toBe("importada");

    // ---- 3. UI: navigate to product dashboard and pick week N+2 (S07) ---
    const page = await browserContext.newPage();
    await page.goto(`/produtos/${fx.productId}`);
    await expect(page.getByRole("heading", { name: "Painel Analítico" })).toBeVisible();

    const selectWeek = async (isoWeek: number) => {
      // The dashboard auto-picks the latest week (current week of 2026, which
      // is much later than our test fixtures), so we must drive the selector.
      // Option labels look like "S7 · 09/02–15/02" — match by iso-week number
      // anchored against the leading "S".
      await page.getByRole("combobox").first().click();
      await page
        .getByRole("option", { name: new RegExp(`^S${isoWeek}\\b`) })
        .click();
    };

    const investmentCard = () =>
      page
        .locator("div", { hasText: /^Investimento$/ })
        .locator("xpath=ancestor::*[contains(@class,'border')][1]")
        .first();
    const variationText = (card: ReturnType<typeof investmentCard>) =>
      card.locator(".tabular-nums").last();

    // ---- Scenario 1: skip pendente N+1, compare N+2 vs N ----------------
    await selectWeek(7);
    const card1 = investmentCard();
    await expect(card1).toContainText("Investimento");
    await expect(card1).toContainText("3.000,00");
    await expect(variationText(card1)).toHaveText("200,0%");

    // ---- Scenario 2: publish N+1 by importing a CSV for it ---------------
    const csvNp1 = buildGoogleCsv([
      {
        date: WEEK_NPLUS1_DATE,
        campaignId,
        campaignName,
        cost: 2000,
        impressions: 2000,
        clicks: 200,
        conversions: 20,
      },
    ]);
    const wNp1 = await importCsv(api, fx, csvNp1);
    expect(wNp1.isoWeek).toBe(6);
    const weeks2 = await listWeeks(api, fx.productId);
    expect(
      weeks2.find((w) => w.year === 2026 && w.isoWeek === 6)?.status,
    ).toBe("importada");

    await page.reload();
    await selectWeek(7);
    const card2 = investmentCard();
    await expect(card2).toContainText("3.000,00");
    await expect(variationText(card2)).toHaveText("50,0%");
    await expect(variationText(card2)).not.toHaveText("200,0%");

    // ---- Scenario 3: revert N and N+1 to pendente via PATCH /weeks/:id --
    const wkN = weeks2.find((w) => w.year === 2026 && w.isoWeek === 5)!;
    const wkNp1 = weeks2.find((w) => w.year === 2026 && w.isoWeek === 6)!;
    await setWeekStatus(api, wkN.id, "pendente");
    await setWeekStatus(api, wkNp1.id, "pendente");

    await page.reload();
    await selectWeek(7);
    const card3 = investmentCard();
    await expect(card3).toContainText("3.000,00");
    await expect(variationText(card3)).toHaveText("—");

    await browserContext.close();
  });

  test.afterAll(async () => {
    try {
      if (fx && cleanupApi) await deleteFixture(cleanupApi, fx);
    } finally {
      if (cleanupApiContext) await cleanupApiContext.dispose();
    }
  });
});
