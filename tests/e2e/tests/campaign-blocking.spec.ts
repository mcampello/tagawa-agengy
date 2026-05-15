/**
 * Task #50 — Incomplete campaign blocking E2E tests.
 *
 * Verifies that the completeness guard (productId + objectiveId + vehicleId
 * must all be present) is enforced end-to-end across both the CSV import
 * flow and the sync page UI:
 *
 *  1. Backend /imports/confirm — bindings with missing mapping fields are
 *     silently skipped; the response carries the correct `imported` and
 *     `skipped` counts and no partial campaign is written to the database.
 *
 *  2. CSV import UI (client-import.tsx) — uploading a CSV whose campaigns
 *     are all new (unknown platform IDs, no existing DB mapping) causes
 *     every row to show a "Bloqueada" badge in the review step. Advancing
 *     through confirmation produces a toast that names the skipped count.
 *
 *  3. Sync page (sync.tsx) — the /sync page loads with the correct
 *     structure (heading, client selector, navigation buttons) and, when
 *     a preview is triggered without a valid Meta API token, surfaces an
 *     appropriate blocking error rather than fake data — confirming the
 *     page cannot silently import incomplete campaigns.
 */

import { test, expect, request as pwRequest } from "@playwright/test";
import { nanoid } from "nanoid";
import { loginAsDevUser } from "./helpers/auth";
import { makeApi, type ApiClient } from "./helpers/api";
import { pool } from "./helpers/db";

const WEB_BASE =
  process.env.E2E_BASE_URL ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:22333");

// ── Minimal CSV builders ────────────────────────────────────────────────────

function buildMetaCsvWithIds(rows: { id: string; name: string; spend: number }[]): string {
  const header = ["Nome da campanha", "ID da campanha", "Valor usado (BRL)", "Impressões", "Cliques", "Resultados"];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push([JSON.stringify(r.name), r.id, r.spend.toFixed(2), "5000", "200", "10"].join(","));
  }
  return lines.join("\n");
}

function buildGoogleCsvWithDate(
  date: string,
  rows: { id: string; name: string; spend: number }[],
): string {
  const header = ["Dia", "Campanha", "ID da campanha", "Custo", "Impr.", "Cliques", "Conversões"];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push([date, JSON.stringify(r.name), r.id, r.spend.toFixed(2).replace(".", ","), "5000", "200", "10"].join(","));
  }
  return lines.join("\n");
}

// ── Shared fixture setup ────────────────────────────────────────────────────

interface BlockingFixture {
  clientId: string;
  productId: string;
  productName: string;
  objectiveId: string;
  objectiveName: string;
  vehicleId: string;
  vehicleName: string;
}

async function createBlockingFixture(api: ApiClient, suffix: string): Promise<BlockingFixture> {
  const client = await api.post<{ id: string }>("/api/clients", {
    name: `Blocking E2E Client ${suffix}`,
  });
  const productName = `Blocking E2E Produto ${suffix}`;
  const product = await api.post<{ id: string }>("/api/products", {
    clientId: client.id,
    name: productName,
  });
  const objectiveName = `Blocking E2E Obj ${suffix}`;
  const objective = await api.post<{ id: string }>("/api/objectives", {
    name: objectiveName,
  });
  const vehicleName = `Blocking E2E Veh ${suffix}`;
  const vehicle = await api.post<{ id: string }>("/api/vehicles", {
    name: vehicleName,
  });
  return {
    clientId: client.id,
    productId: product.id,
    productName,
    objectiveId: objective.id,
    objectiveName,
    vehicleId: vehicle.id,
    vehicleName,
  };
}

async function deleteBlockingFixture(api: ApiClient, fx: BlockingFixture): Promise<void> {
  try { await api.delete(`/api/clients/${fx.clientId}`); } catch { /* best-effort */ }
  try { await api.delete(`/api/objectives/${fx.objectiveId}`); } catch { /* best-effort */ }
  try { await api.delete(`/api/vehicles/${fx.vehicleId}`); } catch { /* best-effort */ }
}

// ── Suite 1: Backend /imports/confirm completeness guard ────────────────────

