import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseCsv } from "../src/parse";
import { detectPlatform } from "../src/platform";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, "fixtures", name);

describe("TikTok CSV import", () => {
  const tiktokBytes = readFileSync(fixture("tiktok-sample.csv"));

  it("decodes UTF-16 LE when text comes through pre-decoded (with BOM)", () => {
    const text = new TextDecoder("utf-16le").decode(tiktokBytes.subarray(2));
    const result = parseCsv(text);
    expect(result.platform).toBe("tiktok");
    expect(result.records.length).toBeGreaterThan(0);
    expect(result.records[0].campaignNameRaw).toContain("[TW][Social][Engajamento]");
    expect(result.records[0].spend).toBeCloseTo(1923.53, 2);
    expect(result.records[0].impressions).toBe(79269);
    expect(result.records[0].cpm).toBeCloseTo(24.27, 2);
    // No "ÿþ" garbage in campaign names
    expect(result.records[0].campaignNameRaw).not.toMatch(/[\u00ff\u00fe\uFEFF]/);
  });

  it("falls back to UTF-16 decoding when raw bytes arrive as latin1 string", () => {
    const raw = tiktokBytes.toString("latin1");
    const result = parseCsv(raw);
    expect(result.platform).toBe("tiktok");
    expect(result.records[0].spend).toBeCloseTo(1923.53, 2);
  });

  it("treats hyphen and 'R$ -' as zero/null without errors", () => {
    const text = new TextDecoder("utf-16le").decode(tiktokBytes.subarray(2));
    const result = parseCsv(text);
    // Row 1 has `R$ -` for clicks/cost-per-conversion → 0/null
    const r = result.records[0];
    expect(r.clicks).toBe(0);
    expect(r.costPerConversion === 0 || r.costPerConversion == null).toBe(true);
  });

  it("detects platform from headers without `(BRL)` suffix and Currency column", () => {
    const headers = [
      "Campaign name", "Cost", "CPC (destination)", "CPM", "Impressions",
      "Clicks (destination)", "CTR (destination)", "Conversions",
      "Cost per conversion", "Currency",
    ];
    expect(detectPlatform(headers)).toBe("tiktok");
  });

  it("does not flag BRL currency", () => {
    const text = new TextDecoder("utf-16le").decode(tiktokBytes.subarray(2));
    const result = parseCsv(text);
    expect(result.warnings.some((w) => /Moeda/i.test(w))).toBe(false);
  });

  it("warns when currency is not BRL", () => {
    const csv = [
      "Campaign name\tCost\tCPC (destination)\tCPM\tImpressions\tClicks (destination)\tCTR (destination)\tConversions\tCost per conversion\tCurrency",
      "Camp A\t100,00\t0,50\t10,00\t1000\t200\t20\t5\t20\tUSD",
    ].join("\n");
    const result = parseCsv(csv);
    expect(result.platform).toBe("tiktok");
    expect(result.warnings.some((w) => /Moeda.*USD/.test(w))).toBe(true);
  });
});

describe("Platform detection — non-regression", () => {
  it("detects Meta from canonical headers", () => {
    expect(detectPlatform(["Nome da campanha", "Veiculação", "Valor usado (BRL)", "Alcance", "Impressões"])).toBe("meta");
  });

  it("detects Meta (English) even when 'cost per result' is present", () => {
    expect(detectPlatform([
      "Campaign name", "Delivery", "Amount spent (BRL)", "Reach", "Impressions",
      "Link clicks", "Results", "Cost per result",
    ])).toBe("meta");
  });

  it("does not misclassify a Google CSV containing 'Cost' and 'Currency' as TikTok", () => {
    expect(detectPlatform([
      "Campanha", "Status da campanha", "Cost", "Currency", "Impr.", "Cliques", "CTR",
    ])).toBe("google");
  });

  it("detects Google from canonical headers", () => {
    expect(detectPlatform(["Campanha", "Status da campanha", "Custo", "Impr.", "Cliques", "CTR"])).toBe("google");
  });

  it("parses a minimal Meta CSV", () => {
    const csv = [
      "Nome da campanha,Veiculação,Valor usado (BRL),Impressões,Cliques no link,CTR (todos) (%),CPM (custo por 1.000 impressões) (BRL),CPC (custo por clique no link) (BRL),Resultados,Custo por resultado,Alcance",
      "Campanha X,ativo,\"1.234,56\",10000,500,5,12,2.5,20,61.73,8000",
    ].join("\n");
    const result = parseCsv(csv);
    expect(result.platform).toBe("meta");
    expect(result.records).toHaveLength(1);
    expect(result.records[0].spend).toBeCloseTo(1234.56, 2);
    expect(result.records[0].impressions).toBe(10000);
    expect(result.records[0].clicks).toBe(500);
    expect(result.records[0].reach).toBe(8000);
  });

  it("parses a minimal Google CSV (with preamble)", () => {
    const csv = [
      "Relatório de campanhas",
      "Datas: 23/03/2026 - 29/03/2026",
      "Campanha,Status da campanha,Custo,Impr.,Cliques,CTR,Conversões,Custo / conv.",
      "Campanha Y,ativo,\"2.500,00\",50000,1500,3,30,83.33",
    ].join("\n");
    const result = parseCsv(csv);
    expect(result.platform).toBe("google");
    expect(result.records).toHaveLength(1);
    expect(result.records[0].spend).toBeCloseTo(2500, 2);
    expect(result.records[0].impressions).toBe(50000);
  });
});

describe("Number parsing edge cases", () => {
  it("treats hyphen as null", () => {
    const csv = [
      "Campaign name\tCost\tCPC (destination)\tCPM\tImpressions\tClicks (destination)\tCTR (destination)\tConversions\tCost per conversion\tCurrency",
      "Camp\t-\t-\t-\t-\t-\t-\t-\tR$ -\tBRL",
    ].join("\n");
    const result = parseCsv(csv);
    expect(result.platform).toBe("tiktok");
    expect(result.records).toHaveLength(1);
    expect(result.records[0].spend).toBe(0);
    expect(result.records[0].impressions).toBe(0);
  });
});
