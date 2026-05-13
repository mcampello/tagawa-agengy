import { sql } from "drizzle-orm";
import {
  pgTable,
  varchar,
  text,
  integer,
  decimal,
  date,
  timestamp,
  uniqueIndex,
  index,
  jsonb,
  boolean,
} from "drizzle-orm/pg-core";
import { usersTable } from "./auth";

export const clientsTable = pgTable(
  "clients",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    metaAdAccountId: text("meta_ad_account_id"),
    metaAutoSyncEnabled: boolean("meta_auto_sync_enabled").notNull().default(true),
    syncOverrideDayOfWeek: integer("sync_override_day_of_week"),
    syncOverrideHour: integer("sync_override_hour"),
    syncOverrideMinute: integer("sync_override_minute"),
    syncOverrideWindow: varchar("sync_override_window", { length: 32 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_clients_user").on(t.userId)],
);

export const syncSettingsTable = pgTable(
  "sync_settings",
  {
    userId: varchar("user_id").primaryKey().references(() => usersTable.id, { onDelete: "cascade" }),
    autoSyncDayOfWeek: integer("auto_sync_day_of_week").notNull().default(1),
    autoSyncHour: integer("auto_sync_hour").notNull().default(8),
    autoSyncMinute: integer("auto_sync_minute").notNull().default(0),
    autoSyncWindow: varchar("auto_sync_window", { length: 32 }).notNull().default("previous_week"),
    timezone: varchar("timezone", { length: 64 }).notNull().default("America/Sao_Paulo"),
    metaAllowCsvFallback: boolean("meta_allow_csv_fallback").notNull().default(false),
    metaSystemUserToken: text("meta_system_user_token"),
    tokenStatus: varchar("token_status", { length: 24 }),
    tokenStatusCheckedAt: timestamp("token_status_checked_at", { withTimezone: true }),
    tokenStatusMessage: text("token_status_message"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const productsTable = pgTable(
  "products",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    clientId: varchar("client_id").notNull().references(() => clientsTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_products_client").on(t.clientId)],
);

export const objectivesTable = pgTable(
  "objectives",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isArchived: boolean("is_archived").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    color: varchar("color", { length: 16 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_objectives_user_name").on(t.userId, t.name),
    index("idx_objectives_user").on(t.userId),
  ],
);

export const vehiclesTable = pgTable(
  "vehicles",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isArchived: boolean("is_archived").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    color: varchar("color", { length: 16 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_vehicles_user_name").on(t.userId, t.name),
    index("idx_vehicles_user").on(t.userId),
  ],
);

export const campaignsTable = pgTable(
  "campaigns",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    clientId: varchar("client_id").notNull().references(() => clientsTable.id, { onDelete: "cascade" }),
    productId: varchar("product_id").notNull().references(() => productsTable.id, { onDelete: "cascade" }),
    objectiveId: varchar("objective_id").notNull().references(() => objectivesTable.id, { onDelete: "restrict" }),
    vehicleId: varchar("vehicle_id").notNull().references(() => vehiclesTable.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    platform: varchar("platform", { length: 16 }).notNull(),
    platformCampaignId: text("platform_campaign_id").notNull(),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_campaigns_client").on(t.clientId),
    index("idx_campaigns_product").on(t.productId),
    index("idx_campaigns_objective").on(t.objectiveId),
    index("idx_campaigns_vehicle").on(t.vehicleId),
    uniqueIndex("uq_campaigns_client_platform_extid").on(t.clientId, t.platform, t.platformCampaignId),
  ],
);

export const weeksTable = pgTable(
  "weeks",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    productId: varchar("product_id").notNull().references(() => productsTable.id, { onDelete: "cascade" }),
    isoWeek: integer("iso_week").notNull(),
    year: integer("year").notNull(),
    weekStart: date("week_start").notNull(),
    weekEnd: date("week_end").notNull(),
    status: varchar("status", { length: 24 }).notNull().default("pendente"),
    noDataReason: text("no_data_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_weeks_product_iso").on(t.productId, t.year, t.isoWeek),
    index("idx_weeks_product").on(t.productId),
  ],
);

export const importsTable = pgTable(
  "imports",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    productId: varchar("product_id").notNull().references(() => productsTable.id, { onDelete: "cascade" }),
    weekId: varchar("week_id").notNull().references(() => weeksTable.id, { onDelete: "cascade" }),
    platform: varchar("platform", { length: 16 }).notNull(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    importedBy: varchar("imported_by").notNull().references(() => usersTable.id),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
    rowCount: integer("row_count").notNull().default(0),
  },
  (t) => [
    uniqueIndex("uq_imports_product_platform_week").on(t.productId, t.platform, t.weekId),
    index("idx_imports_product").on(t.productId),
  ],
);

export const recordsTable = pgTable(
  "records",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    importId: varchar("import_id").notNull().references(() => importsTable.id, { onDelete: "cascade" }),
    // Nullable + ON DELETE SET NULL so deleting a campaign preserves the
    // historical performance records (only the link is detached).
    campaignId: varchar("campaign_id").references(() => campaignsTable.id, { onDelete: "set null" }),
    productId: varchar("product_id").notNull().references(() => productsTable.id, { onDelete: "cascade" }),
    weekId: varchar("week_id").notNull().references(() => weeksTable.id, { onDelete: "cascade" }),
    platform: varchar("platform", { length: 16 }).notNull(),
    platformCampaignId: text("platform_campaign_id"),
    campaignNameRaw: text("campaign_name_raw").notNull(),
    status: text("status"),
    spend: decimal("spend", { precision: 14, scale: 2 }).notNull().default("0"),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    ctr: decimal("ctr", { precision: 10, scale: 4 }),
    cpm: decimal("cpm", { precision: 14, scale: 4 }),
    cpc: decimal("cpc", { precision: 14, scale: 4 }),
    conversions: decimal("conversions", { precision: 14, scale: 2 }).notNull().default("0"),
    costPerConversion: decimal("cost_per_conversion", { precision: 14, scale: 2 }),
    reach: integer("reach"),
    budget: decimal("budget", { precision: 14, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_records_import").on(t.importId),
    index("idx_records_campaign").on(t.campaignId),
    index("idx_records_product_week").on(t.productId, t.weekId),
  ],
);

export const alertsTable = pgTable(
  "alerts",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    productId: varchar("product_id").notNull().references(() => productsTable.id, { onDelete: "cascade" }),
    weekId: varchar("week_id").references(() => weeksTable.id, { onDelete: "cascade" }),
    campaignId: varchar("campaign_id").references(() => campaignsTable.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 64 }).notNull(),
    level: varchar("level", { length: 16 }).notNull(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    payload: jsonb("payload"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_alerts_product_week").on(t.productId, t.weekId)],
);

export type Client = typeof clientsTable.$inferSelect;
export type Product = typeof productsTable.$inferSelect;
export type Objective = typeof objectivesTable.$inferSelect;
export type Vehicle = typeof vehiclesTable.$inferSelect;
export type Campaign = typeof campaignsTable.$inferSelect;
export type Week = typeof weeksTable.$inferSelect;
export type Import = typeof importsTable.$inferSelect;
export type Record = typeof recordsTable.$inferSelect;
export type Alert = typeof alertsTable.$inferSelect;

export const syncRunsTable = pgTable(
  "sync_runs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    clientId: varchar("client_id").references(() => clientsTable.id, { onDelete: "set null" }),
    productId: varchar("product_id").references(() => productsTable.id, { onDelete: "set null" }),
    platform: varchar("platform", { length: 16 }).notNull(),
    year: integer("year"),
    isoWeek: integer("iso_week"),
    source: varchar("source", { length: 16 }).notNull(),
    triggeredBy: varchar("triggered_by").references(() => usersTable.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    status: varchar("status", { length: 16 }).notNull().default("running"),
    summary: jsonb("summary"),
    errorMessage: text("error_message"),
  },
  (t) => [
    index("idx_sync_runs_user").on(t.userId),
    index("idx_sync_runs_product_week").on(t.productId, t.year, t.isoWeek),
  ],
);

export type SyncSettings = typeof syncSettingsTable.$inferSelect;
export type SyncRun = typeof syncRunsTable.$inferSelect;