test.describe("Suite 1 — /imports/confirm skips incomplete bindings", () => {
  let fx: BlockingFixture | null = null;
  let api: ApiClient | null = null;
  let apiCtx: Awaited<ReturnType<typeof pwRequest.newContext>> | null = null;
  const suffix = nanoid(6);

  test.beforeAll(async () => {
    apiCtx = await pwRequest.newContext();
    api = makeApi(apiCtx, WEB_BASE);
    await apiCtx.post(`${WEB_BASE}/api/auth/dev-login`);
    fx = await createBlockingFixture(api, suffix);
  });

  test.afterAll(async () => {
    try {
      if (fx && api) await deleteBlockingFixture(api, fx);
    } finally {
      await apiCtx?.dispose();
    }
  });

  test("1a — one complete binding is imported; two incomplete bindings are skipped", async () => {
    test.setTimeout(60_000);

    if (!api || !fx) throw new Error("fixture not initialised");

    const campSuffix = nanoid(6);
    const completeId = `blk-complete-${campSuffix}`;
    const missingProductId = `blk-no-product-${campSuffix}`;
    const missingObjectiveId = `blk-no-objective-${campSuffix}`;

    // Preview to get isoWeek / year / dates for a Google CSV.
    // Use a date close to "today" (May 2026) to avoid triggering weeks backfill.
    const csv = buildGoogleCsvWithDate("2026-05-05", [
      { id: completeId, name: `Blk Complete ${campSuffix}`, spend: 100 },
      { id: missingProductId, name: `Blk No Product ${campSuffix}`, spend: 50 },
      { id: missingObjectiveId, name: `Blk No Obj ${campSuffix}`, spend: 30 },
    ]);

    const preview = await api.post<{
      isoWeek: number; year: number; weekStart: string; weekEnd: string;
      periodStart: string; periodEnd: string;
    }>("/api/imports/preview", {
      clientId: fx.clientId,
      platform: "google",
      csvText: csv,
    });

    const bindings = [
      {
        platformCampaignId: completeId,
        campaignNameRaw: `Blk Complete ${campSuffix}`,
        existingCampaignId: null,
        newCampaign: {
          productId: fx.productId,
          objectiveId: fx.objectiveId,
          vehicleId: fx.vehicleId,
          name: `Blk Complete ${campSuffix}`,
        },
        ignored: false,
      },
      {
        platformCampaignId: missingProductId,
        campaignNameRaw: `Blk No Product ${campSuffix}`,
        existingCampaignId: null,
        newCampaign: {
          productId: "",        // empty → incomplete
          objectiveId: fx.objectiveId,
          vehicleId: fx.vehicleId,
          name: `Blk No Product ${campSuffix}`,
        },
        ignored: false,
      },
      {
        platformCampaignId: missingObjectiveId,
        campaignNameRaw: `Blk No Obj ${campSuffix}`,
        existingCampaignId: null,
        newCampaign: {
          productId: fx.productId,
          objectiveId: "",      // empty → incomplete
          vehicleId: fx.vehicleId,
          name: `Blk No Obj ${campSuffix}`,
        },
        ignored: false,
      },
    ];

    const records = [
      { platformCampaignId: completeId, campaignNameRaw: `Blk Complete ${campSuffix}`, spend: 100, impressions: 5000, clicks: 200, conversions: 10 },
      { platformCampaignId: missingProductId, campaignNameRaw: `Blk No Product ${campSuffix}`, spend: 50, impressions: 2500, clicks: 100, conversions: 5 },
      { platformCampaignId: missingObjectiveId, campaignNameRaw: `Blk No Obj ${campSuffix}`, spend: 30, impressions: 1500, clicks: 60, conversions: 3 },
    ];

    interface ConfirmResponse {
      imported: number;
      skipped: number;
      results: { productId: string; productName: string; importId: string }[];
    }

    const resp = await apiCtx!.post(`${WEB_BASE}/api/imports/confirm`, {
      data: {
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
      },
      headers: { "content-type": "application/json" },
    });

    expect(resp.status(), `confirm response: ${await resp.text()}`).toBe(200);
    const body = (await resp.json()) as ConfirmResponse;

    expect(body.imported, "1 complete binding imported").toBe(1);
    expect(body.skipped, "2 incomplete bindings skipped").toBe(2);
    expect(body.results, "results array has 1 entry").toHaveLength(1);
    expect(body.results[0].productId).toBe(fx.productId);

    // Verify DB: only the complete campaign must have been created.
    const db = await pool.query<{ name: string }>(
      `SELECT name FROM campaigns WHERE client_id = $1 AND platform = 'google'
       AND platform_campaign_id = ANY($2::text[])`,
      [fx.clientId, [completeId, missingProductId, missingObjectiveId]],
    );
    const names = db.rows.map((r) => r.name);
    expect(names).toContain(`Blk Complete ${campSuffix}`);
    expect(names).not.toContain(`Blk No Product ${campSuffix}`);
    expect(names).not.toContain(`Blk No Obj ${campSuffix}`);
  });

  test("1b — binding with null vehicleId is also skipped", async () => {
    test.setTimeout(60_000);

    if (!api || !fx) throw new Error("fixture not initialised");

    const campSuffix = nanoid(6);
    const missingVehicleId = `blk-no-vehicle-${campSuffix}`;

    // Use a date close to "today" (May 2026) to avoid triggering weeks backfill.
    const csv = buildGoogleCsvWithDate("2026-05-12", [
      { id: missingVehicleId, name: `Blk No Veh ${campSuffix}`, spend: 75 },
    ]);

    const preview = await api.post<{
      isoWeek: number; year: number; weekStart: string; weekEnd: string;
      periodStart: string; periodEnd: string;
    }>("/api/imports/preview", {
      clientId: fx.clientId,
      platform: "google",
      csvText: csv,
    });

    interface ConfirmResponse { imported: number; skipped: number; results: unknown[] }

    const resp = await apiCtx!.post(`${WEB_BASE}/api/imports/confirm`, {
      data: {
        clientId: fx.clientId,
        platform: "google",
        isoWeek: preview.isoWeek,
        year: preview.year,
        weekStart: preview.weekStart,
        weekEnd: preview.weekEnd,
        periodStart: preview.periodStart,
        periodEnd: preview.periodEnd,
        overwrite: true,
        bindings: [
          {
            platformCampaignId: missingVehicleId,
            campaignNameRaw: `Blk No Veh ${campSuffix}`,
            existingCampaignId: null,
            newCampaign: {
              productId: fx.productId,
              objectiveId: fx.objectiveId,
              vehicleId: "",    // empty → incomplete
              name: `Blk No Veh ${campSuffix}`,
            },
            ignored: false,
          },
        ],
        records: [
          { platformCampaignId: missingVehicleId, campaignNameRaw: `Blk No Veh ${campSuffix}`, spend: 75, impressions: 3000, clicks: 120, conversions: 6 },
        ],
      },
      headers: { "content-type": "application/json" },
    });

    expect(resp.status(), `confirm response: ${await resp.text()}`).toBe(200);
    const body = (await resp.json()) as ConfirmResponse;

    expect(body.imported).toBe(0);
    expect(body.skipped).toBe(1);
    expect(body.results).toHaveLength(0);

    const db = await pool.query<{ id: string }>(
      `SELECT id FROM campaigns WHERE client_id = $1 AND platform_campaign_id = $2`,
      [fx.clientId, missingVehicleId],
    );
    expect(db.rows).toHaveLength(0);
  });
});

