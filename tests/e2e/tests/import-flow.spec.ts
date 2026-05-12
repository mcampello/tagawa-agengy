/**
 * AGE-39 — Weekly CSV import E2E (Playwright).
 *
 * Drives the live web UI in a real browser:
 *   - Logs in via /login using AUTH_USER + AUTH_PASSWORD env vars.
 *   - Creates a fixture client/product/objective/vehicle through the API.
 *   - Walks the four import scenarios end-to-end through the UI:
 *       1) Clean Google week-13 import → success toast + week marked
 *          'Importada' + 2 campaigns appear bound to the fixture entities,
 *          tagged correctly on the campaigns dashboard.
 *       2) Re-uploading the SAME CSV → 'Sobrescrever' confirmation
 *          → after overwriting, no duplicate campaigns or imports.
 *       3) Google week-14 → coexists with week-13; campaigns reused via
 *          platformCampaignId (still 2, not 4).
 *       4) Meta week-13 → coexists with Google week-13; final state is
 *          2 google + 2 meta campaigns visible on the dashboard.
 *   - Always tears down the fixture client (cascade).
 */

import { test, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const AUTH_USER = process.env.AUTH_USER;
const AUTH_PASSWORD = process.env.AUTH_PASSWORD;

interface Campaign {
  id: string;
  productId: string;
  platform: "google" | "meta" | "tiktok";
  platformCampaignId: string;
  name: string;
  objectiveId: string;
  vehicleId: string;
}

interface Week {
  id: string;
  isoWeek: number;
  year: number;
  status: "pendente" | "importada" | "publicada" | "sem_veiculacao";
}

interface ImportRow {
  id: string;
  weekId: string;
  platform: "google" | "meta" | "tiktok";
}

function fixture(name: string): string {
  return readFileSync(join(repoRoot, "tests/fixtures", name), "utf8");
}

async function getJson<T>(request: APIRequestContext, path: string): Promise<T> {
  const res = await request.get(path);
  expect(res.status(), `${path} → ${await res.text()}`).toBe(200);
  return (await res.json()) as T;
}

async function apiLogin(request: APIRequestContext): Promise<void> {
  if (!AUTH_USER || !AUTH_PASSWORD) {
    throw new Error("AUTH_USER and AUTH_PASSWORD must be set in the environment");
  }
  const res = await request.post("/api/auth/login", {
    data: { email: AUTH_USER, password: AUTH_PASSWORD },
  });
  expect(res.status(), await res.text()).toBe(200);
}

async function uiLogin(page: Page): Promise<void> {
  if (!AUTH_USER || !AUTH_PASSWORD) {
    throw new Error("AUTH_USER and AUTH_PASSWORD must be set in the environment");
  }
  await page.goto("/login");
  await page.locator("#email").fill(AUTH_USER);
  await page.locator("#password").fill(AUTH_PASSWORD);
  await page.getByRole("button", { name: /^Entrar$/ }).click();
  await Promise.race([
    page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 30_000 }),
    page.locator('a[href$="/clientes"]').first().waitFor({ state: "visible", timeout: 30_000 }),
  ]);
}

interface Fixtures {
  clientId: string;
  productId: string;
  objectiveId: string;
  vehicleId: string;
  clientName: string;
  productName: string;
  objectiveName: string;
  vehicleName: string;
}

async function createFixtures(request: APIRequestContext, suffix: string): Promise<Fixtures> {
  const clientName = `E2E Import ${suffix}`;
  const productName = `E2E Produto ${suffix}`;
  const objectiveName = `E2E Objetivo ${suffix}`;
  const vehicleName = `E2E Veículo ${suffix}`;

  const c = await request.post("/api/clients", { data: { name: clientName } });
  expect(c.status(), await c.text()).toBe(200);
  const clientId = ((await c.json()) as { id: string }).id;

  const p = await request.post("/api/products", { data: { clientId, name: productName } });
  expect(p.status(), await p.text()).toBe(200);
  const productId = ((await p.json()) as { id: string }).id;

  const o = await request.post("/api/objectives", { data: { name: objectiveName } });
  expect(o.status(), await o.text()).toBe(200);
  const objectiveId = ((await o.json()) as { id: string }).id;

  const v = await request.post("/api/vehicles", { data: { name: vehicleName } });
  expect(v.status(), await v.text()).toBe(200);
  const vehicleId = ((await v.json()) as { id: string }).id;

  return { clientId, productId, objectiveId, vehicleId, clientName, productName, objectiveName, vehicleName };
}

async function setPlatform(page: Page, label: "Google Ads" | "Meta Ads"): Promise<void> {
  const trigger = page.locator('[role="combobox"]').first();
  if ((await trigger.innerText()).trim().includes(label)) return;
  await trigger.click();
  await page.getByRole("option", { name: label }).first().click();
}

