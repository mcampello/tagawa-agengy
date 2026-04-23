// Tagawa tag schema — extracts bracketed/braced tokens from campaign names.
// Categories per spec: rede, produto, formato, objetivo, modificador, status, versao
// Naming convention: tokens appear inside [ ], { } or | | — e.g. "Promo [meta][feed][conv][v3]"

export type TagCategory =
  | "rede"
  | "produto"
  | "formato"
  | "objetivo"
  | "modificador"
  | "status"
  | "versao";

export interface DetectedTag {
  category: TagCategory;
  value: string;
  normalizedValue: string;
}

interface CategoryRule {
  category: TagCategory;
  match: RegExp;
  value: string;
  normalizedValue: string;
}

const RULES: CategoryRule[] = [
  // rede (network/platform)
  { category: "rede", match: /^(meta|facebook|fb|ig|instagram)$/i, value: "Meta", normalizedValue: "meta" },
  { category: "rede", match: /^(google|gads|adwords|gg)$/i, value: "Google", normalizedValue: "google" },
  { category: "rede", match: /^(tiktok|tt|tk)$/i, value: "TikTok", normalizedValue: "tiktok" },

  // formato (creative/placement format)
  { category: "formato", match: /^(reels?)$/i, value: "Reels", normalizedValue: "reels" },
  { category: "formato", match: /^(stories|story|sty)$/i, value: "Stories", normalizedValue: "stories" },
  { category: "formato", match: /^(feed)$/i, value: "Feed", normalizedValue: "feed" },
  { category: "formato", match: /^(carrossel|carousel|carr)$/i, value: "Carrossel", normalizedValue: "carrossel" },
  { category: "formato", match: /^(video|v[ií]deo|vid)$/i, value: "Vídeo", normalizedValue: "video" },
  { category: "formato", match: /^(estatico|est[aá]tico|static|imagem|image|img)$/i, value: "Estático", normalizedValue: "estatico" },
  { category: "formato", match: /^(search|pesquisa|sn)$/i, value: "Pesquisa", normalizedValue: "pesquisa" },
  { category: "formato", match: /^(display|gdn)$/i, value: "Display", normalizedValue: "display" },
  { category: "formato", match: /^(pmax|performancemax)$/i, value: "Performance Max", normalizedValue: "pmax" },
  { category: "formato", match: /^(demandgen|demand[-_ ]?gen|dg)$/i, value: "Demand Gen", normalizedValue: "demandgen" },
  { category: "formato", match: /^(yt|youtube)$/i, value: "YouTube", normalizedValue: "youtube" },
  { category: "formato", match: /^(spark|sparkads)$/i, value: "Spark Ads", normalizedValue: "spark" },

  // objetivo (campaign objective)
  { category: "objetivo", match: /^(conv|conversao|conversão|conversion|purchase|compra)$/i, value: "Conversão", normalizedValue: "conversao" },
  { category: "objetivo", match: /^(traf|tráfego|trafego|traffic)$/i, value: "Tráfego", normalizedValue: "trafego" },
  { category: "objetivo", match: /^(awar|reconhecimento|alcance|reach|brand)$/i, value: "Reconhecimento", normalizedValue: "reconhecimento" },
  { category: "objetivo", match: /^(eng|engajamento|engagement)$/i, value: "Engajamento", normalizedValue: "engajamento" },
  { category: "objetivo", match: /^(lead|leads)$/i, value: "Leads", normalizedValue: "leads" },
  { category: "objetivo", match: /^(views?|vv|videoviews)$/i, value: "Views", normalizedValue: "views" },
  { category: "objetivo", match: /^(install|app|instalacao|instalação)$/i, value: "Instalação", normalizedValue: "instalacao" },

  // status (lifecycle)
  { category: "status", match: /^(teste|test|ab)$/i, value: "Teste", normalizedValue: "teste" },
  { category: "status", match: /^(escala|scale|escal)$/i, value: "Escala", normalizedValue: "escala" },
  { category: "status", match: /^(rmkt|remarketing|retargeting|retgt)$/i, value: "Remarketing", normalizedValue: "remarketing" },
  { category: "status", match: /^(prospec|prospect|prospec[cç]ao|prospecção)$/i, value: "Prospecção", normalizedValue: "prospeccao" },
  { category: "status", match: /^(pausa|pausada|paused|off)$/i, value: "Pausada", normalizedValue: "pausada" },
  { category: "status", match: /^(ativ|ativa|active|on)$/i, value: "Ativa", normalizedValue: "ativa" },

  // versao (creative iteration) — accepts v1, v.1, v-1, versao1, #2, etc.
  { category: "versao", match: /^v[\.\-]?\d{1,3}$/i, value: "", normalizedValue: "" },
  { category: "versao", match: /^vers[aã]o[\-\.]?\d{1,3}$/i, value: "", normalizedValue: "" },
  { category: "versao", match: /^#\d{1,3}$/i, value: "", normalizedValue: "" },
];

const TOKEN_PATTERN = /[\[\{\|]([^\[\]\{\}\|]+)[\]\}\|]/g;

function normalizeKey(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function classifyToken(rawToken: string): DetectedTag {
  const token = rawToken.trim();
  // tokens may carry a category prefix like "rede:meta" — respect it explicitly
  const colon = token.indexOf(":");
  let lhs = token;
  if (colon > -1) {
    const prefix = token.slice(0, colon).trim().toLowerCase();
    const value = token.slice(colon + 1).trim();
    const knownCats: TagCategory[] = ["rede", "produto", "formato", "objetivo", "modificador", "status", "versao"];
    if (knownCats.includes(prefix as TagCategory)) {
      return {
        category: prefix as TagCategory,
        value: value,
        normalizedValue: normalizeKey(value),
      };
    }
    lhs = value;
  }
  for (const rule of RULES) {
    if (rule.match.test(lhs)) {
      // For "versao" tokens like v3, versao-2 or #2, derive a canonical "V<n>" label.
      if (rule.category === "versao") {
        const num = lhs.match(/\d{1,3}/)?.[0] ?? "";
        if (num) {
          return { category: "versao", value: `V${num}`, normalizedValue: `v${num}` };
        }
      }
      const value = rule.value || lhs;
      const normalizedValue = rule.normalizedValue || normalizeKey(lhs);
      return { category: rule.category, value, normalizedValue };
    }
  }
  return { category: "modificador", value: lhs, normalizedValue: normalizeKey(lhs) };
}

export function extractTagsFromName(campaignName: string): DetectedTag[] {
  const found = new Map<string, DetectedTag>();
  let m: RegExpExecArray | null;
  TOKEN_PATTERN.lastIndex = 0;
  while ((m = TOKEN_PATTERN.exec(campaignName)) != null) {
    const inner = m[1];
    // a single bracket may contain multiple tokens separated by , ; or /
    // (whitespace is NOT a separator — multi-word tokens like
    //  "[São Caetano Gran Resort]" must be preserved as a single token).
    const parts = inner.split(/[,;\/]+/).map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const tag = classifyToken(part);
      if (!tag.normalizedValue) continue;
      const key = `${tag.category}:${tag.normalizedValue}`;
      if (!found.has(key)) found.set(key, tag);
    }
  }
  return Array.from(found.values());
}