// ── Suite 2: CSV import UI — "Bloqueada" badges + skipped toast ─────────────

test.describe("Suite 2 — CSV import UI shows Bloqueada badges and skipped toast", () => {
  let fx: BlockingFixture | null = null;
  let api: ApiClient | null = null;
  let apiCtx: Awaited<ReturnType<typeof pwRequest.newContext>> | null = null;
  const suffix = nanoid(6);

  test.beforeAll(async () => {
    apiCtx = await pwRequest.newContext();
    api = makeApi(apiCtx, WEB_BASE);
    await apiCtx.post(`${WEB_BASE}/api/auth/dev-login`);
    fx = await createBlockingFixture(api, suffix);
  });

  test.afterAll(async () => {
    try {
      if (fx && api) await deleteBlockingFixture(api, fx);
    } finally {
      await apiCtx?.dispose();
    }
  });

  test("2a — new unmapped campaigns show Bloqueada badge in review step", async ({ browser }) => {
    test.setTimeout(120_000);

    if (!fx) throw new Error("fixture not initialised");

    const browserCtx = await browser.newContext({ baseURL: WEB_BASE });
    const page = await browserCtx.newPage();
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));

    try {
      await loginAsDevUser(apiCtx!, browserCtx, WEB_BASE);

      // Two new campaigns whose platform IDs don't exist in the DB.
      const rowSuffix = nanoid(6);
      const csvRows = [
        { id: `blk-ui-alfa-${rowSuffix}`, name: `Blk UI Alfa ${rowSuffix}`, spend: 1500 },
        { id: `blk-ui-beta-${rowSuffix}`, name: `Blk UI Beta ${rowSuffix}`, spend: 800 },
      ];
      const csvText = buildMetaCsvWithIds(csvRows);

      await page.goto(`/clientes/${fx.clientId}/importar`);
      await expect(page.getByRole("heading", { name: /Importar relatório/i })).toBeVisible();

      // Ensure Meta Ads platform is selected (default may be Google).
      const platformTrigger = page.locator('[role="combobox"]').first();
      if (!(await platformTrigger.innerText()).includes("Meta")) {
        await platformTrigger.click();
        await page.getByRole("option", { name: "Meta Ads" }).first().click();
      }

      // Inject the CSV into the hidden file input.
      await page.locator('input[type="file"]').setInputFiles({
        name: "blk-test.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csvText, "utf8"),
      });

      // Click the "Analisar arquivo" button that appears after file selection.
      const analyzeBtn = page.getByRole("button", { name: /Analisar arquivo/i });
      await expect(analyzeBtn).toBeEnabled({ timeout: 10_000 });
      await analyzeBtn.click();

      // Step 2 (Revisar) becomes active.
      await expect(page.getByText(/2\.\s*Revisar/i)).toHaveClass(/font-semibold|tg-red/, { timeout: 30_000 });

      // Both new campaigns should show "Bloqueada" (Lock icon badge).
      const bloqueadaBadges = page.getByText("Bloqueada");
      await expect(bloqueadaBadges.first()).toBeVisible({ timeout: 10_000 });
      const count = await bloqueadaBadges.count();
      expect(count, "one Bloqueada badge per unmapped new campaign").toBeGreaterThanOrEqual(2);

      // No "OK para importar" badge should be present (nothing is mapped yet).
      await expect(page.getByText("OK para importar")).toHaveCount(0);
    } finally {
      await browserCtx.close();
    }
  });

  test("2b — pre-confirmation dialog shows blocked count and summary for incomplete rows", async ({ browser }) => {
    test.setTimeout(120_000);

    if (!fx) throw new Error("fixture not initialised");

    const browserCtx = await browser.newContext({ baseURL: WEB_BASE });
    const page = await browserCtx.newPage();
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));

    try {
      await loginAsDevUser(apiCtx!, browserCtx, WEB_BASE);

      const rowSuffix = nanoid(6);
      const csvRows = [
        { id: `blk-dlg-alfa-${rowSuffix}`, name: `Blk Dialog Alfa ${rowSuffix}`, spend: 1000 },
        { id: `blk-dlg-beta-${rowSuffix}`, name: `Blk Dialog Beta ${rowSuffix}`, spend: 500 },
      ];
      const csvText = buildMetaCsvWithIds(csvRows);

      await page.goto(`/clientes/${fx.clientId}/importar`);

      // Set Meta Ads platform.
      const platformTrigger = page.locator('[role="combobox"]').first();
      if (!(await platformTrigger.innerText()).includes("Meta")) {
        await platformTrigger.click();
        await page.getByRole("option", { name: "Meta Ads" }).first().click();
      }

      // Upload CSV.
      await page.locator('input[type="file"]').setInputFiles({
        name: "blk-dialog-test.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csvText, "utf8"),
      });

      const analyzeBtn = page.getByRole("button", { name: /Analisar arquivo/i });
      await expect(analyzeBtn).toBeEnabled({ timeout: 10_000 });
      await analyzeBtn.click();

      // Wait for step 2 (Revisar).
      await expect(page.getByText(/2\.\s*Revisar/i)).toHaveClass(/font-semibold|tg-red/, { timeout: 30_000 });

      // "Bloqueada" badges present — no mapping selected for any row.
      await expect(page.getByText("Bloqueada").first()).toBeVisible({ timeout: 10_000 });

      // Click "Confirmar importação" to open the pre-confirmation summary dialog.
      await page.getByRole("button", { name: /Confirmar importação/i }).click();

      // The dialog "Resumo da importação" should open.
      await expect(page.getByText("Resumo da importação")).toBeVisible({ timeout: 10_000 });

      // The dialog must report how many campaigns are blocked.
      // Verifies text like "2 serão ignoradas por dados incompletos".
      await expect(page.getByText(/serão ignoradas por dados incompletos/i)).toBeVisible({ timeout: 5_000 });

      // The "Bloqueadas" stat box inside the dialog must show 2.
      const bloqueadasBox = page.locator('[class*="bg-slate-100"]').filter({ hasText: /Bloqueadas/i });
      await expect(bloqueadasBox).toBeVisible({ timeout: 5_000 });
      await expect(bloqueadasBox.getByText("2")).toBeVisible();

      // The final submit button must be disabled since willImport === 0
      // (nothing mapped — the guard prevents submitting all-blocked imports).
      const submitBtn = page.locator('[data-testid="button-confirm-import-submit"]');
      await expect(submitBtn).toBeDisabled({ timeout: 5_000 });
      await expect(submitBtn).toContainText("Nada para importar");
    } finally {
      await browserCtx.close();
    }
  });

  test("2c — mixed import: one mapped + one blocked yields imported=1 skipped=1 in API response and toast", async ({ browser }) => {
    test.setTimeout(120_000);

    if (!fx) throw new Error("fixture not initialised");

    const rowSuffix = nanoid(6);
    // Two new unknown IDs — both start as "Bloqueada" (no existing DB match).
    // We'll manually fill in row 1's product/objective/vehicle via the UI dropdowns.
    const csvRows = [
      { id: `blk-mix-mapped-${rowSuffix}`, name: `Blk Mix Mapped ${rowSuffix}`, spend: 2000 },
      { id: `blk-mix-unknown-${rowSuffix}`, name: `Blk Mix Unknown ${rowSuffix}`, spend: 500 },
    ];
    // Use Google CSV (date detected → no manual period selector) to keep step 2 clean.
    const csvText = buildGoogleCsvWithDate("2026-05-05", csvRows);

    const browserCtx = await browser.newContext({ baseURL: WEB_BASE });
    const page = await browserCtx.newPage();
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));

    try {
      await loginAsDevUser(apiCtx!, browserCtx, WEB_BASE);

      await page.goto(`/clientes/${fx.clientId}/importar`);
      await expect(page.getByRole("heading", { name: /Importar relatório/i })).toBeVisible({ timeout: 15_000 });

      // Google Ads is the default platform; keep it.
      await page.locator('input[type="file"]').setInputFiles({
        name: "blk-mixed.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csvText, "utf8"),
      });

      const analyzeBtn = page.getByRole("button", { name: /Analisar arquivo/i });
      await expect(analyzeBtn).toBeEnabled({ timeout: 10_000 });
      await analyzeBtn.click();

      await expect(page.getByText(/2\.\s*Revisar/i)).toHaveClass(/font-semibold|tg-red/, { timeout: 30_000 });

      // Both rows start as "Bloqueada" (new, unmapped campaigns).
      await expect(page.getByText("Bloqueada").first()).toBeVisible({ timeout: 10_000 });

      // Manually select Produto / Objetivo / Veículo for the FIRST row only.
      // Row dropdowns have explicit <label> elements ("Produto", "Objetivo", "Veículo")
      // while the filter selects at the top of step 2 do not, so we scope each combobox
      // to its label's parent div — reliably targeting the first row's selects regardless
      // of how many filter comboboxes appear before them in the DOM.
      const row1ProdCombo = page.getByText("Produto", { exact: true }).first().locator("..").locator('[role="combobox"]');
      const row1ObjCombo  = page.getByText("Objetivo", { exact: true }).first().locator("..").locator('[role="combobox"]');
      const row1VehCombo  = page.getByText("Veículo",  { exact: true }).first().locator("..").locator('[role="combobox"]');
      await row1ProdCombo.click();
      await page.getByRole("option", { name: fx.productName, exact: true }).first().click();
      await row1ObjCombo.click();
      await page.getByRole("option", { name: fx.objectiveName, exact: true }).first().click();
      await row1VehCombo.click();
      await page.getByRole("option", { name: fx.vehicleName, exact: true }).first().click();

      // Now row 1 should show "OK para importar"; row 2 remains "Bloqueada".
      await expect(page.getByText("OK para importar")).toBeVisible({ timeout: 5_000 });
      // Use .first() to avoid strict-mode on unrelated sidebar text that contains "Bloqueada".
      await expect(page.getByText("Bloqueada").first()).toBeVisible({ timeout: 3_000 });

      // Open the pre-confirmation dialog.
      await page.getByRole("button", { name: /Confirmar importação/i }).click();
      await expect(page.getByText("Resumo da importação")).toBeVisible({ timeout: 10_000 });

      // Dialog must show 1 to import, 1 blocked.
      await expect(page.getByText(/serão ignoradas por dados incompletos/i)).toBeVisible({ timeout: 5_000 });
      const bloqueadasBox = page.locator('[class*="bg-slate-100"]').filter({ hasText: /Bloqueadas/i });
      await expect(bloqueadasBox.getByText("1")).toBeVisible({ timeout: 5_000 });

      // Register response interceptor BEFORE clicking submit.
      const confirmResponsePromise = page.waitForResponse(
        (r) => r.url().includes("/imports/confirm") && r.request().method() === "POST",
        { timeout: 30_000 },
      );

      // Click the enabled submit button ("Importar 1 campanha(s)").
      const submitBtn = page.locator('[data-testid="button-confirm-import-submit"]');
      await expect(submitBtn).toBeEnabled({ timeout: 5_000 });
      await submitBtn.click();

      // Handle overwrite dialog if the same week was previously imported.
      const overwriteBtn = page.getByRole("button", { name: /Sobrescrever/i });
      if (await overwriteBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await overwriteBtn.click();
      }

      // Validate API response counts.
      const confirmResponse = await confirmResponsePromise;
      expect(confirmResponse.status(), "confirm endpoint must return 200").toBe(200);

      interface ConfirmResp { imported: number; skipped: number }
      const body = (await confirmResponse.json()) as ConfirmResp;
      expect(body.imported, "one complete campaign imported").toBe(1);
      expect(body.skipped, "one unmapped/incomplete campaign skipped").toBe(1);

      // The success toast is shown immediately after the response, before navigation.
      // Toast text: "1 campanha(s) importada(s), 1 ignorada(s) por dados incompletos."
      // Use .first() to avoid strict-mode on the aria-live region that mirrors the toast.
      await expect(page.getByText(/1 campanha\(s\) importada\(s\)/i).first()).toBeVisible({ timeout: 5_000 });
      await expect(page.getByText(/ignorada\(s\) por dados incompletos/i).first()).toBeVisible({ timeout: 3_000 });
    } finally {
      await browserCtx.close();
    }
  });
});

