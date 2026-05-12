#!/usr/bin/env node
/**
 * AGE-39: End-to-end test for the weekly import flow.
 *
 * Drives the live API server (must be running on $PORT, default 80) and
 * exercises all four scenarios required by the task:
 *
 *   1. Clean Google week-N import → campaigns appear with the bound
 *      product/objective/vehicle, week is "importada".
 *   2. Re-uploading the SAME week (overwrite=false) → 409 conflict;
 *      then overwrite=true → no duplicate campaigns/imports.
 *   3. Google week-N+1 import → coexists with week N (different week,
 *      same product+platform), no new campaigns are created.
 *   4. Meta week-N import → coexists with Google week-N (different
 *      platform), four campaigns total.
 *
 * Fixtures: tests/fixtures/google-week-n.csv,
 *           tests/fixtures/google-week-n-plus-1.csv,
 *           tests/fixtures/meta-week-n.csv
 *
 * Cleanup deletes the fixture client (cascades to products/campaigns/
 * weeks/imports/records) regardless of pass/fail so re-runs are clean.
 *
 * Exit code: 0 on success, 1 on any failed assertion.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");
const BASE = `http://localhost:${process.env.PORT ?? 80}/api`;

let cookie = "";
let pass = 0;
let fail = 0;
const failures = [];

function log(...a) { console.log(...a); }

function assert(cond, msg) {
  if (cond) { pass++; log(`  ✓ ${msg}`); }
  else { fail++; failures.push(msg); log(`  ✗ ${msg}`); }
}

async function req(method, path, body, expectedStatus) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) {
    const m = setCookie.match(/(sid=[^;]+)/);
    if (m) cookie = m[1];
  }
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON */ }
  if (expectedStatus !== undefined && res.status !== expectedStatus) {
    log(`    [HTTP ${res.status} expected ${expectedStatus}] ${method} ${path}`,
        JSON.stringify(json));
  }
  return { status: res.status, body: json };
}

const fixture = (name) => readFileSync(join(repoRoot, "tests/fixtures", name), "utf8");

function buildBindings(preview, productId, objectiveId, vehicleId) {
  return preview.campaigns.map((c) => ({
    platformCampaignId: c.platformCampaignId,
    campaignNameRaw: c.campaignNameRaw,
    existingCampaignId: c.existingCampaign?.id ?? null,
    newCampaign: c.existingCampaign
      ? null
      : { productId, objectiveId, vehicleId, name: c.campaignNameRaw },
    ignored: false,
  }));
}

function buildConfirmPayload(preview, clientId, bindings, overwrite) {
  return {
    clientId,
    platform: preview.platform,
    isoWeek: preview.isoWeek,
    year: preview.year,
    weekStart: preview.weekStart,
    weekEnd: preview.weekEnd,
    periodStart: preview.periodStart,
    periodEnd: preview.periodEnd,
    overwrite,
    bindings,
    records: preview.campaigns.map((c) => c.metrics),
  };
}

let clientId = null;

async function cleanup() {
  if (!clientId) return;
  try {
    await req("DELETE", `/clients/${clientId}`);
    log(`\n[cleanup] Deleted fixture client ${clientId}`);
  } catch (err) {
    log(`\n[cleanup] Failed to delete client ${clientId}:`, err);
  }
}

