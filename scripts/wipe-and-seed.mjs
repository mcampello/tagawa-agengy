#!/usr/bin/env node
// Idempotent: TRUNCATE campaigns/products/imports/weeks/records/alerts (preserves
// clients/users) and seed default Objetivos + Veículos per client. Safe to re-run.
// Resolve `pg` from the @workspace/db package which already declares it as a dep,
// so this script can run from the repo root without its own pg dependency.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const dbPkg = path.join(here, "..", "lib", "db", "package.json");
const require = createRequire(dbPkg);
const pg = require("pg");

const { Client } = pg;

const DEFAULT_OBJECTIVES = ["Geração de leads", "Awareness"];
const DEFAULT_VEHICLES = ["Google Search", "Meta", "YouTube"];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL not set; skipping wipe+seed.");
    return;
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    // Skip wipe entirely if the schema hasn't been pushed yet.
    const { rows: t } = await client.query(
      "SELECT to_regclass('public.campaigns') AS c, to_regclass('public.objectives') AS o, to_regclass('public.vehicles') AS v",
    );
    if (!t[0].c || !t[0].o || !t[0].v) {
      console.log("[wipe-and-seed] schema not ready yet — skipping.");
      return;
    }

    // Has the migration already run? We mark completion via a tiny hint in
    // pg_stat_statements-free way: presence of any objectives row means the
    // wipe already occurred for this database. Subsequent runs only seed
    // missing defaults so the script remains idempotent.
    const { rows: countRows } = await client.query("SELECT COUNT(*)::int AS n FROM objectives");
    const alreadyMigrated = countRows[0].n > 0;

    if (!alreadyMigrated) {
      console.log("[wipe-and-seed] wiping campaigns/products/imports/weeks/records/alerts…");
      await client.query(
        "TRUNCATE TABLE alerts, records, imports, weeks, campaigns, products RESTART IDENTITY CASCADE",
      );
    } else {
      console.log("[wipe-and-seed] already migrated; only ensuring defaults.");
    }

    const { rows: clients } = await client.query("SELECT id FROM clients");
    for (const c of clients) {
      for (const name of DEFAULT_OBJECTIVES) {
        await client.query(
          "INSERT INTO objectives (client_id, name) VALUES ($1, $2) ON CONFLICT (client_id, name) DO NOTHING",
          [c.id, name],
        );
      }
      for (const name of DEFAULT_VEHICLES) {
        await client.query(
          "INSERT INTO vehicles (client_id, name) VALUES ($1, $2) ON CONFLICT (client_id, name) DO NOTHING",
          [c.id, name],
        );
      }
    }
    console.log(`[wipe-and-seed] ensured defaults for ${clients.length} client(s).`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("[wipe-and-seed] failed:", err);
  process.exit(1);
});
