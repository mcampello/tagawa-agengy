import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  importsTable,
  recordsTable,
  weeksTable,
  campaignsTable,
  productsTable,
  clientsTable,
  objectivesTable,
  vehiclesTable,
} from "@workspace/db";
import {
  PreviewImportBody,
  ConfirmImportBody,
  SuggestImportBindingBody,
} from "@workspace/api-zod";
import { parseCsv, getIsoWeek, isoWeekRange } from "@workspace/csv-parser";
import type { Platform } from "@workspace/csv-parser";
import { and, eq, desc, inArray } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";
import { getAnthropic, isAnthropicConfigured } from "@workspace/integrations-anthropic-ai";
import { checkAndIncrementRate } from "../lib/rateLimit";
import { isCampaignComplete } from "../lib/isCampaignComplete";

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

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// -------------------- Routes --------------------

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

// -------------------- AI suggestion for product/objective name --------------------

const SUGGEST_RATE_LIMIT = 60;
const SUGGEST_RATE_WINDOW_MS = 60 * 60 * 1000;
const SUGGEST_MODEL = "claude-haiku-4-5";

const SUGGEST_BLOCKLIST = new Set(
  [
    "tw", "tagawa",
    "ig", "fb", "meta", "facebook", "instagram", "google", "ga", "tiktok", "tt", "youtube", "yt", "linkedin",
    "lead form", "leadform", "leads", "lead", "form", "perguntas", "tráfego", "trafego", "alcance",
    "conversão", "conversao", "conversões", "conversoes", "vendas", "engajamento",
    "campanha", "campaign", "ads", "ad", "anúncios", "anuncios", "publicidade",
    "volume", "raio maior", "raio menor", "advantage", "advantage+", "asc",
    "csv", "report", "relatório", "relatorio", "export", "data",
  ].map((s) => s.trim().toLowerCase()),
);

function extractBracketTokens(fileName: string): string[] {
  const out: string[] = [];
  const re = /\[([^\]]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(fileName)) !== null) {
    const t = m[1].trim();
    if (t) out.push(t);
  }
  return out;
}

function heuristicSuggestion(
  csvFileName: string,
  kind: "product" | "objective",
  existingNames: string[],
): { suggestion: string | null; confidence: "high" | "medium" | "low" } {
  const tokens = extractBracketTokens(csvFileName);
  if (tokens.length === 0) return { suggestion: null, confidence: "low" };

  const existingLower = new Map(existingNames.map((n) => [n.toLowerCase(), n] as const));

  if (kind === "objective") {
    // Try to map known objective hints to an existing name.
    const hints: Record<string, string[]> = {
      "geração de leads": ["lead form", "leadform", "leads", "lead"],
      "tráfego": ["tráfego", "trafego", "traffic"],
      "alcance": ["alcance", "reach"],
      "conversão": ["conversão", "conversao", "conversion", "conversões", "conversoes"],
      "vendas": ["vendas", "sales"],
      "engajamento": ["engajamento", "engagement"],
    };
    for (const t of tokens) {
      const tl = t.toLowerCase();
      for (const [canonical, syns] of Object.entries(hints)) {
        if (syns.includes(tl)) {
          const match = [...existingLower.entries()].find(([k]) => k.includes(canonical));
          if (match) return { suggestion: match[1], confidence: "high" };
        }
      }
    }
    return { suggestion: null, confidence: "low" };
  }

  // product: prefer a non-blocklisted token that does NOT already exist as a product
  // (the quick-create dialog is for creating something new). If only existing-name
  // candidates remain, return null.
  for (const t of tokens) {
    const tl = t.toLowerCase();
    if (SUGGEST_BLOCKLIST.has(tl)) continue;
    if (/^\d+$/.test(t)) continue;
    if (t.length < 2) continue;
    if (existingLower.has(tl)) continue;
    return { suggestion: t, confidence: "medium" };
  }
  return { suggestion: null, confidence: "low" };
}

