import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  importsTable,
  recordsTable,
  weeksTable,
  campaignsTable,
  campaignMappingsTable,
  campaignTagsTable,
  tagsTable,
  tagCategoriesTable,
  productsTable,
  clientsTable,
  SYSTEM_PRODUCT_CATEGORY_NAME,
} from "@workspace/db";
import {
  CreateImportBody,
  PreviewImportBody,
  ConfirmImportBody,
} from "@workspace/api-zod";
import {
  parseCsv,
  extractTagsFromName,
  getIsoWeek,
  isoWeekRange,
} from "@workspace/csv-parser";
import type { Platform } from "@workspace/csv-parser";
import { and, eq, desc, sql, inArray } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();
router.use(requireAuth);

// -------------------- Ownership helpers --------------------

async function userOwnsProduct(userId: string, productId: string): Promise<boolean> {
  const [row] = await db
    .select({ uid: clientsTable.userId })
    .from(productsTable)
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId))
    .where(eq(productsTable.id, productId));
  return !!row && row.uid === userId;
}

async function userOwnsClient(userId: string, clientId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: clientsTable.id })
    .from(clientsTable)
    .where(and(eq(clientsTable.id, clientId), eq(clientsTable.userId, userId)));
  return !!row;
}

// -------------------- Similarity helpers --------------------

function normalizeStr(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

// Dice coefficient over character bigrams — robust enough for short labels
// (e.g. "Vista Brooklin" vs "Vista Brooklyn") without external deps.
function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const norm = normalizeStr(s).replace(/\s+/g, " ");
  if (norm.length < 2) {
    if (norm.length === 1) m.set(norm + "_", 1);
    return m;
  }
  for (let i = 0; i < norm.length - 1; i++) {
    const bg = norm.slice(i, i + 2);
    m.set(bg, (m.get(bg) ?? 0) + 1);
  }
  return m;
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const na = normalizeStr(a);
  const nb = normalizeStr(b);
  if (na === nb) return 1;
  const ba = bigrams(a);
  const bb = bigrams(b);
  let inter = 0;
  let totalA = 0;
  let totalB = 0;
  for (const v of ba.values()) totalA += v;
  for (const v of bb.values()) totalB += v;
  for (const [k, v] of ba) {
    const w = bb.get(k);
    if (w) inter += Math.min(v, w);
  }
  const denom = totalA + totalB;
  return denom === 0 ? 0 : (2 * inter) / denom;
}

const SIMILARITY_THRESHOLD = 0.55;

// -------------------- System category seeding --------------------

// Helpers operate inside a Drizzle transaction. Non-transaction callers wrap
// their call in `db.transaction(async (tx) => ...)`.
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function ensureSystemCategory(
  tx: Tx,
  clientId: string,
): Promise<{ id: string; name: string }> {
  const [existing] = await tx
    .select({ id: tagCategoriesTable.id, name: tagCategoriesTable.name })
    .from(tagCategoriesTable)
    .where(
      and(
        eq(tagCategoriesTable.clientId, clientId),
        eq(tagCategoriesTable.name, SYSTEM_PRODUCT_CATEGORY_NAME),
      ),
    );
  if (existing) return existing;
  const [created] = await tx
    .insert(tagCategoriesTable)
    .values({ clientId, name: SYSTEM_PRODUCT_CATEGORY_NAME, isSystem: true })
    .onConflictDoNothing()
    .returning({ id: tagCategoriesTable.id, name: tagCategoriesTable.name });
  if (created) return created;
  const [refetch] = await tx
    .select({ id: tagCategoriesTable.id, name: tagCategoriesTable.name })
    .from(tagCategoriesTable)
    .where(
      and(
        eq(tagCategoriesTable.clientId, clientId),
        eq(tagCategoriesTable.name, SYSTEM_PRODUCT_CATEGORY_NAME),
      ),
    );
  return refetch!;
}

async function ensureCategory(
  tx: Tx,
  clientId: string,
  name: string,
): Promise<{ id: string; name: string }> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Category name cannot be empty");
  const [existing] = await tx
    .select({ id: tagCategoriesTable.id, name: tagCategoriesTable.name })
    .from(tagCategoriesTable)
    .where(
      and(eq(tagCategoriesTable.clientId, clientId), eq(tagCategoriesTable.name, trimmed)),
    );
  if (existing) return existing;
  const [created] = await tx
    .insert(tagCategoriesTable)
    .values({ clientId, name: trimmed, isSystem: trimmed === SYSTEM_PRODUCT_CATEGORY_NAME })
    .onConflictDoNothing()
    .returning({ id: tagCategoriesTable.id, name: tagCategoriesTable.name });
  if (created) return created;
  const [refetch] = await tx
    .select({ id: tagCategoriesTable.id, name: tagCategoriesTable.name })
    .from(tagCategoriesTable)
    .where(
      and(eq(tagCategoriesTable.clientId, clientId), eq(tagCategoriesTable.name, trimmed)),
    );
  return refetch!;
}

