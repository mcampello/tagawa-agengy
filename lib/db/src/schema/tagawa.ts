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
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_clients_user").on(t.userId)],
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

export const campaignsTable = pgTable(
  "campaigns",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    productId: varchar("product_id").notNull().references(() => productsTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    platform: varchar("platform", { length: 16 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_campaigns_product").on(t.productId)],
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

export const campaignMappingsTable = pgTable(
  "campaign_mappings",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    productId: varchar("product_id").notNull().references(() => productsTable.id, { onDelete: "cascade" }),
    platform: varchar("platform", { length: 16 }).notNull(),
    campaignNameRaw: text("campaign_name_raw").notNull(),
    campaignId: varchar("campaign_id").notNull().references(() => campaignsTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_mapping_product_platform_name").on(t.productId, t.platform, t.campaignNameRaw),
  ],
);

export const tagCategoriesTable = pgTable(
  "tag_categories",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    clientId: varchar("client_id").notNull().references(() => clientsTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isSystem: boolean("is_system").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_tag_cat_client_name").on(t.clientId, t.name),
    index("idx_tag_cat_client").on(t.clientId),
  ],
);

export const SYSTEM_PRODUCT_CATEGORY_NAME = "Produto/Empreendimento";

export const tagsTable = pgTable(
  "tags",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    clientId: varchar("client_id").notNull().references(() => clientsTable.id, { onDelete: "cascade" }),
    categoryId: varchar("category_id").notNull().references(() => tagCategoriesTable.id, { onDelete: "restrict" }),
    value: text("value").notNull(),
    normalizedValue: text("normalized_value").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_tag_client_cat_norm").on(t.clientId, t.categoryId, t.normalizedValue),
    index("idx_tags_client").on(t.clientId),
    index("idx_tags_category").on(t.categoryId),
  ],
);

export const campaignTagsTable = pgTable(
  "campaign_tags",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    campaignId: varchar("campaign_id").notNull().references(() => campaignsTable.id, { onDelete: "cascade" }),
    tagId: varchar("tag_id").notNull().references(() => tagsTable.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    rawValue: text("raw_value").notNull(),
  },
  (t) => [
    uniqueIndex("uq_campaign_tag").on(t.campaignId, t.tagId),
    index("idx_ct_campaign").on(t.campaignId),
    index("idx_ct_tag").on(t.tagId),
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
export type Campaign = typeof campaignsTable.$inferSelect;
export type Week = typeof weeksTable.$inferSelect;
export type Import = typeof importsTable.$inferSelect;
export type Record = typeof recordsTable.$inferSelect;
export type CampaignMapping = typeof campaignMappingsTable.$inferSelect;
export type Tag = typeof tagsTable.$inferSelect;
export type TagCategory = typeof tagCategoriesTable.$inferSelect;
export type CampaignTag = typeof campaignTagsTable.$inferSelect;
export type Alert = typeof alertsTable.$inferSelect;
