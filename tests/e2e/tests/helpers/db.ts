import pg from "pg";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set to run e2e tests.");
}

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  return pool.query<T>(sql, params);
}

export interface SeedIds {
  clientId: string;
  productId: string;
  objectiveId: string;
  vehicleId: string;
  campaignId: string;
  weekNId: string;
  weekNPlus1Id: string;
  weekNPlus2Id: string;
  importNId: string;
  importNPlus2Id: string;
}

export interface SeedSpec {
  userId: string;
  suffix: string;
  /** Far-future ISO weeks so they always sort latest in the dashboard. */
  year?: number;
  weekN?: number;
  spendN?: number;
  spendNPlus2?: number;
}

/**
 * Seeds an isolated client/product/campaign with three weeks:
 *   N      → status 'importada' with one record (spend = spendN)
 *   N+1    → status 'pendente'  (no records, no import)
 *   N+2    → status 'importada' with one record (spend = spendNPlus2)
 *
 * Returns all generated ids so the test can clean up at the end.
 */
export async function seedWowFixture(spec: SeedSpec): Promise<SeedIds> {
  const {
    userId,
    suffix,
    year = 2099,
    weekN = 50,
    spendN = 1000,
    spendNPlus2 = 3000,
  } = spec;

  const dateForWeek = (offsetWeeks: number) => {
    // Far-future placeholder dates — only used for display; ordering uses
    // (year, isoWeek). 2099-12-14 is week 50 of 2099.
    const start = new Date(Date.UTC(2099, 11, 14 + offsetWeeks * 7));
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    return {
      start: start.toISOString().slice(0, 10),
      end: end.toISOString().slice(0, 10),
    };
  };

  const wN = dateForWeek(0);
  const wNp1 = dateForWeek(1);
  const wNp2 = dateForWeek(2);

  const result = await query<{
    client_id: string;
    product_id: string;
    objective_id: string;
    vehicle_id: string;
    campaign_id: string;
    week_n_id: string;
    week_np1_id: string;
    week_np2_id: string;
    import_n_id: string;
    import_np2_id: string;
  }>(
    `
    WITH c AS (
      INSERT INTO clients (user_id, name)
      VALUES ($1, $2)
      RETURNING id
    ),
    p AS (
      INSERT INTO products (client_id, name)
      SELECT id, $3 FROM c
      RETURNING id, client_id
    ),
    o AS (
      INSERT INTO objectives (user_id, name)
      VALUES ($1, $4)
      RETURNING id
    ),
    v AS (
      INSERT INTO vehicles (user_id, name)
      VALUES ($1, $5)
      RETURNING id
    ),
    camp AS (
      INSERT INTO campaigns (
        client_id, product_id, objective_id, vehicle_id, name,
        platform, platform_campaign_id
      )
      SELECT c.id, p.id, o.id, v.id, $6, 'google', $7
      FROM c, p, o, v
      RETURNING id
    ),
    wN AS (
      INSERT INTO weeks (product_id, iso_week, year, week_start, week_end, status)
      SELECT id, $8, $9, $10::date, $11::date, 'importada' FROM p
      RETURNING id, product_id
    ),
    wNp1 AS (
      INSERT INTO weeks (product_id, iso_week, year, week_start, week_end, status)
      SELECT id, $12, $9, $13::date, $14::date, 'pendente' FROM p
      RETURNING id
    ),
    wNp2 AS (
      INSERT INTO weeks (product_id, iso_week, year, week_start, week_end, status)
      SELECT id, $15, $9, $16::date, $17::date, 'importada' FROM p
      RETURNING id, product_id
    ),
    impN AS (
      INSERT INTO imports (
        product_id, week_id, platform, period_start, period_end,
        imported_by, row_count
      )
      SELECT wN.product_id, wN.id, 'google', $10::date, $11::date, $1, 1
      FROM wN
      RETURNING id, week_id, product_id
    ),
    impNp2 AS (
      INSERT INTO imports (
        product_id, week_id, platform, period_start, period_end,
        imported_by, row_count
      )
      SELECT wNp2.product_id, wNp2.id, 'google', $16::date, $17::date, $1, 1
      FROM wNp2
      RETURNING id, week_id, product_id
    ),
    recN AS (
      INSERT INTO records (
        import_id, campaign_id, product_id, week_id, platform,
        platform_campaign_id, campaign_name_raw,
        spend, impressions, clicks, conversions
      )
      SELECT impN.id, camp.id, impN.product_id, impN.week_id, 'google',
             $7, $6,
             $18, $19, $20, $21
      FROM impN, camp
      RETURNING id
    ),
    recNp2 AS (
      INSERT INTO records (
        import_id, campaign_id, product_id, week_id, platform,
        platform_campaign_id, campaign_name_raw,
        spend, impressions, clicks, conversions
      )
      SELECT impNp2.id, camp.id, impNp2.product_id, impNp2.week_id, 'google',
             $7, $6,
             $22, $23, $24, $25
      FROM impNp2, camp
      RETURNING id
    )
    SELECT
      (SELECT id FROM c)        AS client_id,
      (SELECT id FROM p)        AS product_id,
      (SELECT id FROM o)        AS objective_id,
      (SELECT id FROM v)        AS vehicle_id,
      (SELECT id FROM camp)     AS campaign_id,
      (SELECT id FROM wN)       AS week_n_id,
      (SELECT id FROM wNp1)     AS week_np1_id,
      (SELECT id FROM wNp2)     AS week_np2_id,
      (SELECT id FROM impN)     AS import_n_id,
      (SELECT id FROM impNp2)   AS import_np2_id
    `,
    [
      userId,                                    // $1
      `WoW E2E Client ${suffix}`,                // $2
      `WoW E2E Produto ${suffix}`,               // $3
      `WoW E2E Obj ${suffix}`,                   // $4
      `WoW E2E Veh ${suffix}`,                   // $5
      `WoW E2E Camp ${suffix}`,                  // $6
      `wow-e2e-${suffix}`,                       // $7
      weekN,                                     // $8
      year,                                      // $9
      wN.start,                                  // $10
      wN.end,                                    // $11
      weekN + 1,                                 // $12
      wNp1.start,                                // $13
      wNp1.end,                                  // $14
      weekN + 2,                                 // $15
      wNp2.start,                                // $16
      wNp2.end,                                  // $17
      spendN,                                    // $18
      spendN,                                    // $19 impressions = spend so percentages match
      Math.round(spendN / 10),                   // $20 clicks
      Math.round(spendN / 100),                  // $21 conversions
      spendNPlus2,                               // $22
      spendNPlus2,                               // $23
      Math.round(spendNPlus2 / 10),              // $24
      Math.round(spendNPlus2 / 100),             // $25
    ],
  );

  const r = result.rows[0]!;
  return {
    clientId: r.client_id,
    productId: r.product_id,
    objectiveId: r.objective_id,
    vehicleId: r.vehicle_id,
    campaignId: r.campaign_id,
    weekNId: r.week_n_id,
    weekNPlus1Id: r.week_np1_id,
    weekNPlus2Id: r.week_np2_id,
    importNId: r.import_n_id,
    importNPlus2Id: r.import_np2_id,
  };
}

