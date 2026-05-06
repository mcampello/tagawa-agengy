#!/usr/bin/env node
/**
 * End-to-end integration test for Task #25 functionality.
 * Uses the dev-login endpoint + fetch to exercise the live API.
 *
 * Coverage:
 *  - Cliente → Produto → Objetivo → Veículo → Campanha CRUD
 *  - GET /objectives + /vehicles include usageCount
 *  - PATCH /campaigns/:id supports platformCampaignId + isArchived
 *  - POST /campaigns rejects archived objective/vehicle (400)
 *  - Unique constraint (clientId, platform, platformCampaignId) → 409
 *  - POST /imports/preview returns platformCampaignId per row
 *  - POST /imports/confirm:
 *      - blocks (400) when a non-ignored binding lacks platformCampaignId
 *      - rejects (400) archived objective/vehicle in newCampaign
 *      - rejects (400) PLATFORM_ID_MISMATCH on existingCampaignId binding
 *      - succeeds (200) with valid native-ID bindings
 */

const BASE = `http://localhost:${process.env.PORT ?? 80}/api`;
let cookie = "";
let pass = 0, fail = 0;
const failures = [];

const log = (...a) => console.log(...a);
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
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) {
    const m = setCookie.match(/(sid=[^;]+)/);
    if (m) cookie = m[1];
  }
  let json = null;
  try { json = await res.json(); } catch {}
  if (expectedStatus !== undefined && res.status !== expectedStatus) {
    log(`    [HTTP ${res.status} expected ${expectedStatus}] ${method} ${path}`, json);
  }
  return { status: res.status, body: json };
}

const id = () => Math.random().toString(36).slice(2, 10);