async function ensureTag(
  tx: Tx,
  clientId: string,
  categoryId: string,
  value: string,
): Promise<string> {
  const trimmed = value.trim();
  const normalized = normalizeStr(trimmed);
  const [existing] = await tx
    .select({ id: tagsTable.id })
    .from(tagsTable)
    .where(
      and(
        eq(tagsTable.clientId, clientId),
        eq(tagsTable.categoryId, categoryId),
        eq(tagsTable.normalizedValue, normalized),
      ),
    );
  if (existing) return existing.id;
  const [created] = await tx
    .insert(tagsTable)
    .values({ clientId, categoryId, value: trimmed, normalizedValue: normalized })
    .onConflictDoNothing()
    .returning({ id: tagsTable.id });
  if (created) return created.id;
  const [refetch] = await tx
    .select({ id: tagsTable.id })
    .from(tagsTable)
    .where(
      and(
        eq(tagsTable.clientId, clientId),
        eq(tagsTable.categoryId, categoryId),
        eq(tagsTable.normalizedValue, normalized),
      ),
    );
  return refetch!.id;
}

// -------------------- Token extraction (raw, uncategorized) --------------------

const TOKEN_PATTERN = /[\[\{\|]([^\[\]\{\}\|]+)[\]\}\|]/g;

interface RawToken {
  rawValue: string;
  normalizedValue: string;
}

function extractRawTokens(name: string): RawToken[] {
  const found = new Map<string, RawToken>();
  let m: RegExpExecArray | null;
  TOKEN_PATTERN.lastIndex = 0;
  while ((m = TOKEN_PATTERN.exec(name)) != null) {
    const inner = m[1];
    // Split only on , ; or / — whitespace must be preserved so that
    // multi-word bracketed tokens like "[São Caetano Gran Resort]" stay
    // grouped as a single token. Mirrors lib/csv-parser/src/tag-tokens.ts.
    const parts = inner.split(/[,;\/]+/).map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const raw = part.trim();
      if (!raw) continue;
      const normalized = normalizeStr(raw);
      if (!normalized) continue;
      if (!found.has(normalized)) found.set(normalized, { rawValue: raw, normalizedValue: normalized });
    }
  }
  return Array.from(found.values());
}

// -------------------- Routes --------------------