async function main() {
  log("\n══════════════════════════════════════════════════");
  log("  AGE-39 — Weekly import E2E");
  log(`  Target: ${BASE}`);
  log("══════════════════════════════════════════════════\n");

  // ── Setup ──
  log("[Setup] dev-login + fixture client/product/objective/vehicle");
  const login = await req("POST", "/auth/dev-login", {}, 200);
  assert(login.status === 200 && login.body?.user?.email, "dev-login returns 200 with user");

  const suffix = Math.random().toString(36).slice(2, 8);
  const c = await req("POST", "/clients", { name: `E2E Import ${suffix}` }, 200);
  assert(c.status === 200 && c.body?.id, "create fixture client");
  clientId = c.body.id;

  const p = await req("POST", "/products", { clientId, name: `E2E Produto ${suffix}` }, 200);
  assert(p.status === 200 && p.body?.id, "create fixture product");
  const productId = p.body.id;

  const o = await req("POST", "/objectives", { name: `E2E Objetivo ${suffix}` }, 200);
  assert(o.status === 200 && o.body?.id, "create fixture objective");
  const objectiveId = o.body.id;

  const v = await req("POST", "/vehicles", { name: `E2E Veículo ${suffix}` }, 200);
  assert(v.status === 200 && v.body?.id, "create fixture vehicle");
  const vehicleId = v.body.id;

  // ── Scenario 1: clean Google week-N import ──
  log("\n[Scenario 1] Clean Google week-N import");
  const preview1 = await req("POST", "/imports/preview", {
    clientId, platform: "google", csvText: fixture("google-week-n.csv"),
  }, 200);
  assert(preview1.status === 200, "preview google week-N returns 200");
  assert(preview1.body.platform === "google", "platform detected as google");
  assert(preview1.body.isoWeek === 13 && preview1.body.year === 2026,
    `ISO week is 13/2026 (got ${preview1.body.isoWeek}/${preview1.body.year})`);
  assert(preview1.body.campaigns.length === 2,
    `preview lists 2 campaigns (got ${preview1.body.campaigns.length})`);
  assert(preview1.body.campaigns.every((c) => c.existingCampaign == null),
    "all rows are new (no existingCampaign on first import)");

  const bindings1 = buildBindings(preview1.body, productId, objectiveId, vehicleId);
  const confirm1 = await req("POST", "/imports/confirm",
    buildConfirmPayload(preview1.body, clientId, bindings1, false), 200);
  assert(confirm1.status === 200, "confirm google week-N returns 200");
  assert(Array.isArray(confirm1.body?.results) && confirm1.body.results.length === 1,
    `one import result returned (got ${confirm1.body?.results?.length})`);
  assert(confirm1.body.results[0].rowCount === 2, "imported 2 rows");
  assert(confirm1.body.results[0].overwritten === false, "first import is not an overwrite");

  const camps1 = await req("GET", `/campaigns?productId=${productId}`, undefined, 200);
  assert(camps1.body.length === 2, `2 campaigns exist (got ${camps1.body.length})`);
  const ids1 = new Set(camps1.body.map((c) => c.platformCampaignId));
  assert(ids1.has("e2e-gads-001") && ids1.has("e2e-gads-002"),
    "campaigns carry the CSV's native platformCampaignIds");
  assert(camps1.body.every((c) => c.platform === "google"), "all campaigns tagged platform=google");
  assert(camps1.body.every((c) => c.objectiveId === objectiveId), "all campaigns linked to fixture objective");
  assert(camps1.body.every((c) => c.vehicleId === vehicleId), "all campaigns linked to fixture vehicle");
  assert(camps1.body.every((c) => c.productId === productId), "all campaigns linked to fixture product");

  const weeks1 = await req("GET", `/weeks?productId=${productId}`, undefined, 200);
  const w13 = weeks1.body.find((w) => w.year === 2026 && w.isoWeek === 13);
  assert(!!w13 && w13.status === "importada",
    `week 13/2026 exists with status=importada (got ${w13?.status})`);

  // ── Scenario 2: re-upload SAME week → conflict → overwrite (no dupes) ──
  log("\n[Scenario 2] Re-upload same week → overwrite conflict → no duplicates");
  const preview2 = await req("POST", "/imports/preview", {
    clientId, platform: "google", csvText: fixture("google-week-n.csv"),
  }, 200);
  assert(preview2.body.campaigns.every((c) => c.existingCampaign != null),
    "all rows are now auto-linked (existingCampaign present)");

  const bindings2 = buildBindings(preview2.body, productId, objectiveId, vehicleId);
  const confirmConflict = await req("POST", "/imports/confirm",
    buildConfirmPayload(preview2.body, clientId, bindings2, false), 409);
  assert(confirmConflict.status === 409, "re-import without overwrite returns 409");
  assert(confirmConflict.body?.conflict === true, "response flags conflict=true");
  assert(Array.isArray(confirmConflict.body?.conflicts)
    && confirmConflict.body.conflicts.some((c) => c.productId === productId),
    "conflict mentions our fixture product");

  const confirmOverwrite = await req("POST", "/imports/confirm",
    buildConfirmPayload(preview2.body, clientId, bindings2, true), 200);
  assert(confirmOverwrite.status === 200, "re-import with overwrite=true returns 200");
  assert(confirmOverwrite.body?.results?.[0]?.overwritten === true,
    "result reports overwritten=true");

  const camps2 = await req("GET", `/campaigns?productId=${productId}`);
  assert(camps2.body.length === 2,
    `still exactly 2 campaigns after overwrite (got ${camps2.body.length})`);

  const imports2 = await req("GET", `/imports?productId=${productId}`);
  const googleW13Imports = imports2.body.filter((i) => i.platform === "google" && i.weekId === w13.id);
  assert(googleW13Imports.length === 1,
    `exactly 1 google-week13 import row after overwrite (got ${googleW13Imports.length})`);

  // ── Scenario 3: different week coexists ──
  log("\n[Scenario 3] Google week N+1 coexists with week N");
  const preview3 = await req("POST", "/imports/preview", {
    clientId, platform: "google", csvText: fixture("google-week-n-plus-1.csv"),
  }, 200);
  assert(preview3.body.isoWeek === 14 && preview3.body.year === 2026,
    `ISO week is 14/2026 (got ${preview3.body.isoWeek}/${preview3.body.year})`);
  assert(preview3.body.campaigns.every((c) => c.existingCampaign != null),
    "campaigns auto-link across weeks via platformCampaignId");

  const bindings3 = buildBindings(preview3.body, productId, objectiveId, vehicleId);
  const confirm3 = await req("POST", "/imports/confirm",
    buildConfirmPayload(preview3.body, clientId, bindings3, false), 200);
  assert(confirm3.status === 200, "confirm google week-N+1 returns 200 (no conflict with week N)");

  const weeks3 = await req("GET", `/weeks?productId=${productId}`);
  const importedWeeks = weeks3.body.filter((w) => w.status === "importada").map((w) => w.isoWeek).sort();
  assert(importedWeeks.includes(13) && importedWeeks.includes(14),
    `weeks 13 AND 14 are both 'importada' (got ${importedWeeks.join(",")})`);

  const camps3 = await req("GET", `/campaigns?productId=${productId}`);
  assert(camps3.body.length === 2,
    `still exactly 2 google campaigns after second week (got ${camps3.body.length}) — different weeks must reuse campaigns`);

  // ── Scenario 4: different platform coexists ──
  log("\n[Scenario 4] Meta week-N import coexists with Google week-N");
  const preview4 = await req("POST", "/imports/preview", {
    clientId, platform: "meta", csvText: fixture("meta-week-n.csv"),
  }, 200);
  assert(preview4.body.platform === "meta", "platform detected as meta");
  assert(preview4.body.isoWeek === 13 && preview4.body.year === 2026,
    `ISO week is 13/2026 (got ${preview4.body.isoWeek}/${preview4.body.year})`);
  assert(preview4.body.campaigns.every((c) => c.existingCampaign == null),
    "Meta rows are net-new (Google history must not cross platforms)");

  const bindings4 = buildBindings(preview4.body, productId, objectiveId, vehicleId);
  const confirm4 = await req("POST", "/imports/confirm",
    buildConfirmPayload(preview4.body, clientId, bindings4, false), 200);
  assert(confirm4.status === 200,
    "confirm meta week-N returns 200 (no conflict with google same-week)");

  const camps4 = await req("GET", `/campaigns?productId=${productId}`);
  assert(camps4.body.length === 4,
    `4 campaigns total — 2 google + 2 meta (got ${camps4.body.length})`);
  const platforms = camps4.body.reduce((acc, c) => {
    acc[c.platform] = (acc[c.platform] ?? 0) + 1;
    return acc;
  }, {});
  assert(platforms.google === 2 && platforms.meta === 2,
    `2 google + 2 meta campaigns (got ${JSON.stringify(platforms)})`);

  const imports4 = await req("GET", `/imports?productId=${productId}`);
  const googleImports = imports4.body.filter((i) => i.platform === "google");
  const metaImports = imports4.body.filter((i) => i.platform === "meta");
  assert(googleImports.length === 2,
    `2 google import rows (week 13 + week 14) — got ${googleImports.length}`);
  assert(metaImports.length === 1, `1 meta import row (week 13) — got ${metaImports.length}`);
}

let exitCode = 0;
try {
  await main();
} catch (err) {
  log("\n[FATAL]", err);
  exitCode = 1;
} finally {
  await cleanup();
}

log("\n══════════════════════════════════════════════════");
log(`  Result: ${pass} passed · ${fail} failed`);
if (failures.length > 0) {
  log("  Failures:");
  for (const f of failures) log(`    · ${f}`);
}
log("══════════════════════════════════════════════════\n");

if (fail > 0) exitCode = 1;
process.exit(exitCode);