async function main() {
  log("\n══════════════════════════════════════════════════");
  log("  Task #25 Integration Tests");
  log("══════════════════════════════════════════════════\n");

  // ── Setup: dev login
  log("[Auth] dev-login");
  const login = await req("POST", "/auth/dev-login", {}, 200);
  assert(login.status === 200, "dev-login returns 200");
  assert(login.body?.user?.email, "session has user email");

  // ── 1. Create a fresh client
  log("\n[1] Cliente / Produto setup");
  const clientName = `Test Client ${id()}`;
  const c = await req("POST", "/clients", { name: clientName }, 200);
  assert(c.status === 200 && c.body?.id, `create client (${clientName})`);
  const clientId = c.body.id;

  const p = await req("POST", "/products", { clientId, name: `Produto ${id()}` }, 200);
  assert(p.status === 200 && p.body?.id, "create product");
  const productId = p.body.id;

  // ── 2. Fresh accounts have no defaults; create our own + verify usageCount
  log("\n[2] Empty objectives/vehicles by default + usageCount field");
  const objsEmpty = await req("GET", `/objectives?clientId=${clientId}`);
  assert(objsEmpty.status === 200, "GET /objectives 200");
  assert(Array.isArray(objsEmpty.body) && objsEmpty.body.length === 0,
    `fresh client starts with 0 objectives (got ${objsEmpty.body?.length})`);

  const vehsEmpty = await req("GET", `/vehicles?clientId=${clientId}`);
  assert(vehsEmpty.status === 200, "GET /vehicles 200");
  assert(Array.isArray(vehsEmpty.body) && vehsEmpty.body.length === 0,
    `fresh client starts with 0 vehicles (got ${vehsEmpty.body?.length})`);

  const objLeadsCreate = await req("POST", "/objectives", { clientId, name: "Geração de leads" }, 200);
  assert(objLeadsCreate.status === 200 && objLeadsCreate.body?.id, "create objective 'Geração de leads'");
  const objAwareCreate = await req("POST", "/objectives", { clientId, name: "Awareness" }, 200);
  assert(objAwareCreate.status === 200 && objAwareCreate.body?.id, "create objective 'Awareness'");

  const vehMetaCreate = await req("POST", "/vehicles", { clientId, name: "Meta" }, 200);
  assert(vehMetaCreate.status === 200 && vehMetaCreate.body?.id, "create vehicle 'Meta'");
  const vehGoogleCreate = await req("POST", "/vehicles", { clientId, name: "Google Search" }, 200);
  assert(vehGoogleCreate.status === 200 && vehGoogleCreate.body?.id, "create vehicle 'Google Search'");

  const objs = await req("GET", `/objectives?clientId=${clientId}`);
  assert(objs.body.every((o) => typeof o.usageCount === "number"),
    "every objective has usageCount field");
  assert(objs.body.every((o) => o.usageCount === 0),
    "newly created objectives start with usageCount=0");
  const objLeads = objs.body.find((o) => o.id === objLeadsCreate.body.id);
  const objAware = objs.body.find((o) => o.id === objAwareCreate.body.id);
  assert(objLeads && objAware, "created objectives are listed");

  const vehs = await req("GET", `/vehicles?clientId=${clientId}`);
  assert(vehs.body.every((v) => typeof v.usageCount === "number"),
    "every vehicle has usageCount field");
  assert(vehs.body.every((v) => v.usageCount === 0),
    "newly created vehicles start with usageCount=0");
  const vehMeta = vehs.body.find((v) => v.id === vehMetaCreate.body.id);
  const vehGoogle = vehs.body.find((v) => v.id === vehGoogleCreate.body.id);
  assert(vehMeta && vehGoogle, "created vehicles are listed");

  // ── 3. Create a campaign + verify usage counts increment
  log("\n[3] Create campaign + usage counts");
  const platId1 = `pid-${id()}`;
  const camp = await req("POST", "/campaigns", {
    productId,
    name: "Camp Teste 1",
    platform: "meta",
    platformCampaignId: platId1,
    objectiveId: objLeads.id,
    vehicleId: vehMeta.id,
  }, 200);
  assert(camp.status === 200 && camp.body?.id, "create campaign");
  const campId = camp.body.id;
  assert(camp.body.platformCampaignId === platId1, "campaign carries platformCampaignId");
  assert(camp.body.isArchived === false, "new campaign not archived");
  assert(camp.body.clientId === clientId, "campaign has clientId");

  const objsAfter = await req("GET", `/objectives?clientId=${clientId}`);
  const objLeadsAfter = objsAfter.body.find((o) => o.id === objLeads.id);
  assert(objLeadsAfter.usageCount === 1, `objLeads usageCount went 0→1 (got ${objLeadsAfter.usageCount})`);
  const vehsAfter = await req("GET", `/vehicles?clientId=${clientId}`);
  const vehMetaAfter = vehsAfter.body.find((v) => v.id === vehMeta.id);
  assert(vehMetaAfter.usageCount === 1, `vehMeta usageCount went 0→1 (got ${vehMetaAfter.usageCount})`);

  // ── 4. Unique constraint on (clientId, platform, platformCampaignId)
  log("\n[4] Unique (clientId, platform, platformCampaignId) → 409");
  const dup = await req("POST", "/campaigns", {
    productId,
    name: "Camp Teste DUP",
    platform: "meta",
    platformCampaignId: platId1,
    objectiveId: objLeads.id,
    vehicleId: vehMeta.id,
  });
  assert(dup.status === 409, `duplicate platformCampaignId returns 409 (got ${dup.status})`);

  // ── 5. PATCH /campaigns: edit platformCampaignId + isArchived
  log("\n[5] PATCH /campaigns supports platformCampaignId + isArchived");
  const newPlatId = `pid-${id()}`;
  const patch = await req("PATCH", `/campaigns/${campId}`, {
    name: "Camp Renomeada",
    platformCampaignId: newPlatId,
  }, 200);
  assert(patch.status === 200 && patch.body.platformCampaignId === newPlatId,
    "PATCH platformCampaignId persisted");
  assert(patch.body.name === "Camp Renomeada", "PATCH name persisted");

  const archive = await req("PATCH", `/campaigns/${campId}`, { isArchived: true }, 200);
  assert(archive.status === 200 && archive.body.isArchived === true, "archive campaign");
  const restore = await req("PATCH", `/campaigns/${campId}`, { isArchived: false }, 200);
  assert(restore.status === 200 && restore.body.isArchived === false, "reactivate campaign");

  // ── 6. PATCH platformCampaignId blank → 400
  log("\n[6] PATCH platformCampaignId='' → 400");
  const blank = await req("PATCH", `/campaigns/${campId}`, { platformCampaignId: "  " });
  assert(blank.status === 400, `blank platformCampaignId rejected (got ${blank.status})`);

  // ── 7. Archive an objective and verify it can't be used
  log("\n[7] Archived objective rejected on campaign create");
  const archivedObj = await req("POST", "/objectives", { clientId, name: `Arquivado ${id()}` }, 200);
  await req("PATCH", `/objectives/${archivedObj.body.id}`, { isArchived: true }, 200);
  const tryArchObj = await req("POST", "/campaigns", {
    productId,
    name: "Should Fail",
    platform: "google",
    platformCampaignId: `gid-${id()}`,
    objectiveId: archivedObj.body.id,
    vehicleId: vehGoogle.id,
  });
  assert(tryArchObj.status === 400, `archived objective → 400 (got ${tryArchObj.status})`);
  assert(/arquivado/i.test(tryArchObj.body?.message ?? ""), "rejection message mentions 'arquivado'");

  // ── 8. Archive a vehicle and verify rejection
  log("\n[8] Archived vehicle rejected on campaign create");
  const archivedVeh = await req("POST", "/vehicles", { clientId, name: `Arquivado ${id()}` }, 200);
  await req("PATCH", `/vehicles/${archivedVeh.body.id}`, { isArchived: true }, 200);
  const tryArchVeh = await req("POST", "/campaigns", {
    productId,
    name: "Should Fail Veh",
    platform: "google",
    platformCampaignId: `gid-${id()}`,
    objectiveId: objAware.id,
    vehicleId: archivedVeh.body.id,
  });
  assert(tryArchVeh.status === 400, `archived vehicle → 400 (got ${tryArchVeh.status})`);

  // ── 9. PATCH a campaign to use an archived objective should fail
  log("\n[9] PATCH campaign to archived objective rejected");
  const patchArch = await req("PATCH", `/campaigns/${campId}`, { objectiveId: archivedObj.body.id });
  assert(patchArch.status === 400, `PATCH archived objective → 400 (got ${patchArch.status})`);

  // ── 10. POST /imports/preview parses platformCampaignId + nullable
  log("\n[10] POST /imports/preview — ID-native parsing");
  const csvText = [
    "Nome da campanha,Veiculação,ID da campanha,Valor usado (BRL),Impressões,Cliques (todos),CPC (todos) (BRL),CPM (custo por 1.000 impressões) (BRL),CTR (todos),Resultados,Custo por resultados",
    "CSV Camp Com ID,Ativa,csv-id-A,123.45,10000,200,0.62,12.35,2.0,5,24.69",
    "CSV Camp Sem ID,Ativa,,50.00,4000,80,0.63,12.50,2.0,2,25.00",
  ].join("\n");
  const preview = await req("POST", "/imports/preview", {
    clientId, platform: "meta", csvText,
  }, 200);
  assert(preview.status === 200, `preview 200 (got ${preview.status})`);
  assert(preview.body.campaigns?.length === 2, `preview returned 2 campaigns (got ${preview.body.campaigns?.length})`);
  const withId = preview.body.campaigns.find((x) => x.platformCampaignId === "csv-id-A");
  const noId = preview.body.campaigns.find((x) => x.platformCampaignId == null);
  assert(withId, "preview row with ID is present");
  assert(noId, "preview row without ID is also present (nullable per row)");

  // ── 11. Confirm BLOCKS missing platformCampaignId binding
  log("\n[11] /imports/confirm blocks (400) when binding lacks platformCampaignId");
  const blockedConfirm = await req("POST", "/imports/confirm", {
    clientId, platform: "meta",
    isoWeek: 42, year: 2025,
    weekStart: "2025-10-13", weekEnd: "2025-10-19",
    periodStart: "2025-10-13", periodEnd: "2025-10-19",
    bindings: [
      { campaignNameRaw: "CSV Camp Com ID", platformCampaignId: "csv-id-A", ignored: false,
        newCampaign: { productId, objectiveId: objLeads.id, vehicleId: vehMeta.id, name: "From CSV With ID" } },
      { campaignNameRaw: "CSV Camp Sem ID", platformCampaignId: null, ignored: false,
        newCampaign: { productId, objectiveId: objLeads.id, vehicleId: vehMeta.id, name: "From CSV No ID" } },
    ],
    records: preview.body.campaigns.map((c) => c.metrics),
  });
  assert(blockedConfirm.status === 400, `missing-ID confirm → 400 (got ${blockedConfirm.status})`);
  assert(/ID/i.test(blockedConfirm.body?.message ?? ""), "block message mentions ID");

  // ── 12. Confirm rejects archived objective in newCampaign
  log("\n[12] /imports/confirm rejects archived objective in newCampaign");
  const archConfirm = await req("POST", "/imports/confirm", {
    clientId, platform: "meta",
    isoWeek: 43, year: 2025,
    weekStart: "2025-10-20", weekEnd: "2025-10-26",
    periodStart: "2025-10-20", periodEnd: "2025-10-26",
    bindings: [
      { campaignNameRaw: "CSV Camp Com ID", platformCampaignId: "csv-id-Z", ignored: false,
        newCampaign: { productId, objectiveId: archivedObj.body.id, vehicleId: vehMeta.id, name: "Should not insert" } },
    ],
    records: [{ ...preview.body.campaigns[0].metrics, platformCampaignId: "csv-id-Z" }],
  });
  assert(archConfirm.status === 400, `archived objective in confirm → 400 (got ${archConfirm.status})`);
  assert(/arquivado/i.test(archConfirm.body?.message ?? ""),
    `confirm message mentions arquivado (got: ${archConfirm.body?.message})`);

  // ── 13. Confirm succeeds with valid binding
  log("\n[13] /imports/confirm 200 with valid native ID binding");
  const okConfirm = await req("POST", "/imports/confirm", {
    clientId, platform: "meta",
    isoWeek: 44, year: 2025,
    weekStart: "2025-10-27", weekEnd: "2025-11-02",
    periodStart: "2025-10-27", periodEnd: "2025-11-02",
    bindings: [
      { campaignNameRaw: "CSV Camp Com ID", platformCampaignId: "csv-id-A", ignored: false,
        newCampaign: { productId, objectiveId: objLeads.id, vehicleId: vehMeta.id, name: "Imported Camp" } },
      { campaignNameRaw: "CSV Camp Sem ID", platformCampaignId: null, ignored: true },
    ],
    records: [preview.body.campaigns[0].metrics],
  });
  assert(okConfirm.status === 200, `valid confirm 200 (got ${okConfirm.status})`);
  assert(okConfirm.body?.results?.length >= 1, `at least one result row written`);

  // ── 14. After import, the new campaign appears via GET /campaigns
  log("\n[14] Imported campaign visible + auto-bound on second confirm");
  const campsList = await req("GET", `/campaigns?productId=${productId}`);
  const importedCamp = campsList.body.find((c) => c.platformCampaignId === "csv-id-A");
  assert(importedCamp, "imported campaign 'csv-id-A' is in /campaigns response");
  assert(importedCamp?.objectiveName === "Geração de leads", "campaign joined with objective name");
  assert(importedCamp?.vehicleName === "Meta", "campaign joined with vehicle name");

  // ── 15. PLATFORM_ID_MISMATCH: existingCampaignId with mismatched platformCampaignId → 400
  log("\n[15] /imports/confirm rejects PLATFORM_ID_MISMATCH (existingCampaignId vs platformCampaignId)");
  const mismatchConfirm = await req("POST", "/imports/confirm", {
    clientId, platform: "meta",
    isoWeek: 45, year: 2025,
    weekStart: "2025-11-03", weekEnd: "2025-11-09",
    periodStart: "2025-11-03", periodEnd: "2025-11-09",
    bindings: [
      // Link existing campaign by id but pass a wrong platformCampaignId
      { campaignNameRaw: "CSV Camp Com ID", platformCampaignId: "TOTALLY-WRONG-ID",
        ignored: false, existingCampaignId: importedCamp.id },
    ],
    records: [{ ...preview.body.campaigns[0].metrics, platformCampaignId: "TOTALLY-WRONG-ID" }],
  });
  assert(mismatchConfirm.status === 400, `PLATFORM_ID_MISMATCH → 400 (got ${mismatchConfirm.status})`);
  assert(/ID nativo|mismatch/i.test(mismatchConfirm.body?.message ?? ""),
    `mismatch message mentions ID (got: ${mismatchConfirm.body?.message})`);

  // ── Summary
  log("\n══════════════════════════════════════════════════");
  log(`  Results: ${pass} passed, ${fail} failed`);
  log("══════════════════════════════════════════════════\n");
  if (fail > 0) {
    log("Failures:");
    for (const f of failures) log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("\n[FATAL]", err);
  process.exit(2);
});