// GET /imports — list imports for a product (legacy)
router.get("/imports", async (req: Request, res: Response) => {
  const productId = req.query.productId as string;
  if (!productId || !(await userOwnsProduct(req.user!.id, productId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const rows = await db
    .select()
    .from(importsTable)
    .where(eq(importsTable.productId, productId))
    .orderBy(desc(importsTable.importedAt));
  res.json(rows);
});

// GET /tag-categories — list user-defined categories for a client
router.get("/tag-categories", async (req: Request, res: Response) => {
  const clientId = req.query.clientId as string;
  if (!clientId || !(await userOwnsClient(req.user!.id, clientId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  await db.transaction(async (tx) => ensureSystemCategory(tx, clientId));
  const rows = await db
    .select()
    .from(tagCategoriesTable)
    .where(eq(tagCategoriesTable.clientId, clientId));
  res.json(rows);
});

// POST /imports/preview — parse CSV and return suggestions
router.post("/imports/preview", async (req: Request, res: Response) => {
  const body = PreviewImportBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  // Do not pass `platformHint` here: header/preamble auto-detection is more
  // reliable (especially for TikTok exports without `(BRL)` suffixes) and the
  // UI syncs its `platform` state with `parsed.platform` after preview.
  const parsed = parseCsv(body.csvText);

  await db.transaction(async (tx) => ensureSystemCategory(tx, body.clientId));

  const products = await db
    .select({ id: productsTable.id, name: productsTable.name })
    .from(productsTable)
    .where(eq(productsTable.clientId, body.clientId));

  const categories = await db
    .select()
    .from(tagCategoriesTable)
    .where(eq(tagCategoriesTable.clientId, body.clientId));

  const tagRows = await db
    .select({
      id: tagsTable.id,
      value: tagsTable.value,
      normalizedValue: tagsTable.normalizedValue,
      categoryId: tagsTable.categoryId,
      categoryName: tagCategoriesTable.name,
    })
    .from(tagsTable)
    .innerJoin(tagCategoriesTable, eq(tagCategoriesTable.id, tagsTable.categoryId))
    .where(eq(tagsTable.clientId, body.clientId));

  const campaigns = parsed.records.map((rec) => {
    const ignoredByDefault = (rec.spend ?? 0) === 0;

    const rawTokens = extractRawTokens(rec.campaignNameRaw);

    // Product suggestions: prioritize token-level matching against existing
    // products (each bracketed token is a candidate product name) over a
    // best-effort similarity against the full campaign name. The token signal
    // is much more reliable when campaigns embed an "Empreendimento" tag and
    // also carry many unrelated tokens (rede, formato, objetivo, etc.).
    const productSuggestions = (() => {
      const best = new Map<string, { id: string; label: string; similarity: number; source: "token" | "name" }>();
      for (const p of products) {
        for (const tok of rawTokens) {
          const sim = similarity(tok.rawValue, p.name);
          if (sim >= SIMILARITY_THRESHOLD) {
            const cur = best.get(p.id);
            if (!cur || sim > cur.similarity) {
              best.set(p.id, { id: p.id, label: p.name, similarity: sim, source: "token" });
            }
          }
        }
        // Fall back to whole-name similarity, but only if no token match yet —
        // this keeps full-name matches as a weaker signal.
        if (!best.has(p.id)) {
          const sim = similarity(rec.campaignNameRaw, p.name);
          if (sim >= SIMILARITY_THRESHOLD) {
            best.set(p.id, { id: p.id, label: p.name, similarity: sim, source: "name" });
          }
        }
      }
      return Array.from(best.values())
        .sort((a, b) => {
          // Prefer token-source matches at equal similarity.
          if (a.source !== b.source) return a.source === "token" ? -1 : 1;
          return b.similarity - a.similarity;
        })
        .slice(0, 3)
        .map(({ id, label, similarity }) => ({ id, label, similarity }));
    })();

    const tokens = rawTokens.map((tok) => {
      // Tag suggestions across all categories
      const tagSuggestions = tagRows
        .map((t) => ({
          id: t.id,
          label: `${t.value} (${t.categoryName})`,
          similarity: similarity(tok.rawValue, t.value),
          categoryId: t.categoryId,
          categoryName: t.categoryName,
        }))
        .filter((s) => s.similarity >= SIMILARITY_THRESHOLD)
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, 3);

      // Suggest a category from auto-classifier output (rede/formato/objetivo/...)
      // The user can override; for known products, point to system category.
      const auto = extractTagsFromName(`[${tok.rawValue}]`)[0];
      let suggestedCategoryName: string | null = null;
      let suggestedCategoryId: string | null = null;
      if (tagSuggestions.length > 0) {
        suggestedCategoryName = tagSuggestions[0].categoryName;
        suggestedCategoryId = tagSuggestions[0].categoryId;
      } else if (auto) {
        suggestedCategoryName = auto.category;
        const cat = categories.find((c) => normalizeStr(c.name) === normalizeStr(auto.category));
        if (cat) suggestedCategoryId = cat.id;
      }

      return {
        rawValue: tok.rawValue,
        normalizedValue: tok.normalizedValue,
        suggestedCategoryId,
        suggestedCategoryName,
        tagSuggestions: tagSuggestions.map((s) => ({ id: s.id, label: s.label, similarity: s.similarity })),
      };
    });

    return {
      campaignNameRaw: rec.campaignNameRaw,
      ignoredByDefault,
      status: rec.status ?? null,
      metrics: rec,
      productSuggestions,
      tokens,
    };
  });

  res.json({
    platform: parsed.platform,
    isoWeek: parsed.isoWeek,
    year: parsed.year,
    weekStart: parsed.weekStart,
    weekEnd: parsed.weekEnd,
    periodStart: parsed.periodStart,
    periodEnd: parsed.periodEnd,
    warnings: parsed.warnings,
    campaigns,
    existingProducts: products,
    existingCategories: categories,
    existingTags: tagRows,
  });
});

// POST /imports/confirm — commit reviewed import
router.post("/imports/confirm", async (req: Request, res: Response) => {
  const body = ConfirmImportBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  // Group campaigns by resolved product reference (existingId or newName)
  const productGroups = new Map<
    string,
    { existingId: string | null; newName: string | null; campaigns: typeof body.campaigns }
  >();
  for (const c of body.campaigns) {
    const existingId = c.product.existingId ?? null;
    const newName = (c.product.newName ?? "").trim() || null;
    if (!existingId && !newName) {
      res.status(400).json({ error: "Cada campanha precisa ter um produto resolvido (existente ou novo)." });
      return;
    }
    const key = existingId ? `e:${existingId}` : `n:${newName!.toLowerCase()}`;
    let group = productGroups.get(key);
    if (!group) {
      group = { existingId, newName, campaigns: [] };
      productGroups.set(key, group);
    }
    group.campaigns.push(c);
  }

  type Result = {
    productId: string;
    productName: string;
    importId: string;
    weekId: string;
    rowCount: number;
    overwritten: boolean;
  };
  type Conflict = { productId: string; productName: string; existingImportId: string };

  const result = await db.transaction(async (tx) => {
    // Validate existing products belong to client
    const existingIds = Array.from(productGroups.values())
      .map((g) => g.existingId)
      .filter((v): v is string => !!v);
    if (existingIds.length > 0) {
      const owned = await tx
        .select({ id: productsTable.id, name: productsTable.name })
        .from(productsTable)
        .where(
          and(
            eq(productsTable.clientId, body.clientId),
            inArray(productsTable.id, existingIds),
          ),
        );
      const ownedSet = new Set(owned.map((r) => r.id));
      for (const id of existingIds) {
        if (!ownedSet.has(id)) {
          throw new Error(`FORBIDDEN_PRODUCT:${id}`);
        }
      }
    }

    // Validate referenced categories and tags belong to this client.
    // Prevents cross-tenant data linkage when a malicious client crafts
    // existingId values pointing at another tenant's tags/categories.
    const refCategoryIds = new Set<string>();
    const refTagIds = new Set<string>();
    for (const c of body.campaigns) {
      for (const t of c.tags) {
        if (t.category.existingId) refCategoryIds.add(t.category.existingId);
        if (t.tag.existingId) refTagIds.add(t.tag.existingId);
      }
    }
    if (refCategoryIds.size > 0) {
      const owned = await tx
        .select({ id: tagCategoriesTable.id })
        .from(tagCategoriesTable)
        .where(
          and(
            eq(tagCategoriesTable.clientId, body.clientId),
            inArray(tagCategoriesTable.id, Array.from(refCategoryIds)),
          ),
        );
      const ownedSet = new Set(owned.map((r) => r.id));
      for (const id of refCategoryIds) {
        if (!ownedSet.has(id)) throw new Error(`FORBIDDEN_TAG_CATEGORY:${id}`);
      }
    }
    const tagOwnership = new Map<string, string>(); // tagId -> categoryId
    if (refTagIds.size > 0) {
      const owned = await tx
        .select({ id: tagsTable.id, categoryId: tagsTable.categoryId })
        .from(tagsTable)
        .where(
          and(
            eq(tagsTable.clientId, body.clientId),
            inArray(tagsTable.id, Array.from(refTagIds)),
          ),
        );
      const ownedSet = new Set(owned.map((r) => r.id));
      for (const r of owned) tagOwnership.set(r.id, r.categoryId);
      for (const id of refTagIds) {
        if (!ownedSet.has(id)) throw new Error(`FORBIDDEN_TAG:${id}`);
      }
    }
    // Verify (tag, category) consistency: when both are existing, the tag's
    // categoryId must match the chosen category.
    for (const c of body.campaigns) {
      for (const t of c.tags) {
        if (t.tag.existingId && t.category.existingId) {
          const owner = tagOwnership.get(t.tag.existingId);
          if (owner && owner !== t.category.existingId) {
            throw new Error(`TAG_CATEGORY_MISMATCH:${t.tag.existingId}`);
          }
        }
      }
    }

    await ensureSystemCategory(tx, body.clientId);

    // Resolve product per group: create if newName
    const groupProducts = new Map<
      string,
      { productId: string; productName: string }
    >();
    for (const [key, g] of productGroups) {
      let productId: string;
      let productName: string;
      if (g.existingId) {
        const [p] = await tx
          .select({ id: productsTable.id, name: productsTable.name })
          .from(productsTable)
          .where(eq(productsTable.id, g.existingId));
        productId = p.id;
        productName = p.name;
      } else {
        // Reuse an existing product by exact name on this client (case-insensitive) if present
        const products = await tx
          .select({ id: productsTable.id, name: productsTable.name })
          .from(productsTable)
          .where(eq(productsTable.clientId, body.clientId));
        const target = g.newName!;
        const match = products.find((p) => normalizeStr(p.name) === normalizeStr(target));
        if (match) {
          productId = match.id;
          productName = match.name;
        } else {
          const [created] = await tx
            .insert(productsTable)
            .values({ clientId: body.clientId, name: target })
            .returning();
          productId = created.id;
          productName = created.name;
        }
      }
      groupProducts.set(key, { productId, productName });
    }

    // Pre-flight: detect conflicts (existing import for product/platform/week) when overwrite=false
    if (!body.overwrite) {
      const conflicts: Conflict[] = [];
      for (const [key, g] of productGroups) {
        const { productId, productName } = groupProducts.get(key)!;
        const [week] = await tx
          .select()
          .from(weeksTable)
          .where(
            and(
              eq(weeksTable.productId, productId),
              eq(weeksTable.year, body.year),
              eq(weeksTable.isoWeek, body.isoWeek),
            ),
          );
        if (!week) continue;
        const [existing] = await tx
          .select()
          .from(importsTable)
          .where(
            and(
              eq(importsTable.productId, productId),
              eq(importsTable.platform, body.platform),
              eq(importsTable.weekId, week.id),
            ),
          );
        if (existing) conflicts.push({ productId, productName, existingImportId: existing.id });
        // Suppress unused
        void g;
      }
      if (conflicts.length > 0) {
        return { conflict: true as const, conflicts };
      }
    }

    const results: Result[] = [];

    for (const [key, g] of productGroups) {
      const { productId, productName } = groupProducts.get(key)!;

      // ----- Week -----
      let [week] = await tx
        .select()
        .from(weeksTable)
        .where(
          and(
            eq(weeksTable.productId, productId),
            eq(weeksTable.year, body.year),
            eq(weeksTable.isoWeek, body.isoWeek),
          ),
        );
      if (!week) {
        // Backfill any missing weeks between this one and the current ISO week
        const today = new Date();
        const currentIso = getIsoWeek(today);
        const importedRange = isoWeekRange(body.year, body.isoWeek);
        const currentRange = isoWeekRange(currentIso.year, currentIso.week);
        const cursor = new Date(`${importedRange.start}T00:00:00.000Z`);
        cursor.setUTCDate(cursor.getUTCDate() + 7);
        const stop = new Date(`${currentRange.start}T00:00:00.000Z`);
        if (cursor.getTime() <= stop.getTime()) {
          const existingPairs = new Set(
            (
              await tx
                .select({ y: weeksTable.year, w: weeksTable.isoWeek })
                .from(weeksTable)
                .where(eq(weeksTable.productId, productId))
            ).map((r) => `${r.y}-${r.w}`),
          );
          let safety = 520;
          while (cursor.getTime() <= stop.getTime() && safety-- > 0) {
            const iso = getIsoWeek(cursor);
            const range = isoWeekRange(iso.year, iso.week);
            const k = `${iso.year}-${iso.week}`;
            if (!existingPairs.has(k)) {
              await tx
                .insert(weeksTable)
                .values({
                  productId,
                  isoWeek: iso.week,
                  year: iso.year,
                  weekStart: range.start,
                  weekEnd: range.end,
                  status: "pendente",
                })
                .onConflictDoNothing();
              existingPairs.add(k);
            }
            cursor.setUTCDate(cursor.getUTCDate() + 7);
          }
        }
        [week] = await tx
          .insert(weeksTable)
          .values({
            productId,
            isoWeek: body.isoWeek,
            year: body.year,
            weekStart: body.weekStart,
            weekEnd: body.weekEnd,
            status: "importada",
          })
          .returning();
      } else {
        [week] = await tx
          .update(weeksTable)
          .set({ status: "importada", noDataReason: null })
          .where(eq(weeksTable.id, week.id))
          .returning();
      }

      // ----- Existing import (delete if overwrite) -----
      const [existing] = await tx
        .select()
        .from(importsTable)
        .where(
          and(
            eq(importsTable.productId, productId),
            eq(importsTable.platform, body.platform),
            eq(importsTable.weekId, week.id),
          ),
        );
      let overwritten = false;
      if (existing) {
        await tx.delete(recordsTable).where(eq(recordsTable.importId, existing.id));
        await tx.delete(importsTable).where(eq(importsTable.id, existing.id));
        overwritten = true;
      }

      // ----- Resolve campaigns + tags -----
      const nameToCampaignId = new Map<string, string>();
      for (const c of g.campaigns) {
        // Reuse mapping if present, else create new campaign
        const [map] = await tx
          .select()
          .from(campaignMappingsTable)
          .where(
            and(
              eq(campaignMappingsTable.productId, productId),
              eq(campaignMappingsTable.platform, body.platform),
              eq(campaignMappingsTable.campaignNameRaw, c.campaignNameRaw),
            ),
          );
        let campaignId: string;
        if (map) {
          campaignId = map.campaignId;
        } else {
          const [created] = await tx
            .insert(campaignsTable)
            .values({ productId, name: c.campaignNameRaw, platform: body.platform })
            .returning();
          campaignId = created.id;
          await tx
            .insert(campaignMappingsTable)
            .values({
              productId,
              platform: body.platform,
              campaignNameRaw: c.campaignNameRaw,
              campaignId,
            })
            .onConflictDoNothing();
        }
        nameToCampaignId.set(c.campaignNameRaw, campaignId);

        // Resolve tags
        const tagIds: { id: string; raw: string }[] = [];
        for (const t of c.tags) {
          let categoryId: string;
          if (t.category.existingId) {
            categoryId = t.category.existingId;
          } else if (t.category.newName) {
            const cat = await ensureCategory(tx, body.clientId, t.category.newName);
            categoryId = cat.id;
          } else {
            throw new Error("Tag missing category resolution");
          }
          let tagId: string;
          if (t.tag.existingId) {
            tagId = t.tag.existingId;
          } else if (t.tag.newName) {
            tagId = await ensureTag(tx, body.clientId, categoryId, t.tag.newName);
          } else {
            throw new Error("Tag missing value resolution");
          }
          tagIds.push({ id: tagId, raw: t.rawValue });
        }
        // Replace campaign_tags links
        await tx.delete(campaignTagsTable).where(eq(campaignTagsTable.campaignId, campaignId));
        if (tagIds.length > 0) {
          await tx
            .insert(campaignTagsTable)
            .values(
              tagIds.map((t, i) => ({
                campaignId,
                tagId: t.id,
                position: i,
                rawValue: t.raw,
              })),
            )
            .onConflictDoNothing();
        }
      }

      // ----- Insert import + records -----
      const [imp] = await tx
        .insert(importsTable)
        .values({
          productId,
          weekId: week.id,
          platform: body.platform,
          periodStart: body.periodStart,
          periodEnd: body.periodEnd,
          importedBy: req.user!.id,
          rowCount: g.campaigns.length,
        })
        .returning();

      if (g.campaigns.length > 0) {
        const rows = g.campaigns.map((c) => {
          const cid = nameToCampaignId.get(c.campaignNameRaw)!;
          const r = c.metrics;
          return {
            importId: imp.id,
            campaignId: cid,
            productId,
            weekId: week.id,
            platform: body.platform,
            campaignNameRaw: c.campaignNameRaw,
            status: r.status ?? null,
            spend: String(r.spend ?? 0),
            // Integer columns: round defensively in case the parser produced
            // a fractional value (mixed BR/US number formats in the CSV).
            impressions: Math.round(r.impressions ?? 0),
            clicks: Math.round(r.clicks ?? 0),
            ctr: r.ctr != null ? String(r.ctr) : null,
            cpm: r.cpm != null ? String(r.cpm) : null,
            cpc: r.cpc != null ? String(r.cpc) : null,
            conversions: String(r.conversions ?? 0),
            costPerConversion: r.costPerConversion != null ? String(r.costPerConversion) : null,
            reach: r.reach != null ? Math.round(r.reach) : null,
            budget: r.budget != null ? String(r.budget) : null,
          };
        });
        for (let i = 0; i < rows.length; i += 500) {
          await tx.insert(recordsTable).values(rows.slice(i, i + 500));
        }
      }

      results.push({
        productId,
        productName,
        importId: imp.id,
        weekId: week.id,
        rowCount: g.campaigns.length,
        overwritten,
      });
    }

    return { conflict: false as const, results };
  });

  if (result.conflict) {
    res.status(409).json({ conflict: true, conflicts: result.conflicts });
    return;
  }
  res.json({ results: result.results });
});

// POST /imports — legacy single-product import (kept for internal use)
router.post("/imports", async (req: Request, res: Response) => {
  const body = CreateImportBody.parse(req.body);
  if (!(await userOwnsProduct(req.user!.id, body.productId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  // Resolve clientId for tag scoping
  const [prod] = await db
    .select({ clientId: productsTable.clientId })
    .from(productsTable)
    .where(eq(productsTable.id, body.productId));
  const clientId = prod.clientId;

  const result = await db.transaction(async (tx) => {
    let [week] = await tx.select().from(weeksTable).where(
      and(
        eq(weeksTable.productId, body.productId),
        eq(weeksTable.year, body.year),
        eq(weeksTable.isoWeek, body.isoWeek),
      ),
    );
    if (!week) {
      const today = new Date();
      const currentIso = getIsoWeek(today);
      const importedRange = isoWeekRange(body.year, body.isoWeek);
      const currentRange = isoWeekRange(currentIso.year, currentIso.week);
      const cursor = new Date(`${importedRange.start}T00:00:00.000Z`);
      cursor.setUTCDate(cursor.getUTCDate() + 7);
      const stop = new Date(`${currentRange.start}T00:00:00.000Z`);
      if (cursor.getTime() <= stop.getTime()) {
        const existingPairs = new Set(
          (
            await tx
              .select({ y: weeksTable.year, w: weeksTable.isoWeek })
              .from(weeksTable)
              .where(eq(weeksTable.productId, body.productId))
          ).map((r) => `${r.y}-${r.w}`),
        );
        let safety = 520;
        while (cursor.getTime() <= stop.getTime() && safety-- > 0) {
          const iso = getIsoWeek(cursor);
          const range = isoWeekRange(iso.year, iso.week);
          const key = `${iso.year}-${iso.week}`;
          if (!existingPairs.has(key)) {
            await tx
              .insert(weeksTable)
              .values({
                productId: body.productId,
                isoWeek: iso.week,
                year: iso.year,
                weekStart: range.start,
                weekEnd: range.end,
                status: "pendente",
              })
              .onConflictDoNothing();
            existingPairs.add(key);
          }
          cursor.setUTCDate(cursor.getUTCDate() + 7);
        }
      }
      [week] = await tx
        .insert(weeksTable)
        .values({
          productId: body.productId,
          isoWeek: body.isoWeek,
          year: body.year,
          weekStart: body.weekStart,
          weekEnd: body.weekEnd,
          status: "importada",
        })
        .returning();
    } else {
      [week] = await tx
        .update(weeksTable)
        .set({ status: "importada", noDataReason: null })
        .where(eq(weeksTable.id, week.id))
        .returning();
    }

    const [existing] = await tx
      .select()
      .from(importsTable)
      .where(
        and(
          eq(importsTable.productId, body.productId),
          eq(importsTable.platform, body.platform),
          eq(importsTable.weekId, week.id),
        ),
      );
    let overwritten = false;
    if (existing) {
      if (!body.overwrite) {
        return { conflict: true as const, existingImportId: existing.id };
      }
      await tx.delete(recordsTable).where(eq(recordsTable.importId, existing.id));
      await tx.delete(importsTable).where(eq(importsTable.id, existing.id));
      overwritten = true;
    }

    const nameToCampaignId = new Map<string, string>();
    const providedIds = Array.from(
      new Set(body.bindings.map((b) => b.campaignId).filter((v): v is string => !!v)),
    );
    if (providedIds.length > 0) {
      const ownedRows = await tx
        .select({ id: campaignsTable.id })
        .from(campaignsTable)
        .where(
          and(
            eq(campaignsTable.productId, body.productId),
            sql`${campaignsTable.id} IN (${sql.join(providedIds.map((id) => sql`${id}`), sql`,`)})`,
          ),
        );
      const ownedSet = new Set(ownedRows.map((r) => r.id));
      const foreign = providedIds.filter((id) => !ownedSet.has(id));
      if (foreign.length > 0) {
        throw new Error(`FORBIDDEN_BINDING:${foreign.join(",")}`);
      }
    }
    for (const b of body.bindings) {
      if (b.campaignId) {
        nameToCampaignId.set(b.campaignNameRaw, b.campaignId);
      } else {
        const [map] = await tx
          .select()
          .from(campaignMappingsTable)
          .where(
            and(
              eq(campaignMappingsTable.productId, body.productId),
              eq(campaignMappingsTable.platform, body.platform),
              eq(campaignMappingsTable.campaignNameRaw, b.campaignNameRaw),
            ),
          );
        if (map) {
          nameToCampaignId.set(b.campaignNameRaw, map.campaignId);
        } else {
          const [c] = await tx
            .insert(campaignsTable)
            .values({
              productId: body.productId,
              name: b.campaignNameRaw,
              platform: body.platform,
            })
            .returning();
          nameToCampaignId.set(b.campaignNameRaw, c.id);
          await tx
            .insert(campaignMappingsTable)
            .values({
              productId: body.productId,
              platform: body.platform,
              campaignNameRaw: b.campaignNameRaw,
              campaignId: c.id,
            })
            .onConflictDoNothing();
        }
      }
    }

    // Auto-extract & persist tags scoped to client (legacy behavior)
    for (const [rawName, campaignId] of nameToCampaignId.entries()) {
      const detected = extractTagsFromName(rawName);
      if (detected.length === 0) continue;
      const tagIds: string[] = [];
      for (const d of detected) {
        const cat = await ensureCategory(tx, clientId, d.category);
        const tagId = await ensureTag(tx, clientId, cat.id, d.value);
        tagIds.push(tagId);
      }
      await tx.delete(campaignTagsTable).where(eq(campaignTagsTable.campaignId, campaignId));
      if (tagIds.length > 0) {
        await tx
          .insert(campaignTagsTable)
          .values(
            tagIds.map((tagId, i) => ({
              campaignId,
              tagId,
              position: i,
              rawValue: rawName,
            })),
          )
          .onConflictDoNothing();
      }
    }

    const [imp] = await tx
      .insert(importsTable)
      .values({
        productId: body.productId,
        weekId: week.id,
        platform: body.platform,
        periodStart: body.periodStart,
        periodEnd: body.periodEnd,
        importedBy: req.user!.id,
        rowCount: body.records.length,
      })
      .returning();

    if (body.records.length > 0) {
      const rows = body.records.map((r) => {
        const cid = nameToCampaignId.get(r.campaignNameRaw);
        if (!cid) throw new Error(`Missing campaign binding for ${r.campaignNameRaw}`);
        return {
          importId: imp.id,
          campaignId: cid,
          productId: body.productId,
          weekId: week.id,
          platform: body.platform,
          campaignNameRaw: r.campaignNameRaw,
          status: r.status ?? null,
          spend: String(r.spend ?? 0),
          impressions: r.impressions ?? 0,
          clicks: r.clicks ?? 0,
          ctr: r.ctr != null ? String(r.ctr) : null,
          cpm: r.cpm != null ? String(r.cpm) : null,
          cpc: r.cpc != null ? String(r.cpc) : null,
          conversions: String(r.conversions ?? 0),
          costPerConversion: r.costPerConversion != null ? String(r.costPerConversion) : null,
          reach: r.reach ?? null,
          budget: r.budget != null ? String(r.budget) : null,
        };
      });
      for (let i = 0; i < rows.length; i += 500) {
        await tx.insert(recordsTable).values(rows.slice(i, i + 500));
      }
    }

    return {
      conflict: false as const,
      importId: imp.id,
      weekId: week.id,
      rowCount: body.records.length,
      overwritten,
    };
  });

  if (result.conflict) {
    res.status(409).json(result);
    return;
  }
  res.json(result);
});

// Wrap thrown FORBIDDEN errors as 403
router.use((err: unknown, _req: Request, res: Response, next: (e?: unknown) => void) => {
  if (err instanceof Error) {
    if (err.message.startsWith("FORBIDDEN_BINDING:")) {
      res.status(403).json({
        error: "Forbidden",
        message: "Uma ou mais campanhas vinculadas não pertencem ao produto.",
      });
      return;
    }
    if (err.message.startsWith("FORBIDDEN_PRODUCT:")) {
      res.status(403).json({
        error: "Forbidden",
        message: "Uma ou mais campanhas referem produtos que não pertencem ao cliente.",
      });
      return;
    }
    if (err.message.startsWith("FORBIDDEN_TAG_CATEGORY:")) {
      res.status(403).json({
        error: "Forbidden",
        message: "Uma ou mais categorias de tag referenciadas não pertencem ao cliente.",
      });
      return;
    }
    if (err.message.startsWith("FORBIDDEN_TAG:")) {
      res.status(403).json({
        error: "Forbidden",
        message: "Uma ou mais tags referenciadas não pertencem ao cliente.",
      });
      return;
    }
    if (err.message.startsWith("TAG_CATEGORY_MISMATCH:")) {
      res.status(400).json({
        error: "BadRequest",
        message: "Uma tag selecionada não pertence à categoria escolhida.",
      });
      return;
    }
  }
  next(err);
});

export default router;
