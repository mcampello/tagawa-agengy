#!/usr/bin/env node
// Idempotent migration: convert per-client objectives/vehicles to per-user
// (account-global). Safe to re-run. Designed to run BEFORE `drizzle-kit push`
// so the schema diff is empty by the time push runs.
//
// On a fresh database (no tables yet) this script no-ops and lets push create
// them with the new shape. On a database already on the new schema this
// script also no-ops. On a legacy database with `client_id` columns it
// performs the data transformation: adds user_id, backfills from
// clients.user_id, deduplicates by (user_id, lower(trim(name))), repoints
// campaigns.objective_id / vehicle_id to the surviving row, drops the old
// columns/indexes, and creates the new constraints.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const dbPkg = path.join(here, "..", "lib", "db", "package.json");
const require = createRequire(dbPkg);
const pg = require("pg");
const { Client } = pg;

async function columnExists(client, table, column) {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.columns
       WHERE table_schema='public' AND table_name=$1 AND column_name=$2`,
    [table, column],
  );
  return rows.length > 0;
}

async function tableExists(client, table) {
  const { rows } = await client.query(
    `SELECT to_regclass($1) AS r`,
    [`public.${table}`],
  );
  return !!rows[0].r;
}

async function migrateOne(client, table, fkColumnInCampaigns) {
  const hasClientId = await columnExists(client, table, "client_id");
  const hasUserId = await columnExists(client, table, "user_id");

  if (!hasClientId && hasUserId) {
    console.log(`[migrate] ${table}: already on new schema, skipping.`);
    return;
  }
  if (!hasClientId && !hasUserId) {
    console.log(`[migrate] ${table}: neither client_id nor user_id present; will let drizzle push create the table.`);
    return;
  }

  console.log(`[migrate] ${table}: migrating client_id -> user_id…`);

  if (!hasUserId) {
    await client.query(`ALTER TABLE ${table} ADD COLUMN user_id text`);
  }

  // Backfill user_id from clients.user_id where still null.
  await client.query(`
    UPDATE ${table} AS t
       SET user_id = c.user_id
      FROM clients AS c
     WHERE c.id = t.client_id
       AND t.user_id IS NULL
  `);

  // Any rows whose client_id no longer points at a real client get pruned —
  // they were already orphaned.
  await client.query(`DELETE FROM ${table} WHERE user_id IS NULL`);

  // Deduplicate by (user_id, lower(trim(name))). Pick the smallest id (lex)
  // as the canonical row; repoint campaign FK references; delete the rest.
  const { rows: dupGroups } = await client.query(`
    SELECT user_id, lower(btrim(name)) AS norm, array_agg(id ORDER BY id) AS ids
      FROM ${table}
     GROUP BY user_id, lower(btrim(name))
    HAVING COUNT(*) > 1
  `);
  for (const g of dupGroups) {
    const [keep, ...drop] = g.ids;
    if (drop.length === 0) continue;
    // Repoint campaigns FK if column exists.
    const campHasFk = await columnExists(client, "campaigns", fkColumnInCampaigns);
    if (campHasFk) {
      await client.query(
        `UPDATE campaigns SET ${fkColumnInCampaigns} = $1 WHERE ${fkColumnInCampaigns} = ANY($2::text[])`,
        [keep, drop],
      );
    }
    await client.query(
      `DELETE FROM ${table} WHERE id = ANY($1::text[])`,
      [drop],
    );
    console.log(`[migrate] ${table}: collapsed ${drop.length} duplicate(s) into ${keep}.`);
  }

  // Drop legacy indexes/constraints that reference client_id.
  await client.query(`DROP INDEX IF EXISTS uq_${table}_client_name`);
  await client.query(`DROP INDEX IF EXISTS idx_${table}_client`);

  // Drop the legacy column (with CASCADE to clean any leftover FK).
  await client.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS client_id CASCADE`);

  // Make user_id NOT NULL and add FK + indexes matching the drizzle schema
  // so the subsequent `drizzle-kit push` is a no-op.
  await client.query(`ALTER TABLE ${table} ALTER COLUMN user_id SET NOT NULL`);

  const { rows: fkRows } = await client.query(`
    SELECT 1 FROM information_schema.table_constraints
     WHERE table_schema='public' AND table_name=$1
       AND constraint_type='FOREIGN KEY'
       AND constraint_name=$2
  `, [table, `${table}_user_id_users_id_fk`]);
  if (fkRows.length === 0) {
    await client.query(`
      ALTER TABLE ${table}
        ADD CONSTRAINT ${table}_user_id_users_id_fk
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    `);
  }

  await client.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_${table}_user_name ON ${table}(user_id, name)`,
  );
  await client.query(
    `CREATE INDEX IF NOT EXISTS idx_${table}_user ON ${table}(user_id)`,
  );

  console.log(`[migrate] ${table}: done.`);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL not set; skipping migration.");
    return;
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const usersOk = await tableExists(client, "users");
    const clientsOk = await tableExists(client, "clients");
    if (!usersOk || !clientsOk) {
      console.log("[migrate] base tables not present yet — nothing to migrate.");
      return;
    }
    if (await tableExists(client, "objectives")) {
      await migrateOne(client, "objectives", "objective_id");
    }
    if (await tableExists(client, "vehicles")) {
      await migrateOne(client, "vehicles", "vehicle_id");
    }
    // Per the new product decision, no defaults are seeded — accounts start
    // with empty objective/vehicle lists.
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("[migrate] failed:", err);
  process.exit(1);
});