router.post("/imports/suggest-binding", async (req: Request, res: Response) => {
  const body = SuggestImportBindingBody.parse(req.body);

  if (!checkAndIncrementRate(req.user!.id, SUGGEST_RATE_LIMIT, SUGGEST_RATE_WINDOW_MS)) {
    // Silent fall-through to heuristic instead of returning 429 — never block import.
    res.json(heuristicSuggestion(body.csvFileName, body.kind, body.existingNames));
    return;
  }

  const fallback = () => heuristicSuggestion(body.csvFileName, body.kind, body.existingNames);

  if (!isAnthropicConfigured()) {
    res.json(fallback());
    return;
  }

  const existingList = body.existingNames.length > 0
    ? body.existingNames.map((n) => `- ${n}`).join("\n")
    : "(nenhum cadastrado)";

  const kindLabel = body.kind === "product" ? "produto/empreendimento" : "objetivo de mídia";

  const prompt = `Você é um assistente que extrai o nome do ${kindLabel} a partir do nome de um arquivo CSV de mídia paga da agência Tagawa.

Padrão típico do nome do arquivo: \`[TW][Objetivo][Produto][Tags...]\` (ex.: \`[TW][Lead Form][Alt Studios][IG].csv\` → produto "Alt Studios"; \`[TW][Lead Form][Agami][Raio Maior][Form Perguntas].csv\` → produto "Agami").

Tokens estruturais a IGNORAR (não são produto nem objetivo semântico):
- Tags de plataforma/agência: TW, Tagawa, IG, FB, Meta, Facebook, Instagram, Google, TikTok, YouTube, LinkedIn
- Tags estruturais sem semântica: Form, Perguntas, Volume, Raio Maior, Raio Menor, Advantage+, ASC, CSV, Report, Relatório

Para OBJETIVO, mapeie hints para um nome EXISTENTE da lista abaixo quando houver match razoável (ex.: "Lead Form" → "Geração de leads"). Se nenhum existente combinar, retorne null.

Para PRODUTO, prefira o token entre colchetes que NÃO esteja na lista de tokens a ignorar e que pareça nome próprio de empreendimento/marca. Como esta sugestão alimenta um diálogo de CADASTRO de produto novo, NÃO sugira um nome que já apareça (case-insensitive) na lista de produtos existentes — nesse caso retorne null.

Lista de ${kindLabel}s já cadastrados:
${existingList}

Nome do arquivo CSV: ${body.csvFileName}
${body.campaignName ? `Exemplo de nome de campanha (contexto adicional): ${body.campaignName}` : ""}

Responda EXCLUSIVAMENTE em JSON válido no formato:
{"suggestion": "<nome ou null>", "confidence": "high" | "medium" | "low"}

- Se não houver candidato confiável, use {"suggestion": null, "confidence": "low"}.
- Não invente nomes. Se em dúvida entre vários tokens, escolha o mais provável e use confidence "medium".`;

  try {
    const message = await getAnthropic().messages.create({
      model: SUGGEST_MODEL,
      max_tokens: 256,
      messages: [{ role: "user", content: prompt }],
    });
    const block = message.content[0];
    const text = block?.type === "text" ? block.text : "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]) as {
          suggestion: unknown;
          confidence: unknown;
        };
        const suggestion =
          typeof parsed.suggestion === "string" && parsed.suggestion.trim().length > 0
            ? parsed.suggestion.trim()
            : null;
        const confidence =
          parsed.confidence === "high" || parsed.confidence === "medium" || parsed.confidence === "low"
            ? parsed.confidence
            : "low";
        if (!suggestion) {
          res.json(fallback());
          return;
        }
        res.json({ suggestion, confidence });
        return;
      } catch {
        /* ignore */
      }
    }
    res.json(fallback());
  } catch (err) {
    req.log.error({ err }, "Suggest import binding error");
    res.json(fallback());
  }
});