// ── Suite 3: Sync page UI — structure and blocking on invalid token ──────────

test.describe("Suite 3 — Sync page structure and token-blocking behaviour", () => {
  let api: ApiClient | null = null;
  let apiCtx: Awaited<ReturnType<typeof pwRequest.newContext>> | null = null;

  test.beforeAll(async () => {
    apiCtx = await pwRequest.newContext();
    api = makeApi(apiCtx, WEB_BASE);
    await apiCtx.post(`${WEB_BASE}/api/auth/dev-login`);
  });

  test.afterAll(async () => {
    await apiCtx?.dispose();
  });

  test("3a — sync page renders required UI elements", async ({ browser }) => {
    test.setTimeout(60_000);

    const browserCtx = await browser.newContext({ baseURL: WEB_BASE });
    const page = await browserCtx.newPage();
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));

    try {
      await loginAsDevUser(apiCtx!, browserCtx, WEB_BASE);
      await page.goto("/sync");

      await expect(page.getByRole("heading", { name: /Sincronização Meta/i })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/Pré-visualização sob demanda/i)).toBeVisible();
      await expect(page.getByLabel("Cliente")).toBeVisible().catch(async () => {
        // Fallback: the select is not labelled with <label for=> in some renders.
        await expect(page.locator('[data-testid="select-sync-client"]')).toBeVisible();
      });
      await expect(page.locator('[data-testid="link-sync-history"]')).toBeVisible();
      await expect(page.locator('[data-testid="link-sync-settings"]')).toBeVisible();
    } finally {
      await browserCtx.close();
    }
  });

  test("3b — triggering sync preview without a valid Meta token returns a blocking error", async ({ browser }) => {
    test.setTimeout(90_000);

    const suffix = nanoid(6);
    let clientId: string | null = null;

    const browserCtx = await browser.newContext({ baseURL: WEB_BASE });
    const page = await browserCtx.newPage();
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));

    try {
      await loginAsDevUser(apiCtx!, browserCtx, WEB_BASE);

      // Create a client with a fake ad_account_id so it appears in the dropdown.
      const client = await api!.post<{ id: string }>("/api/clients", {
        name: `Sync Blocking E2E ${suffix}`,
      });
      clientId = client.id;

      // Set a fake meta_ad_account_id so the client appears as eligible.
      await pool.query(
        `UPDATE clients SET meta_ad_account_id = $1 WHERE id = $2`,
        [`act_fake_${suffix}`, clientId],
      );

      await page.goto("/sync");
      await expect(page.getByRole("heading", { name: /Sincronização Meta/i })).toBeVisible({ timeout: 15_000 });

      // Select the test client from the dropdown.
      const clientSelect = page.locator('[data-testid="select-sync-client"]');
      await expect(clientSelect).toBeVisible();
      await clientSelect.selectOption({ label: `Sync Blocking E2E ${suffix}` });

      // Trigger the dry-run preview.
      const previewBtn = page.getByRole("button", { name: /Buscar dados|Pré-visualizar/i });
      await expect(previewBtn).toBeVisible({ timeout: 10_000 });
      await previewBtn.click();

      // Without a real Meta token the preview must fail. Assert either:
      //   (a) an error toast mentioning the token issue, OR
      //   (b) an inline banner with the token-invalid message.
      // Either way, the "Bloqueadas" stat section must NOT appear (no fake data shown).
      const tokenError = page.getByText(/Token Meta inv[aá]lido|Token inv[aá]lido|Falha ao/i);
      await expect(tokenError.first()).toBeVisible({ timeout: 30_000 });

      // Crucially, the summary stats (including "Bloqueadas") must NOT be rendered
      // because no valid preview data was returned from the failing token call.
      await expect(page.getByText(/^Bloqueadas$/).first()).not.toBeVisible({ timeout: 3_000 });
    } finally {
      await browserCtx.close();
      if (clientId) {
        await pool.query(`DELETE FROM clients WHERE id = $1`, [clientId]).catch(() => {});
      }
    }
  });

  test("3c — sync settings and history pages are reachable", async ({ browser }) => {
    test.setTimeout(60_000);

    const browserCtx = await browser.newContext({ baseURL: WEB_BASE });
    const page = await browserCtx.newPage();

    try {
      await loginAsDevUser(apiCtx!, browserCtx, WEB_BASE);

      await page.goto("/sync");
      await expect(page.locator('[data-testid="link-sync-settings"]')).toBeVisible({ timeout: 15_000 });
      await page.locator('[data-testid="link-sync-settings"]').click();
      await expect(page).toHaveURL(/\/sync\/configuracoes/, { timeout: 15_000 });

      await page.goto("/sync");
      await expect(page.locator('[data-testid="link-sync-history"]')).toBeVisible({ timeout: 15_000 });
      await page.locator('[data-testid="link-sync-history"]').click();
      await expect(page).toHaveURL(/\/sync\/historico/, { timeout: 15_000 });
    } finally {
      await browserCtx.close();
    }
  });
});

