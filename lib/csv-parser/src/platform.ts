import type { Platform } from "./types";

// Fingerprints based on header columns or known patterns
const META_HEADERS = ["nome da campanha", "campaign name", "valor usado (brl)", "amount spent (brl)", "alcance"];
const GOOGLE_HEADERS = ["campanha", "campaign", "custo", "cost", "impr.", "impressions"];
const TIKTOK_HEADERS = [
  "campaign name",
  "cost (brl)",
  "cpc (destination)",
  "ctr (destination)",
  "cost per result",
  "result rate",
  "deep funnel result",
  "conversion rate (cvr)",
];

function normalize(s: string): string {
  return s.toLowerCase().trim().replace(/\s+/g, " ");
}

export function detectPlatform(headers: string[], firstLines?: string[]): Platform | null {
  const h = headers.map(normalize);
  const hasHeader = (needle: string) => h.some((x) => x === needle || x.includes(needle));

  // Meta-specific markers (used to disambiguate against TikTok)
  const metaMarker =
    hasHeader("valor usado") || hasHeader("amount spent") || hasHeader("alcance") || hasHeader("reach");
  // Google-specific markers (used to disambiguate against TikTok)
  const googleMarker =
    h.includes("impr.") || h.some((x) => x === "custo") || hasHeader("campanha");

  // Strong TikTok signals — these headers do not appear in Meta/Google exports.
  // Headers shared with Meta (e.g. `cost per result`, `results`) require a
  // co-signal (`destination`/`result rate`/`currency`+`cost`) to win.
  const tiktokStrong =
    !metaMarker && !googleMarker && (
      hasHeader("cpc (destination)")
      || hasHeader("ctr (destination)")
      || hasHeader("clicks (destination)")
      || hasHeader("result rate")
      || hasHeader("deep funnel result")
      || hasHeader("conversion rate (cvr)")
      || (hasHeader("currency") && hasHeader("cost"))
    );

  if (tiktokStrong) return "tiktok";

  // Google often has a meta-line "Relatório semanal..." before headers
  if (firstLines) {
    const blob = firstLines.join("\n").toLowerCase();
    if (/\b(google ads|google_ads|adwords)\b/.test(blob)) return "google";
    if (/\btiktok\b/.test(blob)) return "tiktok";
    if (/\bmeta\b|\bfacebook\b|\binstagram\b/.test(blob)) return "meta";
  }

  let metaScore = 0, googleScore = 0, tiktokScore = 0;
  for (const header of h) {
    if (META_HEADERS.some(m => header.includes(m))) metaScore++;
    if (GOOGLE_HEADERS.some(m => header.includes(m))) googleScore++;
    if (TIKTOK_HEADERS.some(m => header.includes(m))) tiktokScore++;
  }

  // Heuristics
  if (metaMarker) return "meta";
  if (h.includes("impr.") || h.some(x => x === "custo")) return "google";
  if (h.some(x => x.includes("cost (brl)"))) return "tiktok";

  const max = Math.max(metaScore, googleScore, tiktokScore);
  if (max === 0) return null;
  if (max === metaScore) return "meta";
  if (max === googleScore) return "google";
  return "tiktok";
}

// Maps various header names to canonical fields per platform
export const FIELD_ALIASES: Record<Platform, Record<string, string[]>> = {
  meta: {
    platformCampaignId: [
      "id da campanha",
      "identificação da campanha",
      "identificacao da campanha",
      "campaign id",
    ],
    campaignName: ["nome da campanha", "campaign name"],
    status: ["veiculação", "delivery", "status da campanha", "campaign status"],
    spend: ["valor usado (brl)", "amount spent (brl)", "valor gasto"],
    impressions: ["impressões", "impressions"],
    clicks: ["cliques no link", "link clicks", "cliques (todos)", "clicks (all)"],
    ctr: ["ctr (todos) (%)", "ctr (all) (%)", "ctr (%)"],
    cpm: ["cpm (custo por 1.000 impressões) (brl)", "cpm (cost per 1,000 impressions) (brl)"],
    cpc: ["cpc (custo por clique no link) (brl)", "cpc (cost per link click) (brl)", "cpc (todos) (brl)"],
    conversions: ["resultados", "results", "conversões", "conversions"],
    costPerConversion: ["custo por resultado", "cost per result"],
    reach: ["alcance", "reach"],
    budget: ["orçamento", "budget", "orçamento da campanha"],
  },
  google: {
    platformCampaignId: [
      "id da campanha",
      "campaign id",
      "código da campanha",
      "codigo da campanha",
    ],
    campaignName: ["campanha", "campaign"],
    status: ["status da campanha", "campaign status", "status"],
    spend: ["custo", "cost"],
    impressions: ["impr.", "impressions"],
    clicks: ["cliques", "clicks"],
    ctr: ["ctr", "taxa de cliques"],
    cpm: ["cpm méd.", "avg. cpm"],
    cpc: ["cpc méd.", "avg. cpc"],
    conversions: ["conversões", "conversions"],
    costPerConversion: ["custo / conv.", "cost / conv."],
    reach: [],
    budget: ["orçamento", "budget"],
  },
  tiktok: {
    platformCampaignId: [
      "campaign id",
      "id da campanha",
      "campaign id (advertiser)",
    ],
    campaignName: ["campaign name", "nome da campanha"],
    status: ["status", "campaign status"],
    spend: ["cost (brl)", "custo (brl)", "cost", "custo"],
    impressions: ["impressions", "impressões"],
    clicks: ["clicks (destination)", "cliques (destino)", "clicks", "cliques"],
    ctr: ["ctr (destination) (%)", "ctr (destination)", "ctr (destino) (%)", "ctr (destino)", "ctr (%)", "ctr"],
    cpm: ["cpm (brl)", "cpm"],
    cpc: ["cpc (destination) (brl)", "cpc (destination)", "cpc (destino) (brl)", "cpc (destino)", "cpc (brl)", "cpc"],
    conversions: ["conversions", "conversões", "total conversions", "results", "resultados"],
    costPerConversion: [
      "cost per conversion (brl)",
      "cost per conversion",
      "custo por conversão (brl)",
      "custo por conversão",
      "cost per result",
      "custo por resultado",
    ],
    reach: ["reach", "alcance"],
    budget: ["budget (brl)", "orçamento (brl)", "budget", "orçamento"],
  },
};