export async function publishWeek(
  weekId: string,
  productId: string,
  campaignId: string,
  userId: string,
  suffix: string,
  spend: number,
  periodStart: string,
  periodEnd: string,
): Promise<string> {
  await query(`UPDATE weeks SET status = 'importada' WHERE id = $1`, [weekId]);
  const impRes = await query<{ id: string }>(
    `
    INSERT INTO imports (product_id, week_id, platform, period_start, period_end, imported_by, row_count)
    VALUES ($1, $2, 'google', $3::date, $4::date, $5, 1)
    RETURNING id
    `,
    [productId, weekId, periodStart, periodEnd, userId],
  );
  const importId = impRes.rows[0]!.id;
  await query(
    `
    INSERT INTO records (
      import_id, campaign_id, product_id, week_id, platform,
      platform_campaign_id, campaign_name_raw,
      spend, impressions, clicks, conversions
    )
    VALUES ($1, $2, $3, $4, 'google', $5, $6, $7, $8, $9, $10)
    `,
    [
      importId,
      campaignId,
      productId,
      weekId,
      `wow-e2e-${suffix}`,
      `WoW E2E Camp ${suffix}`,
      spend,
      spend,
      Math.round(spend / 10),
      Math.round(spend / 100),
    ],
  );
  return importId;
}

export async function unpublishWeeks(weekIds: string[], importIds: string[]): Promise<void> {
  if (importIds.length > 0) {
    await query(`DELETE FROM imports WHERE id = ANY($1::text[])`, [importIds]);
  }
  if (weekIds.length > 0) {
    await query(`UPDATE weeks SET status = 'pendente' WHERE id = ANY($1::text[])`, [weekIds]);
    // Records cascade with imports/weeks but ensure no orphaned rows remain.
    await query(`DELETE FROM records WHERE week_id = ANY($1::text[])`, [weekIds]);
  }
}

export async function cleanup(ids: SeedIds): Promise<void> {
  // Cascade: deleting the client removes products → weeks/campaigns →
  // imports → records.
  await query(`DELETE FROM clients WHERE id = $1`, [ids.clientId]);
  await query(`DELETE FROM objectives WHERE id = $1`, [ids.objectiveId]);
  await query(`DELETE FROM vehicles WHERE id = $1`, [ids.vehicleId]);
}