router.post("/imports/preview", async (req: Request, res: Response) => {
  const body = PreviewImportBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const parsed = parseCsv(body.csvText);

  const products = await db
    .select({ id: productsTable.id, name: productsTable.name })
    .from(productsTable)
    .where(eq(productsTable.clientId, body.clientId));

  const objectives = await db
    .select()
    .from(objectivesTable)
    .where(eq(objectivesTable.userId, req.user!.id));

  const vehicles = await db
    .select()
    .from(vehiclesTable)
    .where(eq(vehiclesTable.userId, req.user!.id));

  // Index existing (non-archived) campaigns for this client by (platform, platformCampaignId).
  const existingCampaigns = await db
    .select({
      id: campaignsTable.id,
      name: campaignsTable.name,
      productId: campaignsTable.productId,
      productName: productsTable.name,
      platform: campaignsTable.platform,
      platformCampaignId: campaignsTable.platformCampaignId,
      objectiveId: campaignsTable.objectiveId,
      objectiveName: objectivesTable.name,
      vehicleId: campaignsTable.vehicleId,
      vehicleName: vehiclesTable.name,
    })
    .from(campaignsTable)
    .innerJoin(productsTable, eq(productsTable.id, campaignsTable.productId))
    .innerJoin(objectivesTable, eq(objectivesTable.id, campaignsTable.objectiveId))
    .innerJoin(vehiclesTable, eq(vehiclesTable.id, campaignsTable.vehicleId))
    .where(and(
      eq(campaignsTable.clientId, body.clientId),
      eq(campaignsTable.platform, parsed.platform),
      eq(campaignsTable.isArchived, false),
    ));

  const existingByExtId = new Map<string, typeof existingCampaigns[number]>();
  for (const c of existingCampaigns) {
    if (c.platformCampaignId) existingByExtId.set(c.platformCampaignId, c);
  }

  const campaigns = parsed.records.map((rec) => {
    const ignoredByDefault = (rec.spend ?? 0) === 0;
    const existing = rec.platformCampaignId ? existingByExtId.get(rec.platformCampaignId) : null;
    return {
      platformCampaignId: rec.platformCampaignId,
      campaignNameRaw: rec.campaignNameRaw,
      ignoredByDefault,
      status: rec.status ?? null,
      metrics: rec,
      existingCampaign: existing
        ? {
            id: existing.id,
            name: existing.name,
            productId: existing.productId,
            productName: existing.productName,
            objectiveId: existing.objectiveId,
            objectiveName: existing.objectiveName,
            vehicleId: existing.vehicleId,
            vehicleName: existing.vehicleName,
          }
        : null,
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
    existingObjectives: objectives,
    existingVehicles: vehicles,
  });
});

interface ResolvedBinding {
  campaignNameRaw: string;
  platformCampaignId: string | null;
  campaignId: string;
  productId: string;
  productName: string;
  ignored: boolean;
}

router.post("/imports/confirm", async (req: Request, res: Response) => {
  const body = ConfirmImportBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  // Strict ID-native flow: every non-ignored binding MUST carry a
  // platformCampaignId (no name fallback) and must be linked to either an
  // existing campaign or a fully-specified new campaign.
  for (const b of body.bindings) {
    if (b.ignored) continue;
    if (!b.platformCampaignId || !b.platformCampaignId.trim()) {
      res.status(400).json({
        error: "BadRequest",
        message: `A linha "${b.campaignNameRaw}" não tem ID de campanha da plataforma. Reexporte o relatório incluindo a coluna de ID nativo ou ignore essa linha.`,
      });
      return;
    }
    if (!b.existingCampaignId && !b.newCampaign) {
      res.status(400).json({
        error: "BadRequest",
        message: `A linha "${b.campaignNameRaw}" precisa estar vinculada a uma campanha existente ou ter produto/objetivo/veículo definidos.`,
      });
      return;
    }
  }

  type Conflict = { productId: string; productName: string; existingImportId: string };

  let skippedIncomplete = 0;

  const result = await db.transaction(async (tx: Tx) => {
    // Resolve referenced existing campaigns and validate ownership.
    const existingIds = body.bindings
      .map((b) => b.existingCampaignId)
      .filter((v): v is string => !!v);
    const existingMap = new Map<string, { id: string; productId: string; productName: string; platform: string; platformCampaignId: string | null }>();
    if (existingIds.length > 0) {
      const owned = await tx
        .select({
          id: campaignsTable.id,
          productId: campaignsTable.productId,
          productName: productsTable.name,
          platform: campaignsTable.platform,
          platformCampaignId: campaignsTable.platformCampaignId,
          clientId: productsTable.clientId,
        })
        .from(campaignsTable)
        .innerJoin(productsTable, eq(productsTable.id, campaignsTable.productId))
        .where(inArray(campaignsTable.id, existingIds));
      for (const r of owned) {
        if (r.clientId !== body.clientId) {
          throw new Error(`FORBIDDEN_CAMPAIGN:${r.id}`);
        }
        if (r.platform !== body.platform) {
          throw new Error(`PLATFORM_MISMATCH:${r.id}`);
        }
        existingMap.set(r.id, { id: r.id, productId: r.productId, productName: r.productName, platform: r.platform, platformCampaignId: r.platformCampaignId });
      }
      for (const id of existingIds) {
        if (!existingMap.has(id)) throw new Error(`FORBIDDEN_CAMPAIGN:${id}`);
      }
      // Strict equality: the platformCampaignId supplied in the binding must
      // match the campaign record's stored platformCampaignId. This prevents a
      // crafted payload from binding CSV rows to a campaign whose native ID
      // differs from the one declared on the binding.
      for (const b of body.bindings) {
        if (!b.existingCampaignId) continue;
        const ex = existingMap.get(b.existingCampaignId)!;
        const bindingId = (b.platformCampaignId ?? "").trim();
        const storedId = (ex.platformCampaignId ?? "").trim();
        if (bindingId !== storedId) {
          throw new Error(`PLATFORM_ID_MISMATCH:${ex.id}`);
        }
      }
    }

    // Validate referenced products / objectives / vehicles for new campaigns.
    // Only include COMPLETE bindings (all three mapping fields present) in the
    // ownership check. Incomplete bindings are silently skipped later — they must
    // not be validated here or they could throw FORBIDDEN_* errors instead of
    // being gracefully ignored.
    const newProductIds = new Set<string>();
    const newObjectiveIds = new Set<string>();
    const newVehicleIds = new Set<string>();
    for (const b of body.bindings) {
      if (b.ignored || !b.newCampaign) continue;
      if (!isCampaignComplete(b.newCampaign)) continue;
      newProductIds.add(b.newCampaign.productId);
      newObjectiveIds.add(b.newCampaign.objectiveId);
      newVehicleIds.add(b.newCampaign.vehicleId);
    }
    const productMap = new Map<string, string>();
    if (newProductIds.size > 0) {
      const owned = await tx
        .select({ id: productsTable.id, name: productsTable.name })
        .from(productsTable)
        .where(and(eq(productsTable.clientId, body.clientId), inArray(productsTable.id, Array.from(newProductIds))));
      for (const p of owned) productMap.set(p.id, p.name);
      for (const id of newProductIds) if (!productMap.has(id)) throw new Error(`FORBIDDEN_PRODUCT:${id}`);
    }
    if (newObjectiveIds.size > 0) {
      const owned = await tx
        .select({ id: objectivesTable.id, isArchived: objectivesTable.isArchived })
        .from(objectivesTable)
        .where(and(eq(objectivesTable.userId, req.user!.id), inArray(objectivesTable.id, Array.from(newObjectiveIds))));
      const ownedMap = new Map(owned.map((o) => [o.id, o.isArchived]));
      for (const id of newObjectiveIds) {
        if (!ownedMap.has(id)) throw new Error(`FORBIDDEN_OBJECTIVE:${id}`);
        if (ownedMap.get(id)) throw new Error(`ARCHIVED_OBJECTIVE:${id}`);
      }
    }
    if (newVehicleIds.size > 0) {
      const owned = await tx
        .select({ id: vehiclesTable.id, isArchived: vehiclesTable.isArchived })
        .from(vehiclesTable)
        .where(and(eq(vehiclesTable.userId, req.user!.id), inArray(vehiclesTable.id, Array.from(newVehicleIds))));
      const ownedMap = new Map(owned.map((o) => [o.id, o.isArchived]));
      for (const id of newVehicleIds) {
        if (!ownedMap.has(id)) throw new Error(`FORBIDDEN_VEHICLE:${id}`);
        if (ownedMap.get(id)) throw new Error(`ARCHIVED_VEHICLE:${id}`);
      }
    }

    // Resolve every binding to a (productId, campaignId).
    const resolved: ResolvedBinding[] = [];
    for (const b of body.bindings) {
      if (b.ignored) {
        resolved.push({
          campaignNameRaw: b.campaignNameRaw,
          platformCampaignId: b.platformCampaignId ?? null,
          campaignId: "",
          productId: "",
          productName: "",
          ignored: true,
        });
        continue;
      }
      const platformCampaignId = (b.platformCampaignId ?? "").trim();
      if (b.existingCampaignId) {
        const ex = existingMap.get(b.existingCampaignId)!;
        resolved.push({
          campaignNameRaw: b.campaignNameRaw,
          platformCampaignId,
          campaignId: ex.id,
          productId: ex.productId,
          productName: ex.productName,
          ignored: false,
        });
      } else if (b.newCampaign) {
        // Completeness guard: all three mapping fields must be present.
        // Incomplete bindings are silently skipped — not written to DB.
        if (!isCampaignComplete(b.newCampaign)) {
          skippedIncomplete++;
          resolved.push({
            campaignNameRaw: b.campaignNameRaw,
            platformCampaignId: b.platformCampaignId ?? null,
            campaignId: "",
            productId: "",
            productName: "",
            ignored: true,
          });
          continue;
        }
        const [created] = await tx
          .insert(campaignsTable)
          .values({
            clientId: body.clientId,
            productId: b.newCampaign.productId,
            objectiveId: b.newCampaign.objectiveId,
            vehicleId: b.newCampaign.vehicleId,
            name: b.newCampaign.name,
            platform: body.platform,
            platformCampaignId,
          })
          .onConflictDoUpdate({
            target: [campaignsTable.clientId, campaignsTable.platform, campaignsTable.platformCampaignId],
            set: {
              name: b.newCampaign.name,
              productId: b.newCampaign.productId,
              objectiveId: b.newCampaign.objectiveId,
              vehicleId: b.newCampaign.vehicleId,
              isArchived: false,
            },
          })
          .returning();
        resolved.push({
          campaignNameRaw: b.campaignNameRaw,
          platformCampaignId,
          campaignId: created.id,
          productId: created.productId,
          productName: productMap.get(created.productId) ?? "",
          ignored: false,
        });
      }
    }

    // Count actual campaign bindings that will be written (non-ignored resolved entries).
    const importedCampaigns = resolved.filter((r) => !r.ignored && r.campaignId).length;

    // Group records by productId to create one Import row per (product, week).
    const byProduct = new Map<string, { productId: string; productName: string; resolved: ResolvedBinding[] }>();
    for (const r of resolved) {
      if (r.ignored || !r.productId) continue;
      let g = byProduct.get(r.productId);
      if (!g) { g = { productId: r.productId, productName: r.productName, resolved: [] }; byProduct.set(r.productId, g); }
      g.resolved.push(r);
    }

    // Pre-flight conflict detection.
    if (!body.overwrite) {
      const conflicts: Conflict[] = [];
      for (const [, g] of byProduct) {
        const [week] = await tx.select().from(weeksTable).where(and(
          eq(weeksTable.productId, g.productId),
          eq(weeksTable.year, body.year),
          eq(weeksTable.isoWeek, body.isoWeek),
        ));
        if (!week) continue;
        const [existing] = await tx.select().from(importsTable).where(and(
          eq(importsTable.productId, g.productId),
          eq(importsTable.platform, body.platform as Platform),
          eq(importsTable.weekId, week.id),
        ));
        if (existing) conflicts.push({ productId: g.productId, productName: g.productName, existingImportId: existing.id });
      }
      if (conflicts.length > 0) return { conflict: true as const, conflicts };
    }

    // Map records to their resolved binding strictly by platformCampaignId.
    const bindingByExtId = new Map<string, ResolvedBinding>();
    for (const r of resolved) {
      if (r.ignored) continue;
      if (r.platformCampaignId) bindingByExtId.set(r.platformCampaignId, r);
    }

    const results: { productId: string; productName: string; importId: string; weekId: string; rowCount: number; overwritten: boolean }[] = [];

    for (const [, g] of byProduct) {
      // Ensure week (with backfill of intermediate weeks)
      let [week] = await tx.select().from(weeksTable).where(and(
        eq(weeksTable.productId, g.productId),
        eq(weeksTable.year, body.year),
        eq(weeksTable.isoWeek, body.isoWeek),
      ));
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
            (await tx.select({ y: weeksTable.year, w: weeksTable.isoWeek })
              .from(weeksTable).where(eq(weeksTable.productId, g.productId)))
              .map((r) => `${r.y}-${r.w}`),
          );
          let safety = 520;
          while (cursor.getTime() <= stop.getTime() && safety-- > 0) {
            const iso = getIsoWeek(cursor);
            const range = isoWeekRange(iso.year, iso.week);
            const k = `${iso.year}-${iso.week}`;
            if (!existingPairs.has(k)) {
              await tx.insert(weeksTable).values({
                productId: g.productId,
                isoWeek: iso.week,
                year: iso.year,
                weekStart: range.start,
                weekEnd: range.end,
                status: "pendente",
              }).onConflictDoNothing();
            }
            cursor.setUTCDate(cursor.getUTCDate() + 7);
          }
        }
        const [w2] = await tx.insert(weeksTable).values({
          productId: g.productId,
          isoWeek: body.isoWeek,
          year: body.year,
          weekStart: body.weekStart,
          weekEnd: body.weekEnd,
          status: "importada",
        }).returning();
        week = w2;
      } else if (week.status !== "importada") {
        await tx.update(weeksTable).set({ status: "importada", noDataReason: null }).where(eq(weeksTable.id, week.id));
      }

      // Replace any existing import for (product, platform, week)
      const [existingImport] = await tx.select().from(importsTable).where(and(
        eq(importsTable.productId, g.productId),
        eq(importsTable.platform, body.platform as Platform),
        eq(importsTable.weekId, week.id),
      ));
      let overwritten = false;
      if (existingImport) {
        await tx.delete(importsTable).where(eq(importsTable.id, existingImport.id));
        overwritten = true;
      }

      const [imp] = await tx.insert(importsTable).values({
        productId: g.productId,
        weekId: week.id,
        platform: body.platform as Platform,
        periodStart: body.periodStart,
        periodEnd: body.periodEnd,
        importedBy: req.user!.id,
        rowCount: 0,
      }).returning();

      // Build records for this product's bindings — match strictly by platform ID.
      const rowsForProduct = body.records.flatMap((r) => {
        if (!r.platformCampaignId) return [];
        const binding = bindingByExtId.get(r.platformCampaignId);
        if (!binding || binding.ignored) return [];
        if (binding.productId !== g.productId) return [];
        return [{
          importId: imp.id,
          campaignId: binding.campaignId,
          productId: g.productId,
          weekId: week!.id,
          platform: body.platform as Platform,
          platformCampaignId: r.platformCampaignId ?? null,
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
        }];
      });

      if (rowsForProduct.length > 0) {
        for (let i = 0; i < rowsForProduct.length; i += 500) {
          await tx.insert(recordsTable).values(rowsForProduct.slice(i, i + 500));
        }
      }
      await tx.update(importsTable).set({ rowCount: rowsForProduct.length }).where(eq(importsTable.id, imp.id));

      results.push({
        productId: g.productId,
        productName: g.productName,
        importId: imp.id,
        weekId: week.id,
        rowCount: rowsForProduct.length,
        overwritten,
      });
    }

    return { conflict: false as const, results, importedCampaigns };
  });

  if (result.conflict) { res.status(409).json(result); return; }
  res.json({ results: result.results, imported: result.importedCampaigns, skipped: skippedIncomplete });
});