async function uploadCsv(page: Page, fixtureName: string): Promise<void> {
  const input = page.locator('input[type="file"]');
  await input.setInputFiles({
    name: fixtureName,
    mimeType: "text/csv",
    buffer: Buffer.from(fixture(fixtureName), "utf8"),
  });
  await expect(page.getByRole("button", { name: /Analisar arquivo/i })).toBeEnabled();
  await page.getByRole("button", { name: /Analisar arquivo/i }).click();
  await expect(page.getByText(/2\.\s*Revisar/i)).toHaveClass(/font-semibold|tg-red/, { timeout: 30_000 });
}

async function selectInRow(row: Locator, page: Page, fieldLabel: "Produto" | "Objetivo" | "Veículo", optionLabel: string): Promise<void> {
  const idx = { Produto: 0, Objetivo: 1, Veículo: 2 }[fieldLabel];
  const trigger = row.locator('[role="combobox"]').nth(idx);
  if ((await trigger.innerText()).trim() === optionLabel) return;
  await trigger.click();
  await page.getByRole("option", { name: optionLabel, exact: true }).first().click();
}

async function bindAllRowsAndConfirm(page: Page, fx: Fixtures, expectConflict: boolean): Promise<void> {
  const rows = page.locator('div.divide-y > div');
  const count = await rows.count();
  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);
    const triggerCount = await row.locator('[role="combobox"]').count();
    if (triggerCount === 0) continue; // auto-linked row
    await selectInRow(row, page, "Produto", fx.productName);
    await selectInRow(row, page, "Objetivo", fx.objectiveName);
    await selectInRow(row, page, "Veículo", fx.vehicleName);
  }

  await page.getByRole("button", { name: /^Confirmar importação$/ }).click();

  if (expectConflict) {
    await expect(page.getByText(/J[aá] existe importa[cç][aã]o para esta semana/i))
      .toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /^Sobrescrever$/ }).click();
  }

  await expect(page.getByText(/Importação conclu[ií]da/i).first()).toBeVisible({ timeout: 30_000 });
}

/**
 * Visit /produtos/:productId/campanhas and assert the dashboard renders the
 * expected number of campaigns, each tagged with the fixture objective and
 * vehicle. This satisfies the "verify in the panel" requirement of AGE-39.
 */
async function assertCampaignsDashboard(
  page: Page,
  fx: Fixtures,
  expected: { platformCampaignId: string; platformLabel: "google" | "meta" }[],
): Promise<void> {
  await page.goto(`/produtos/${fx.productId}/campanhas`);
  const table = page.locator("table").first();
  await expect(table).toBeVisible({ timeout: 15_000 });

  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(expected.length);

  for (const exp of expected) {
    const row = rows.filter({ hasText: exp.platformCampaignId }).first();
    await expect(row, `dashboard row for ${exp.platformCampaignId}`).toBeVisible();
    await expect(row, `dashboard row tags objective=${fx.objectiveName}`).toContainText(fx.objectiveName);
    await expect(row, `dashboard row tags vehicle=${fx.vehicleName}`).toContainText(fx.vehicleName);
    await expect(row, `dashboard row tags platform=${exp.platformLabel}`).toContainText(new RegExp(exp.platformLabel, "i"));
  }
}

