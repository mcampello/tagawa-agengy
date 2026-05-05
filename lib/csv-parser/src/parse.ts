import Papa from "papaparse";
import type { ParseResult, ParsedRecord, Platform } from "./types";
import { detectPlatform, FIELD_ALIASES } from "./platform";
import { parseDate, getIsoWeek, isoWeekRange } from "./isoweek";

function normalize(s: string): string {
  return s.toLowerCase().trim().replace(/\s+/g, " ");
}

function parseNumberBR(value: unknown): number | null {
  if (value == null) return null;
  let s = String(value).trim();
  if (!s || s === "-" || s === "—") return null;
  // Remove currency symbols, percentage, spaces
  s = s.replace(/[R$\s%]/g, "");

  const hasComma = s.includes(",");
  const hasDot = s.includes(".");

  if (hasComma && hasDot) {
    // Both separators present → rightmost wins as decimal separator.
    // BR: "1.234,56" → 1234.56;  US: "1,234.56" → 1234.56.
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (hasComma) {
    // Only comma. Distinguish "1,5" (decimal) from "126,593" (thousands).
    // Heuristic: a single comma with EXACTLY 3 digits after AND digits
    // before is a thousands separator (common in Google Ads CSVs that
    // mix BR decimals with US-style thousands).
    const parts = s.split(",");
    if (
      parts.length === 2
      && /^\d+$/.test(parts[0]!)
      && /^\d{3}$/.test(parts[1]!)
    ) {
      s = parts.join("");
    } else {
      // Multiple commas (e.g. "1,234,567") → treat all as thousands.
      // Otherwise (e.g. "1,5", "12,45") → treat comma as decimal.
      if (parts.length > 2) s = parts.join("");
      else s = s.replace(",", ".");
    }
  } else if (hasDot) {
    // Only dot. Distinguish "9.99" (decimal) from "1.234.567" (thousands).
    const parts = s.split(".");
    if (
      parts.length >= 3
      && parts.slice(1).every((p) => /^\d{3}$/.test(p))
      && /^\d+$/.test(parts[0]!)
    ) {
      s = parts.join("");
    }
    // Single dot: leave as-is (decimal).
  }

  const n = Number(s);
  return isNaN(n) ? null : n;
}

function findColumnValue(row: Record<string, string>, aliases: string[], headerMap: Map<string, string>): string | undefined {
  for (const alias of aliases) {
    const real = headerMap.get(alias);
    if (real != null && row[real] != null && row[real] !== "") return row[real];
  }
  return undefined;
}

function buildHeaderMap(headers: string[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const h of headers) {
    m.set(normalize(h), h);
  }
  return m;
}

function isAggregateRow(name: string): boolean {
  const n = normalize(name);
  return n === "total" || n === "totals" || n.startsWith("total ") || n.startsWith("totais") || n.startsWith("subtotal");
}

export interface ParseOptions {
  platformHint?: Platform;
}

function maybeDecodeUtf16(raw: string): string {
  if (!raw) return raw;
  // Already UTF-16 BOM as code points (frontend already decoded).
  if (raw.charCodeAt(0) === 0xfeff) return raw.slice(1);
  // Heuristic: text was decoded as UTF-8/Latin-1 from raw UTF-16 bytes.
  // - UTF-16 LE preserves ASCII characters interleaved with NUL bytes.
  // - First two bytes are the BOM (0xFF 0xFE for LE, 0xFE 0xFF for BE).
  const c0 = raw.charCodeAt(0);
  const c1 = raw.charCodeAt(1);
  const sample = raw.slice(0, 200);
  const nulCount = (sample.match(/\u0000/g) || []).length;
  const isLE = c0 === 0xff && c1 === 0xfe;
  const isBE = c0 === 0xfe && c1 === 0xff;
  if (!isLE && !isBE && nulCount < 20) return raw;
  try {
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i) & 0xff;
    const decoder = new TextDecoder(isBE ? "utf-16be" : "utf-16le");
    let decoded = decoder.decode(bytes);
    if (decoded.charCodeAt(0) === 0xfeff) decoded = decoded.slice(1);
    return decoded;
  } catch {
    return raw;
  }
}