// ── Suite 4: Sync "Mapear e confirmar manualmente" path ──────────────────────
//
// sync.tsx routes users to /clientes/{id}/importar?fromSync=1&platform=meta&...
// when they click "Mapear e confirmar manualmente". This suite verifies that the
// same completeness guard is enforced in that sync-initiated import path:
// one auto-linked (complete) campaign is imported, one unmapped campaign is
// skipped, and the API response + toast report the correct counts.

test.describe("Suite 4 — Sync manual-confirm path (fromSync=1) enforces blocking and reports skipped count", () => {
  let fx: BlockingFixture | null = null;
  let api: ApiClient | null = null;
  let apiCtx: Awaited<ReturnType<typeof pwRequest.newContext>> | null = null;
  const suffix = nanoid(6);

  test.beforeAll(async () => {
    apiCtx = await pwRequest.newContext();
    api = makeApi(apiCtx, WEB_BASE);
    await apiCtx.post(`${WEB_BASE}/api/auth/dev-login`);
    fx = await createBlockingFixture(api, `S4-${suffix}`);
  });

  test.afterAll(async () => {
    try {
      if (fx && api) await deleteBlockingFixture(api, fx);
    } finally {
      await apiCtx?.dispose();
    }
  });

  test("4a — sync manual-confirm path: Bloqueada badge and disabled submit when all rows unmapped", async ({ browser }) => {
    test.setTimeout(120_000);

    if (!fx) throw new Error("fixture not initialised");

    const rowSuffix = nanoid(6);
    const browserCtx = await browser.newContext({ baseURL: WEB_BASE });
    const page = await browserCtx.newPage();
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));

    try {
      await loginAsDevUser(apiCtx!, browserCtx, WEB_BASE);

      const csvText = buildMetaCsvWithIds([
        { id: `s4-unknown-alfa-${rowSuffix}`, name: `S4 Unknown Alfa ${rowSuffix}`, spend: 1500 },
        { id: `s4-unknown-beta-${rowSuffix}`, name: `S4 Unknown Beta ${rowSuffix}`, spend: 800 },
      ]);

      // Navigate via the URL that sync.tsx generates when the user clicks
      // "Mapear e confirmar manualmente".
      await page.goto(
        `/clientes/${fx.clientId}/importar?fromSync=1&platform=meta&year=2026&isoWeek=19`,
      );
      await expect(page.getByRole("heading", { name: /Importar relatório/i })).toBeVisible({ timeout: 15_000 });

      await page.locator('input[type="file"]').setInputFiles({
        name: "s4-unknown.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csvText, "utf8"),
      });

      const analyzeBtn = page.getByRole("button", { name: /Analisar arquivo/i });
      await expect(analyzeBtn).toBeEnabled({ timeout: 10_000 });
      await analyzeBtn.click();

      await expect(page.getByText(/2\.\s*Revisar/i)).toHaveClass(/font-semibold|tg-red/, { timeout: 30_000 });

      // Both rows unmapped → both Bloqueada.
      const badges = page.getByText("Bloqueada");
      await expect(badges.first()).toBeVisible({ timeout: 10_000 });
      expect(await badges.count()).toBeGreaterThanOrEqual(2);

      // Open the dialog.
      await page.getByRole("button", { name: /Confirmar importação/i }).click();
      await expect(page.getByText("Resumo da importação")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText(/serão ignoradas por dados incompletos/i)).toBeVisible({ timeout: 5_000 });

      // Submit must be disabled — nothing to import.
      const submitBtn = page.locator('[data-testid="button-confirm-import-submit"]');
      await expect(submitBtn).toBeDisabled({ timeout: 5_000 });
      await expect(submitBtn).toContainText("Nada para importar");
    } finally {
      await browserCtx.close();
    }
  });

  test("4b — sync manual-confirm path: one mapped + one blocked yields imported=1 skipped=1 in API and toast", async ({ browser }) => {
    test.setTimeout(120_000);

    if (!fx) throw new Error("fixture not initialised");

    const rowSuffix = nanoid(6);
    // Two new unknown IDs. We'll manually map row 1 via the UI dropdowns to create
    // a mixed-state import that exercises the blocking guard in the sync path.
    const csvRows = [
      { id: `s4-mapped-${rowSuffix}`, name: `S4 Mapped ${rowSuffix}`, spend: 3000 },
      { id: `s4-blocked-${rowSuffix}`, name: `S4 Blocked ${rowSuffix}`, spend: 600 },
    ];
    const csvText = buildGoogleCsvWithDate("2026-05-12", csvRows);

    const browserCtx = await browser.newContext({ baseURL: WEB_BASE });
    const page = await browserCtx.newPage();
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));

    try {
      await loginAsDevUser(apiCtx!, browserCtx, WEB_BASE);

      // Navigate via the URL that sync.tsx generates when clicking "Mapear e confirmar manualmente".
      await page.goto(
        `/clientes/${fx.clientId}/importar?fromSync=1&platform=google&year=2026&isoWeek=20`,
      );
      await expect(page.getByRole("heading", { name: /Importar relatório/i })).toBeVisible({ timeout: 15_000 });

      await page.locator('input[type="file"]').setInputFiles({
        name: "s4-mixed.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csvText, "utf8"),
      });

      const analyzeBtn = page.getByRole("button", { name: /Analisar arquivo/i });
      await expect(analyzeBtn).toBeEnabled({ timeout: 10_000 });
      await analyzeBtn.click();

      await expect(page.getByText(/2\.\s*Revisar/i)).toHaveClass(/font-semibold|tg-red/, { timeout: 30_000 });

      // Both rows start as "Bloqueada" (no existing DB mapping).
      await expect(page.getByText("Bloqueada").first()).toBeVisible({ timeout: 10_000 });

      // Map row 1 via label-scoped selectors — row dropdowns have explicit <label>
      // elements ("Produto", "Objetivo", "Veículo"); filter selects at the top of
      // step 2 do not, so this reliably targets the first row regardless of the
      // number of filter comboboxes rendered above the rows in the DOM.
      const row1ProdCombo = page.getByText("Produto", { exact: true }).first().locator("..").locator('[role="combobox"]');
      const row1ObjCombo  = page.getByText("Objetivo", { exact: true }).first().locator("..").locator('[role="combobox"]');
      const row1VehCombo  = page.getByText("Veículo",  { exact: true }).first().locator("..").locator('[role="combobox"]');
      await row1ProdCombo.click();
      await page.getByRole("option", { name: fx.productName, exact: true }).first().click();
      await row1ObjCombo.click();
      await page.getByRole("option", { name: fx.objectiveName, exact: true }).first().click();
      await row1VehCombo.click();
      await page.getByRole("option", { name: fx.vehicleName, exact: true }).first().click();

      // Row 1 is now "OK para importar"; row 2 stays "Bloqueada".
      await expect(page.getByText("OK para importar")).toBeVisible({ timeout: 5_000 });
      // Use .first() to avoid strict-mode on unrelated sidebar text that contains "Bloqueada".
      await expect(page.getByText("Bloqueada").first()).toBeVisible({ timeout: 3_000 });

      // Open pre-confirmation dialog.
      await page.getByRole("button", { name: /Confirmar importação/i }).click();
      await expect(page.getByText("Resumo da importação")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText(/serão ignoradas por dados incompletos/i)).toBeVisible({ timeout: 5_000 });
      const bloqueadasBox = page.locator('[class*="bg-slate-100"]').filter({ hasText: /Bloqueadas/i });
      await expect(bloqueadasBox.getByText("1")).toBeVisible({ timeout: 5_000 });

      // Register response interceptor BEFORE clicking submit.
      const confirmResponsePromise = page.waitForResponse(
        (r) => r.url().includes("/imports/confirm") && r.request().method() === "POST",
        { timeout: 30_000 },
      );

      const submitBtn = page.locator('[data-testid="button-confirm-import-submit"]');
      await expect(submitBtn).toBeEnabled({ timeout: 5_000 });
      await submitBtn.click();

      // Handle overwrite dialog if the same week was previously imported.
      const overwriteBtn = page.getByRole("button", { name: /Sobrescrever/i });
      if (await overwriteBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await overwriteBtn.click();
      }

      // Validate API response: imported=1 (mapped row), skipped=1 (blocked row).
      const confirmResponse = await confirmResponsePromise;
      expect(confirmResponse.status(), "confirm endpoint must return 200").toBe(200);

      interface ConfirmResp { imported: number; skipped: number }
      const body = (await confirmResponse.json()) as ConfirmResp;
      expect(body.imported, "one mapped campaign imported via sync manual-confirm path").toBe(1);
      expect(body.skipped, "one blocked/unmapped campaign skipped via sync manual-confirm path").toBe(1);

      // Toast: "1 campanha(s) importada(s), 1 ignorada(s) por dados incompletos."
      // Use .first() to avoid strict-mode on the aria-live region that mirrors the toast.
      await expect(page.getByText(/1 campanha\(s\) importada\(s\)/i).first()).toBeVisible({ timeout: 5_000 });
      await expect(page.getByText(/ignorada\(s\) por dados incompletos/i).first()).toBeVisible({ timeout: 3_000 });
    } finally {
      await browserCtx.close();
    }
  });
});