test.describe("AGE-39 weekly import flow", () => {
  test("substitutes and tags campaigns across weeks and platforms", async ({ browser, request }) => {
    test.setTimeout(240_000);

    await apiLogin(request);
    const suffix = Math.random().toString(36).slice(2, 8);
    const fx = await createFixtures(request, suffix);

    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));

    try {
      await uiLogin(page);
      await expect(page).not.toHaveURL(/\/login$/);

      // ────────────────────────────────────────────────────────────────
      // Scenario 1 — Clean Google week-13 import via the UI
      // ────────────────────────────────────────────────────────────────
      await page.goto(`/clientes/${fx.clientId}/importar`);
      await setPlatform(page, "Google Ads");
      await uploadCsv(page, "google-week-n.csv");

      await expect(page.getByText("Nova campanha").first()).toBeVisible();

      await bindAllRowsAndConfirm(page, fx, /*expectConflict*/ false);

      const camps1 = await getJson<Campaign[]>(request, `/api/campaigns?productId=${fx.productId}`);
      expect(camps1, "2 campaigns after first import").toHaveLength(2);
      expect(new Set(camps1.map((c) => c.platformCampaignId)))
        .toEqual(new Set(["e2e-gads-001", "e2e-gads-002"]));
      expect(camps1.every((c) => c.platform === "google")).toBe(true);
      expect(camps1.every((c) => c.objectiveId === fx.objectiveId)).toBe(true);
      expect(camps1.every((c) => c.vehicleId === fx.vehicleId)).toBe(true);

      const weeks1 = await getJson<Week[]>(request, `/api/weeks?productId=${fx.productId}`);
      const w13 = weeks1.find((w) => w.year === 2026 && w.isoWeek === 13);
      expect(w13?.status, "week 13 marked importada").toBe("importada");

      // Painel do produto: dashboard shows the imported campaigns tagged.
      await assertCampaignsDashboard(page, fx, [
        { platformCampaignId: "e2e-gads-001", platformLabel: "google" },
        { platformCampaignId: "e2e-gads-002", platformLabel: "google" },
      ]);

      // ────────────────────────────────────────────────────────────────
      // Scenario 2 — Re-upload SAME week → "Sobrescrever" → no duplicates
      // ────────────────────────────────────────────────────────────────
      await page.goto(`/clientes/${fx.clientId}/importar`);
      await setPlatform(page, "Google Ads");
      await uploadCsv(page, "google-week-n.csv");

      await expect(page.getByText(/Vincula[cç][aã]o autom[aá]tica/i).first()).toBeVisible();

      await bindAllRowsAndConfirm(page, fx, /*expectConflict*/ true);

      const camps2 = await getJson<Campaign[]>(request, `/api/campaigns?productId=${fx.productId}`);
      expect(camps2, "no duplicate campaigns after overwrite").toHaveLength(2);

      const imports2 = await getJson<ImportRow[]>(request, `/api/imports?productId=${fx.productId}`);
      const w13Id = w13?.id;
      const w13Imports = imports2.filter((i) => i.platform === "google" && i.weekId === w13Id);
      expect(w13Imports, "exactly 1 google-week13 import row after overwrite").toHaveLength(1);

      // Dashboard still shows the same two campaigns (no duplication).
      await assertCampaignsDashboard(page, fx, [
        { platformCampaignId: "e2e-gads-001", platformLabel: "google" },
        { platformCampaignId: "e2e-gads-002", platformLabel: "google" },
      ]);

      // ────────────────────────────────────────────────────────────────
      // Scenario 3 — Google week N+1 coexists with week N
      // ────────────────────────────────────────────────────────────────
      await page.goto(`/clientes/${fx.clientId}/importar`);
      await setPlatform(page, "Google Ads");
      await uploadCsv(page, "google-week-n-plus-1.csv");
      await bindAllRowsAndConfirm(page, fx, /*expectConflict*/ false);

      const weeks3 = await getJson<Week[]>(request, `/api/weeks?productId=${fx.productId}`);
      const importedWeeks = weeks3
        .filter((w) => w.status === "importada")
        .map((w) => w.isoWeek)
        .sort();
      expect(importedWeeks).toEqual(expect.arrayContaining([13, 14]));

      const camps3 = await getJson<Campaign[]>(request, `/api/campaigns?productId=${fx.productId}`);
      expect(camps3, "different weeks must reuse campaigns via platformCampaignId").toHaveLength(2);

      // ────────────────────────────────────────────────────────────────
      // Scenario 4 — Meta week-13 coexists with Google week-13
      // ────────────────────────────────────────────────────────────────
      await page.goto(`/clientes/${fx.clientId}/importar`);
      await setPlatform(page, "Meta Ads");
      await uploadCsv(page, "meta-week-n.csv");
      await bindAllRowsAndConfirm(page, fx, /*expectConflict*/ false);

      const camps4 = await getJson<Campaign[]>(request, `/api/campaigns?productId=${fx.productId}`);
      expect(camps4, "2 google + 2 meta campaigns").toHaveLength(4);
      const platforms = camps4.reduce<Record<string, number>>((acc, c) => {
        acc[c.platform] = (acc[c.platform] ?? 0) + 1;
        return acc;
      }, {});
      expect(platforms).toEqual({ google: 2, meta: 2 });

      const imports4 = await getJson<ImportRow[]>(request, `/api/imports?productId=${fx.productId}`);
      expect(imports4.filter((i) => i.platform === "google")).toHaveLength(2);
      expect(imports4.filter((i) => i.platform === "meta")).toHaveLength(1);

      // Final painel check — google + meta campaigns coexist tagged correctly.
      await assertCampaignsDashboard(page, fx, [
        { platformCampaignId: "e2e-gads-001", platformLabel: "google" },
        { platformCampaignId: "e2e-gads-002", platformLabel: "google" },
        { platformCampaignId: "e2e-meta-001", platformLabel: "meta" },
        { platformCampaignId: "e2e-meta-002", platformLabel: "meta" },
      ]);
    } finally {
      await context.close();
      await request.delete(`/api/clients/${fx.clientId}`).catch(() => {});
    }
  });
});