export function parseCsv(rawText: string, options: ParseOptions = {}): ParseResult {
  const warnings: string[] = [];
  let text = maybeDecodeUtf16(rawText);

  // Strip Google preamble lines (often "Relatório...", "Datas...", "Filtros...")
  // until we hit a line with multiple commas (probable headers)
  const lines = text.split(/\r?\n/);
  let headerLineIdx = 0;
  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    const ln = lines[i];
    const commas = (ln.match(/,/g) || []).length;
    const tabs = (ln.match(/\t/g) || []).length;
    if (commas >= 3 || tabs >= 3) { headerLineIdx = i; break; }
  }
  const preambleLines = lines.slice(0, headerLineIdx);
  if (headerLineIdx > 0) text = lines.slice(headerLineIdx).join("\n");

  // Try comma first; fallback to tab
  let delim = ",";
  if (!text.split(/\r?\n/)[0].includes(",") && text.split(/\r?\n/)[0].includes("\t")) delim = "\t";

  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: "greedy",
    delimiter: delim,
    transformHeader: (h: string) => h.trim(),
  });

  const headers = parsed.meta.fields ?? [];
  const platform = options.platformHint ?? detectPlatform(headers, preambleLines);
  if (!platform) {
    return {
      platform: "meta",
      periodStart: null, periodEnd: null,
      isoWeek: null, year: null, weekStart: null, weekEnd: null,
      records: [], uniqueCampaigns: [],
      warnings: ["Não foi possível detectar a plataforma do CSV."],
    };
  }

  const aliases = FIELD_ALIASES[platform];
  const headerMap = buildHeaderMap(headers);

  const records: ParsedRecord[] = [];
  const uniqueCampaigns = new Set<string>();

  // Track period via per-row dates if present
  let minDate: Date | null = null;
  let maxDate: Date | null = null;
  const dateAliases = [
    "dia", "date", "data", "day",
    // Meta exports often carry per-row report period bounds:
    "início dos relatórios", "inicio dos relatorios", "reporting starts",
    "encerramento dos relatórios", "encerramento dos relatorios", "reporting ends",
  ];

  const nonBrlCurrencies = new Set<string>();
  for (const row of parsed.data) {
    if (!row) continue;
    const campaignNameRaw = (findColumnValue(row, aliases.campaignName, headerMap) ?? "").trim();
    if (!campaignNameRaw) continue;
    if (isAggregateRow(campaignNameRaw)) continue;

    if (platform === "tiktok") {
      const cur = findColumnValue(row, ["currency", "moeda"], headerMap);
      if (cur != null) {
        const c = cur.trim().toUpperCase();
        if (c && c !== "BRL" && c !== "-") nonBrlCurrencies.add(c);
      }
    }

    const dateVal = findColumnValue(row, dateAliases, headerMap);
    if (dateVal) {
      const d = parseDate(dateVal);
      if (d) {
        if (!minDate || d < minDate) minDate = d;
        if (!maxDate || d > maxDate) maxDate = d;
      }
    }

    uniqueCampaigns.add(campaignNameRaw);

    const platformCampaignId = (findColumnValue(row, aliases.platformCampaignId ?? [], headerMap) ?? "").trim() || null;

    const rec: ParsedRecord = {
      platformCampaignId,
      campaignNameRaw,
      status: (findColumnValue(row, aliases.status, headerMap) ?? null)?.trim() || null,
      spend: parseNumberBR(findColumnValue(row, aliases.spend, headerMap)) ?? 0,
      impressions: parseNumberBR(findColumnValue(row, aliases.impressions, headerMap)) ?? 0,
      clicks: parseNumberBR(findColumnValue(row, aliases.clicks, headerMap)) ?? 0,
      ctr: parseNumberBR(findColumnValue(row, aliases.ctr, headerMap)),
      cpm: parseNumberBR(findColumnValue(row, aliases.cpm, headerMap)),
      cpc: parseNumberBR(findColumnValue(row, aliases.cpc, headerMap)),
      conversions: parseNumberBR(findColumnValue(row, aliases.conversions, headerMap)) ?? 0,
      costPerConversion: parseNumberBR(findColumnValue(row, aliases.costPerConversion, headerMap)),
      reach: aliases.reach.length > 0 ? (parseNumberBR(findColumnValue(row, aliases.reach, headerMap)) ?? null) : null,
      budget: parseNumberBR(findColumnValue(row, aliases.budget, headerMap)),
    };
    records.push(rec);
  }

  if (nonBrlCurrencies.size > 0) {
    warnings.push(
      `Moeda diferente de BRL detectada (${Array.from(nonBrlCurrencies).join(", ")}). Os valores foram importados como estão.`,
    );
  }

  // Aggregate per-row records by native platformCampaignId when present, else
  // by campaignNameRaw. CSV exports often contain one row per day per campaign.
  let finalRecords = records;
  if (minDate && maxDate) {
    const byKey = new Map<string, ParsedRecord>();
    for (const r of records) {
      const key = r.platformCampaignId
        ? `id:${r.platformCampaignId}`
        : `name:${r.campaignNameRaw}`;
      const existing = byKey.get(key);
      if (!existing) { byKey.set(key, { ...r }); continue; }
      existing.spend += r.spend;
      existing.impressions += r.impressions;
      existing.clicks += r.clicks;
      existing.conversions += r.conversions;
      if (r.reach != null) existing.reach = (existing.reach ?? 0) + r.reach;
      if (r.budget != null) existing.budget = Math.max(existing.budget ?? 0, r.budget);
      existing.ctr = existing.impressions > 0 ? (existing.clicks / existing.impressions) * 100 : null;
      existing.cpm = existing.impressions > 0 ? (existing.spend / existing.impressions) * 1000 : null;
      existing.cpc = existing.clicks > 0 ? existing.spend / existing.clicks : null;
      existing.costPerConversion = existing.conversions > 0 ? existing.spend / existing.conversions : null;
    }
    finalRecords = Array.from(byKey.values());
  } else {
    // Single-day exports may still repeat a campaign across multiple ad sets.
    // When platformCampaignId is present we still aggregate by it so that a
    // single platform campaign appears once.
    const haveIds = records.some((r) => r.platformCampaignId);
    if (haveIds) {
      const byKey = new Map<string, ParsedRecord>();
      for (const r of records) {
        if (!r.platformCampaignId) { byKey.set(`name:${r.campaignNameRaw}::${byKey.size}`, { ...r }); continue; }
        const key = `id:${r.platformCampaignId}`;
        const existing = byKey.get(key);
        if (!existing) { byKey.set(key, { ...r }); continue; }
        existing.spend += r.spend;
        existing.impressions += r.impressions;
        existing.clicks += r.clicks;
        existing.conversions += r.conversions;
        if (r.reach != null) existing.reach = (existing.reach ?? 0) + r.reach;
        if (r.budget != null) existing.budget = Math.max(existing.budget ?? 0, r.budget);
        existing.ctr = existing.impressions > 0 ? (existing.clicks / existing.impressions) * 100 : null;
        existing.cpm = existing.impressions > 0 ? (existing.spend / existing.impressions) * 1000 : null;
        existing.cpc = existing.clicks > 0 ? existing.spend / existing.clicks : null;
        existing.costPerConversion = existing.conversions > 0 ? existing.spend / existing.conversions : null;
      }
      finalRecords = Array.from(byKey.values());
    }
  }

  // Surface a warning when CSV omits the platform campaign ID column —
  // matching falls back to campaign name which is fragile.
  const missingId = finalRecords.filter((r) => !r.platformCampaignId).length;
  if (missingId > 0) {
    warnings.push(
      `${missingId} campanha(s) sem ID nativo da plataforma — adicione a coluna "ID da campanha" / "Campaign ID" ao exportar para vinculação confiável.`,
    );
  }

  // Determine period: use date columns if present, else best guess from preamble
  let periodStart: string | null = null;
  let periodEnd: string | null = null;
  if (minDate && maxDate) {
    periodStart = minDate.toISOString().slice(0, 10);
    periodEnd = maxDate.toISOString().slice(0, 10);
  } else {
    // Try to find date range in preamble — supports numeric (DD/MM/YYYY,
    // YYYY-MM-DD) and Portuguese long-form ("24 de março de 2026").
    const blob = preambleLines.join("\n");
    const numericPattern = /\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}|\d{4}-\d{2}-\d{2}/;
    const ptPattern = /\d{1,2}\s+de\s+[A-Za-zçÇãÃáÁéÉíÍóÓúÚâÂêÊôÔ]+\s+de\s+\d{4}/i;
    const rangeAlt = `(${numericPattern.source}|${ptPattern.source})`;
    const rangeRegex = new RegExp(`${rangeAlt}(?:\\s*[-–—]\\s*|\\s+(?:a|até|ate)\\s+)${rangeAlt}`, "i");
    const m = blob.match(rangeRegex);
    if (m) {
      const a = parseDate(m[1]); const b = parseDate(m[2]);
      if (a && b) { periodStart = a.toISOString().slice(0, 10); periodEnd = b.toISOString().slice(0, 10); }
    }
  }

  let isoWeekVal: number | null = null;
  let year: number | null = null;
  let weekStart: string | null = null;
  let weekEnd: string | null = null;
  if (periodStart) {
    const d = new Date(periodStart + "T00:00:00Z");
    const { year: y, week } = getIsoWeek(d);
    isoWeekVal = week; year = y;
    const range = isoWeekRange(y, week);
    weekStart = range.start; weekEnd = range.end;
  } else {
    warnings.push("Período da semana não detectado — selecione manualmente.");
  }

  return {
    platform,
    periodStart, periodEnd,
    isoWeek: isoWeekVal, year, weekStart, weekEnd,
    records: finalRecords,
    uniqueCampaigns: Array.from(uniqueCampaigns),
    warnings,
  };
}