router.use((err: unknown, _req: Request, res: Response, next: (e?: unknown) => void) => {
  if (err instanceof Error) {
    if (err.message.startsWith("FORBIDDEN_CAMPAIGN:")) {
      res.status(403).json({ error: "Forbidden", message: "Campanha vinculada não pertence ao cliente." });
      return;
    }
    if (err.message.startsWith("FORBIDDEN_PRODUCT:")) {
      res.status(403).json({ error: "Forbidden", message: "Produto vinculado não pertence ao cliente." });
      return;
    }
    if (err.message.startsWith("FORBIDDEN_OBJECTIVE:")) {
      res.status(403).json({ error: "Forbidden", message: "Objetivo vinculado não pertence à conta." });
      return;
    }
    if (err.message.startsWith("FORBIDDEN_VEHICLE:")) {
      res.status(403).json({ error: "Forbidden", message: "Veículo vinculado não pertence à conta." });
      return;
    }
    if (err.message.startsWith("ARCHIVED_OBJECTIVE:")) {
      res.status(400).json({ error: "BadRequest", message: "Objetivo arquivado não pode ser usado em novas campanhas. Reative-o em Configurações ou escolha outro." });
      return;
    }
    if (err.message.startsWith("ARCHIVED_VEHICLE:")) {
      res.status(400).json({ error: "BadRequest", message: "Veículo arquivado não pode ser usado em novas campanhas. Reative-o em Configurações ou escolha outro." });
      return;
    }
    if (err.message.startsWith("PLATFORM_MISMATCH:")) {
      res.status(400).json({ error: "BadRequest", message: "Plataforma da campanha existente difere da plataforma do CSV." });
      return;
    }
    if (err.message.startsWith("PLATFORM_ID_MISMATCH:")) {
      res.status(400).json({ error: "BadRequest", message: "ID nativo da campanha existente difere do ID enviado no binding. Recarregue a pré-visualização." });
      return;
    }
  }
  next(err);
});

export default router;
