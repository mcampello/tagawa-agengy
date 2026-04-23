// Token normalization tables for tagging campaigns from name fragments.
// Categories: objective, audience, creative, funnel, format, region, product

export interface TokenRule {
  pattern: RegExp;
  category: "objective" | "audience" | "creative" | "funnel" | "format" | "region" | "product";
  value: string;
  normalizedValue: string;
}

export const TOKEN_RULES: TokenRule[] = [
  // Objective
  { pattern: /\b(conv|conversion|conversao|conversões|conversao)\b/i, category: "objective", value: "Conversão", normalizedValue: "conversao" },
  { pattern: /\b(traffic|trafego|tráfego)\b/i, category: "objective", value: "Tráfego", normalizedValue: "trafego" },
  { pattern: /\b(awareness|reconhecimento|alcance|reach)\b/i, category: "objective", value: "Reconhecimento", normalizedValue: "reconhecimento" },
  { pattern: /\b(engajamento|engagement)\b/i, category: "objective", value: "Engajamento", normalizedValue: "engajamento" },
  { pattern: /\b(lead|leads)\b/i, category: "objective", value: "Leads", normalizedValue: "leads" },
  { pattern: /\b(view|vv|video views|vis-vid)\b/i, category: "objective", value: "Views", normalizedValue: "views" },

  // Funnel
  { pattern: /\b(top|tofu|topo)\b/i, category: "funnel", value: "Topo", normalizedValue: "topo" },
  { pattern: /\b(mid|mofu|meio)\b/i, category: "funnel", value: "Meio", normalizedValue: "meio" },
  { pattern: /\b(bof|bofu|fundo|bottom)\b/i, category: "funnel", value: "Fundo", normalizedValue: "fundo" },
  { pattern: /\b(rmkt|remarketing|retargeting)\b/i, category: "funnel", value: "Remarketing", normalizedValue: "remarketing" },
  { pattern: /\b(prospec|prospect|prospecção|prospeccao)\b/i, category: "funnel", value: "Prospecção", normalizedValue: "prospeccao" },

  // Audience
  { pattern: /\b(lal|lookalike|semelhante)\b/i, category: "audience", value: "Lookalike", normalizedValue: "lookalike" },
  { pattern: /\b(int|interest|interesse)\b/i, category: "audience", value: "Interesse", normalizedValue: "interesse" },
  { pattern: /\b(broad|abert|aberto|ampla)\b/i, category: "audience", value: "Aberto", normalizedValue: "aberto" },
  { pattern: /\b(cust|custom|personalizado)\b/i, category: "audience", value: "Personalizado", normalizedValue: "personalizado" },

  // Format
  { pattern: /\b(reels)\b/i, category: "format", value: "Reels", normalizedValue: "reels" },
  { pattern: /\b(stories|story)\b/i, category: "format", value: "Stories", normalizedValue: "stories" },
  { pattern: /\b(feed)\b/i, category: "format", value: "Feed", normalizedValue: "feed" },
  { pattern: /\b(carousel|carrossel)\b/i, category: "format", value: "Carrossel", normalizedValue: "carrossel" },
  { pattern: /\b(video|vídeo)\b/i, category: "format", value: "Vídeo", normalizedValue: "video" },
  { pattern: /\b(static|estatico|estático|imagem|image)\b/i, category: "format", value: "Estático", normalizedValue: "estatico" },
  { pattern: /\b(search|pesquisa|sn)\b/i, category: "format", value: "Pesquisa", normalizedValue: "pesquisa" },
  { pattern: /\b(display|gdn)\b/i, category: "format", value: "Display", normalizedValue: "display" },
  { pattern: /\b(pmax|performance max)\b/i, category: "format", value: "Performance Max", normalizedValue: "pmax" },
  { pattern: /\b(yt|youtube)\b/i, category: "format", value: "YouTube", normalizedValue: "youtube" },

  // Region
  { pattern: /\b(sp|sao paulo|são paulo)\b/i, category: "region", value: "São Paulo", normalizedValue: "sp" },
  { pattern: /\b(rj|rio de janeiro)\b/i, category: "region", value: "Rio de Janeiro", normalizedValue: "rj" },
  { pattern: /\b(mg|minas gerais|belo horizonte)\b/i, category: "region", value: "Minas Gerais", normalizedValue: "mg" },
  { pattern: /\b(brasil|br|nacional)\b/i, category: "region", value: "Brasil", normalizedValue: "br" },
  { pattern: /\b(sul|nordeste|norte|centro)\b/i, category: "region", value: "Regional", normalizedValue: "regional" },
];

export interface DetectedTag {
  category: TokenRule["category"];
  value: string;
  normalizedValue: string;
}

export function extractTagsFromName(campaignName: string): DetectedTag[] {
  const found = new Map<string, DetectedTag>();
  // Replace separators with spaces to ease regex matching
  const norm = campaignName.replace(/[_|\-\/]/g, " ");
  for (const rule of TOKEN_RULES) {
    if (rule.pattern.test(norm)) {
      const key = `${rule.category}:${rule.normalizedValue}`;
      if (!found.has(key)) {
        found.set(key, { category: rule.category, value: rule.value, normalizedValue: rule.normalizedValue });
      }
    }
  }
  return Array.from(found.values());
}
