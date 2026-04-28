import { useState, useMemo, useRef, useCallback, useEffect } from "react";
import { useRoute, Link, useLocation } from "wouter";
import {
  useListClients,
  previewImport,
  confirmImport,
  ApiError,
} from "@workspace/api-client-react";
import type {
  PreviewImportResponse,
  PreviewImportCampaign,
  ConfirmImportCampaign,
  Platform,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loader2, ArrowLeft, Upload, ChevronRight, ChevronDown, Tag } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const PLATFORMS: Platform[] = ["google", "meta", "tiktok"];

function clientIsoWeekRange(year: number, week: number): { start: string; end: string } {
  const simple = new Date(Date.UTC(year, 0, 1 + (week - 1) * 7));
  const dow = simple.getUTCDay();
  const monday = new Date(simple);
  if (dow <= 4) monday.setUTCDate(simple.getUTCDate() - simple.getUTCDay() + 1);
  else monday.setUTCDate(simple.getUTCDate() + 8 - simple.getUTCDay());
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return {
    start: monday.toISOString().slice(0, 10),
    end: sunday.toISOString().slice(0, 10),
  };
}

function getIsoWeekFromDate(d: Date): { year: number; week: number } {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((x.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { year: x.getUTCFullYear(), week };
}

function monthWeekToIso(year: number, month: number, weekOfMonth: number): {
  isoWeek: number; isoYear: number; weekStart: string; weekEnd: string;
} {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dayInMonth = Math.min((weekOfMonth - 1) * 7 + 4, lastDay);
  const ref = new Date(Date.UTC(year, month - 1, dayInMonth));
  const { year: isoYear, week: isoWeek } = getIsoWeekFromDate(ref);
  const range = clientIsoWeekRange(isoYear, isoWeek);
  return { isoWeek, isoYear, weekStart: range.start, weekEnd: range.end };
}

const MONTHS_PT = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function fmtNumber(n: number) {
  return n.toLocaleString("pt-BR");
}

// ---- State types ----
type ProductPick = { mode: "existing"; id: string } | { mode: "new"; name: string } | { mode: "ignore" };
type CategoryPick = { mode: "existing"; id: string } | { mode: "new"; name: string };

// Each unique token tracks its assigned category plus, when there was a
// high-confidence existing tag match (≥ 0.85), the existing tag's ID so
// the confirm payload can point directly to it instead of going through
// name-based deduplication.
type TokenEntry = {
  category: CategoryPick;
  existingTagId: string | null; // null = create new tag by rawValue
};
type TokenCatMap = Record<string, TokenEntry>; // key = rawValue

type CampaignState = { product: ProductPick };

function deriveInitialCampaign(c: PreviewImportCampaign): CampaignState {
  const product: ProductPick = c.ignoredByDefault
    ? { mode: "ignore" }
    : c.productSuggestions.length > 0 && c.productSuggestions[0].similarity >= 0.85
    ? { mode: "existing", id: c.productSuggestions[0].id }
    : {
        mode: "new",
        // Prefer any suggestion label (even below auto-confirm threshold), then
        // the longest bracketed token (product names are longer than TW / RMKT /
        // Lead Form), falling back to the raw campaign name.
        name:
          c.productSuggestions[0]?.label ??
          (c.tokens.length > 0
            ? c.tokens.reduce((a, b) =>
                a.rawValue.length >= b.rawValue.length ? a : b,
              ).rawValue
            : c.campaignNameRaw),
      };
  return { product };
}

function deriveInitialTokenMap(preview: PreviewImportResponse): TokenCatMap {
  const map: TokenCatMap = {};
  for (const c of preview.campaigns) {
    for (const t of c.tokens) {
      if (t.rawValue in map) continue;
      // High-confidence existing tag match (≥ 0.85) — we know this token from
      // a previous import. Reuse the tag ID directly and carry its category.
      const topTag = t.tagSuggestions[0];
      const recognized = !!topTag && topTag.similarity >= 0.85 && !!t.suggestedCategoryId;
      let category: CategoryPick;
      if (t.suggestedCategoryId) {
        category = { mode: "existing", id: t.suggestedCategoryId };
      } else if (t.suggestedCategoryName) {
        category = { mode: "new", name: t.suggestedCategoryName };
      } else {
        category = { mode: "new", name: "Outros" };
      }
      map[t.rawValue] = {
        category,
        existingTagId: recognized ? topTag.id : null,
      };
    }
  }
  return map;
}

export default function ClientImport() {
  const [, params] = useRoute("/clientes/:clientId/importar");
  const clientId = params?.clientId ?? "";
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { data: clients } = useListClients();
  const client = useMemo(() => clients?.find((c) => c.id === clientId), [clients, clientId]);

  const [platform, setPlatform] = useState<Platform>("google");
  const [csvText, setCsvText] = useState<string>("");
  const [csvFileName, setCsvFileName] = useState<string>("");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [reviewSubStep, setReviewSubStep] = useState<"products" | "tags" | "summary">("products");
  const [productCursor, setProductCursor] = useState(0);
  const [tokenCursor, setTokenCursor] = useState(0);
  // groupKey → targetGroupKey when the user merges duplicates within this import.
  const [mergedInto, setMergedInto] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<PreviewImportResponse | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [conflicts, setConflicts] = useState<{ productId: string; productName: string; existingImportId: string }[]>([]);
  const [campaignState, setCampaignState] = useState<CampaignState[]>([]);
  const [tokenCatMap, setTokenCatMap] = useState<TokenCatMap>({});
  const [showIgnored, setShowIgnored] = useState(false);
  const [manualMonth, setManualMonth] = useState<string>("");
  const [manualMonthWeek, setManualMonthWeek] = useState<string>("");
  const [manualYear, setManualYear] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setCsvFileName(f.name);
    const reader = new FileReader();
    reader.onload = () => {
      const buf = reader.result as ArrayBuffer | null;
      if (!buf) { setCsvText(""); return; }
      const view = new Uint8Array(buf);
      let encoding = "utf-8";
      let offset = 0;
      if (view.length >= 2 && view[0] === 0xff && view[1] === 0xfe) {
        encoding = "utf-16le"; offset = 2;
      } else if (view.length >= 2 && view[0] === 0xfe && view[1] === 0xff) {
        encoding = "utf-16be"; offset = 2;
      } else if (view.length >= 3 && view[0] === 0xef && view[1] === 0xbb && view[2] === 0xbf) {
        offset = 3;
      }
      try {
        const decoder = new TextDecoder(encoding, { fatal: false });
        setCsvText(decoder.decode(view.subarray(offset)));
      } catch {
        setCsvText(new TextDecoder("utf-8").decode(view.subarray(offset)));
      }
    };
    reader.readAsArrayBuffer(f);
  };

  const handlePreview = async () => {
    if (!csvText) return;
    setPreviewing(true);
    try {
      const res = await previewImport({ clientId, platform, csvText });
      setPreview(res);
      // Sync UI platform with the platform actually detected by the parser, so
      // confirm uses the correct value (e.g. user kept "google" but uploaded a
      // TikTok file detected via headers/BOM).
      if (res.platform && res.platform !== platform) setPlatform(res.platform as Platform);
      const visibleCount = res.campaigns.filter((c) => !c.ignoredByDefault).length;
      setShowIgnored(visibleCount === 0 && res.campaigns.length > 0);
      setCampaignState(res.campaigns.map((c) => deriveInitialCampaign(c)));
      setTokenCatMap(deriveInitialTokenMap(res));
      setMergedInto({});
      setProductCursor(0);
      setTokenCursor(0);
      setReviewSubStep("products");
      setStep(2);
      if (res.warnings.length > 0) {
        toast({ title: "CSV processado com avisos", description: res.warnings.join(" · ") });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Falha ao processar CSV";
      toast({ title: "Erro", description: msg, variant: "destructive" });
    } finally {
      setPreviewing(false);
    }
  };

  const updateCampaign = useCallback((idx: number, patch: Partial<CampaignState>) => {
    setCampaignState((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  }, []);

  const updateTokenCat = useCallback((rawValue: string, cat: CategoryPick) => {
    // When the user manually changes the category, clear existingTagId — the
    // tag is being re-categorised so we let ensureTag create/find it by name.
    setTokenCatMap((prev) => ({ ...prev, [rawValue]: { category: cat, existingTagId: null } }));
  }, []);

  // Rename a "new" category in place: any other tag entries currently pointing
  // at the same normalized name get renamed too, so users don't end up with
  // multiple disconnected new-category entries that just happen to share a
  // name. The active tag (`rawValue`) is always written, even when the old
  // name was empty (i.e. the input was blank).
  const renameNewCategory = useCallback((rawValue: string, oldName: string, newName: string) => {
    const oldKey = normalizeProductKey(oldName);
    setTokenCatMap((prev) => {
      const next: TokenCatMap = { ...prev };
      for (const [k, entry] of Object.entries(prev)) {
        if (k === rawValue) continue;
        if (entry.category.mode === "new" && oldKey !== "" && normalizeProductKey(entry.category.name) === oldKey) {
          next[k] = { ...entry, category: { mode: "new", name: newName } };
        }
      }
      const cur = prev[rawValue];
      next[rawValue] = {
        category: { mode: "new", name: newName },
        existingTagId: cur?.existingTagId ?? null,
      };
      return next;
    });
  }, []);

  const buildPayload = (overwrite: boolean) => {
    if (!preview) throw new Error("Pré-visualização indisponível.");
    let isoWeek: number;
    let year: number;
    let weekStart: string;
    let weekEnd: string;
    let periodStart: string;
    let periodEnd: string;
    if (preview.isoWeek != null && preview.year != null && preview.weekStart && preview.weekEnd && preview.periodStart && preview.periodEnd) {
      isoWeek = preview.isoWeek;
      year = preview.year;
      weekStart = preview.weekStart;
      weekEnd = preview.weekEnd;
      periodStart = preview.periodStart;
      periodEnd = preview.periodEnd;
    } else {
      const mNum = parseInt(manualMonth, 10);
      const wNum = parseInt(manualMonthWeek, 10);
      const yNum = parseInt(manualYear, 10);
      if (
        !Number.isInteger(mNum) || mNum < 1 || mNum > 12
        || !Number.isInteger(wNum) || wNum < 1 || wNum > 5
        || !Number.isInteger(yNum) || yNum < 2000 || yNum > 2100
      ) {
        throw new Error("Selecione o mês, a semana (1–5) e o ano para prosseguir.");
      }
      const r = monthWeekToIso(yNum, mNum, wNum);
      isoWeek = r.isoWeek;
      year = r.isoYear;
      weekStart = r.weekStart;
      weekEnd = r.weekEnd;
      periodStart = preview.periodStart ?? r.weekStart;
      periodEnd = preview.periodEnd ?? r.weekEnd;
    }
    const chosenProductNames = collectChosenProductNames(campaignState, preview);
    const campaigns: ConfirmImportCampaign[] = [];
    preview.campaigns.forEach((c, i) => {
      const cs = campaignState[i];
      if (!cs || cs.product.mode === "ignore") return;
      const product = cs.product.mode === "existing"
        ? { existingId: cs.product.id, newName: null }
        : { existingId: null, newName: cs.product.name };
      // Drop tokens that match a chosen product name — they're already
      // qualified as the product itself, no need to also create a tag.
      const tags = c.tokens
        .filter((t) => !chosenProductNames.has(normalizeProductKey(t.rawValue)))
        .map((t) => {
        const entry = tokenCatMap[t.rawValue] ?? { category: { mode: "new" as const, name: "Outros" }, existingTagId: null };
        const catPick = entry.category;
        return {
          rawValue: t.rawValue,
          category: catPick.mode === "existing"
            ? { existingId: catPick.id, newName: null }
            : { existingId: null, newName: catPick.name },
          // If recognised from a previous import, point to the exact tag record.
          // Otherwise let the server upsert by (clientId, categoryId, normalizedValue).
          tag: entry.existingTagId
            ? { existingId: entry.existingTagId, newName: null }
            : { existingId: null, newName: t.rawValue },
        };
      });
      campaigns.push({ campaignNameRaw: c.campaignNameRaw, product, metrics: c.metrics, tags });
    });
    return { clientId, platform, isoWeek, year, weekStart, weekEnd, periodStart, periodEnd, overwrite, campaigns };
  };

  const submitConfirm = async (overwrite: boolean) => {
    if (!preview) return;
    setConfirming(true);
    try {
      const payload = buildPayload(overwrite);
      if (payload.campaigns.length === 0) {
        const allZero = preview.campaigns.length > 0 && preview.campaigns.every((c) => c.ignoredByDefault);
        toast({
          title: "Nada para importar",
          description: allZero
            ? "Todas as campanhas vieram com gasto zero. Abra a seção \"Ignoradas\" e clique em \"Reincluir\" nas que quiser importar."
            : "Todas as campanhas estão marcadas como ignoradas. Selecione um produto para pelo menos uma.",
          variant: "destructive",
        });
        setConfirming(false);
        return;
      }
      const res = await confirmImport(payload);
      toast({
        title: "Importação concluída",
        description: `${res.results.length} importação(ões) registrada(s).`,
      });
      navigate(`/clientes/${clientId}/produtos`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const data = err.data as { conflicts?: { productId: string; productName: string; existingImportId: string }[] } | null;
        if (data?.conflicts && data.conflicts.length > 0) {
          setConflicts(data.conflicts);
          setStep(3);
          setConfirming(false);
          return;
        }
      }
      const msg = err instanceof Error ? err.message : String(err);
      toast({ title: "Erro ao confirmar", description: msg, variant: "destructive" });
    } finally {
      setConfirming(false);
    }
  };

  if (!clients) {
    return <div className="flex py-12 justify-center"><Loader2 className="w-6 h-6 animate-spin text-[var(--tg-red)]" /></div>;
  }
  if (!client) {
    return (
      <div className="space-y-4">
        <p className="text-[var(--fg-3)]">Cliente não encontrado.</p>
        <Button asChild variant="outline"><Link href="/clientes">Voltar</Link></Button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex items-start justify-between gap-4">
        <div>
          <Button variant="ghost" size="sm" asChild className="text-[var(--fg-3)] mb-2 -ml-2">
            <Link href="/clientes"><ArrowLeft className="w-3.5 h-3.5 mr-1" />Clientes</Link>
          </Button>
          <h1 className="h1">Importar relatório</h1>
          <p className="lead mt-1">
            {client.name} · <span className="text-[var(--fg-3)]">{platform === "google" ? "Google Ads" : platform === "tiktok" ? "TikTok Ads" : "Meta Ads"}</span>
          </p>
        </div>
        <nav className="flex items-center gap-1.5 text-sm mt-1">
          {(["Upload", "Revisar", "Confirmar"] as const).map((label, i) => {
            const n = (i + 1) as 1 | 2 | 3;
            const active = step === n;
            const done = step > n;
            return (
              <span key={n} className="flex items-center gap-1.5">
                {i > 0 && <ChevronRight className="w-3.5 h-3.5 text-[var(--fg-4)]" />}
                <span className={
                  active ? "text-[var(--tg-red)] font-semibold" :
                  done ? "text-[var(--fg-3)]" : "text-[var(--fg-4)]"
                }>
                  {n}. {label}
                </span>
              </span>
            );
          })}
        </nav>
      </header>

      {/* ── Step 1: Upload ── */}
      {step === 1 && (
        <section className="space-y-6 max-w-lg">
          <div className="space-y-2">
            <label className="eyebrow text-[var(--fg-3)]">Plataforma</label>
            <Select value={platform} onValueChange={(v) => setPlatform(v as Platform)}>
              <SelectTrigger className="bg-[var(--bg-2)] border-[var(--stroke-1)]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PLATFORMS.map((p) => (
                  <SelectItem key={p} value={p}>{p === "google" ? "Google Ads" : p === "tiktok" ? "TikTok Ads" : "Meta Ads"}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <label className="eyebrow text-[var(--fg-3)]">Arquivo CSV</label>
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-[var(--stroke-1)] rounded-lg p-8 text-center cursor-pointer hover:border-[var(--tg-red)] hover:bg-[var(--bg-2)] transition-colors"
            >
              <Upload className="w-6 h-6 mx-auto mb-2 text-[var(--fg-4)]" />
              {csvFileName
                ? <p className="text-sm font-medium text-[var(--fg-1)]">{csvFileName}</p>
                : <p className="text-sm text-[var(--fg-3)]">Clique para selecionar o CSV exportado da plataforma</p>
              }
              <p className="text-xs text-[var(--fg-4)] mt-1">O período da semana é detectado automaticamente pelas datas do arquivo.</p>
            </div>
            <input ref={fileInputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={onFileChange} />
          </div>

          <Button onClick={handlePreview} disabled={!csvText || previewing} className="gap-2 w-full sm:w-auto">
            {previewing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Analisar arquivo
          </Button>
        </section>
      )}

      {/* ── Step 2: Review ── */}
      {step === 2 && preview && (
        <section className="space-y-6">
          {/* Period info / manual override */}
          {preview.isoWeek != null && preview.year != null ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-xs">
                {MONTHS_PT[(new Date(preview.weekStart + "T12:00:00Z")).getUTCMonth()] ?? ""}
                {" · semana ISO "}{preview.isoWeek}/{preview.year}
              </Badge>
              <Badge variant="outline" className="text-xs tabular-nums">
                {preview.weekStart} → {preview.weekEnd}
              </Badge>
              <Badge variant="outline" className="text-xs">{preview.campaigns.length} campanha(s)</Badge>
              {preview.warnings.length > 0 && (
                <Badge variant="outline" className="text-xs border-[var(--tg-accent-gold)] text-[var(--tg-accent-gold)]">
                  {preview.warnings.length} aviso(s)
                </Badge>
              )}
            </div>
          ) : (
            <div className="border border-[var(--tg-accent-gold)] rounded-lg bg-[var(--bg-2)] p-4 space-y-4">
              <div>
                <p className="text-sm font-medium text-[var(--fg-1)]">Período não detectado</p>
                <p className="text-xs text-[var(--fg-4)] mt-0.5">
                  O arquivo não contém datas reconhecíveis. Selecione o período manualmente.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-[var(--fg-3)]">Mês</label>
                  <Select value={manualMonth} onValueChange={setManualMonth}>
                    <SelectTrigger className="w-36"><SelectValue placeholder="Mês" /></SelectTrigger>
                    <SelectContent>
                      {MONTHS_PT.map((name, i) => (
                        <SelectItem key={i} value={String(i + 1)}>{name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-[var(--fg-3)]">Semana do mês</label>
                  <Select value={manualMonthWeek} onValueChange={setManualMonthWeek}>
                    <SelectTrigger className="w-36"><SelectValue placeholder="Semana" /></SelectTrigger>
                    <SelectContent>
                      {["1ª semana", "2ª semana", "3ª semana", "4ª semana", "5ª semana"].map((label, i) => (
                        <SelectItem key={i} value={String(i + 1)}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-[var(--fg-3)]">Ano</label>
                  <Input
                    type="number" min={2000} max={2100}
                    value={manualYear} onChange={(e) => setManualYear(e.target.value)}
                    className="w-24"
                  />
                </div>
                {(() => {
                  const m = parseInt(manualMonth, 10);
                  const w = parseInt(manualMonthWeek, 10);
                  const y = parseInt(manualYear, 10);
                  if (Number.isInteger(m) && m >= 1 && m <= 12 && Number.isInteger(w) && w >= 1 && w <= 5 && Number.isInteger(y) && y >= 2000) {
                    const r = monthWeekToIso(y, m, w);
                    return (
                      <div className="text-xs text-[var(--fg-3)] pb-2">
                        Período calculado:{" "}
                        <span className="tabular-nums font-medium">{r.weekStart} → {r.weekEnd}</span>
                      </div>
                    );
                  }
                  return null;
                })()}
              </div>
            </div>
          )}

          {/* Wizard substep — products / tags / summary */}
          <ReviewWizard
            preview={preview}
            campaignState={campaignState}
            tokenCatMap={tokenCatMap}
            mergedInto={mergedInto}
            setMergedInto={setMergedInto}
            setCampaignState={setCampaignState}
            updateCampaign={updateCampaign}
            updateTokenCat={updateTokenCat}
            renameNewCategory={renameNewCategory}
            subStep={reviewSubStep}
            setSubStep={setReviewSubStep}
            productCursor={productCursor}
            setProductCursor={setProductCursor}
            tokenCursor={tokenCursor}
            setTokenCursor={setTokenCursor}
            showIgnored={showIgnored}
            setShowIgnored={setShowIgnored}
            confirming={confirming}
            onBack={() => setStep(1)}
            onConfirm={() => submitConfirm(false)}
          />
        </section>
      )}

      {/* ── Step 3: Conflict ── */}
      {step === 3 && conflicts.length > 0 && (
        <section className="space-y-4 max-w-lg">
          <div className="border border-[var(--tg-accent-gold)] bg-[var(--bg-2)] rounded-lg p-5">
            <h2 className="font-serif text-lg mb-1">Importação já existe</h2>
            <p className="text-sm text-[var(--fg-3)] mb-4">
              Os produtos abaixo já têm dados para esta semana / plataforma:
            </p>
            <ul className="space-y-1">
              {conflicts.map((c) => (
                <li key={c.productId} className="text-sm flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--tg-accent-gold)] flex-shrink-0" />
                  {c.productName}
                </li>
              ))}
            </ul>
          </div>
          <p className="text-sm text-[var(--fg-3)]">Deseja sobrescrever os dados existentes?</p>
          <div className="flex items-center gap-3">
            <Button variant="outline" onClick={() => { setStep(2); setConflicts([]); }}>Cancelar</Button>
            <Button onClick={() => submitConfirm(true)} disabled={confirming} className="gap-2">
              {confirming ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              Sobrescrever e importar
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

// ─── Product picker ─────────────────────────────────────────────────────────

function ProductPicker({
  state, existingProducts, suggestions, onChange,
}: {
  state: ProductPick;
  existingProducts: { id: string; name: string }[];
  suggestions: { id: string; label: string; similarity: number }[];
  onChange: (p: ProductPick) => void;
}) {
  const value =
    state.mode === "ignore" ? "__ignore__" :
    state.mode === "existing" ? `e:${state.id}` : "__new__";
  const newName = state.mode === "new" ? state.name : "";

  return (
    <div className="space-y-1.5">
      <Select
        value={value}
        onValueChange={(v) => {
          if (v === "__ignore__") onChange({ mode: "ignore" });
          else if (v === "__new__") onChange({ mode: "new", name: newName || "" });
          else onChange({ mode: "existing", id: v.slice(2) });
        }}
      >
        <SelectTrigger className="bg-[var(--bg-1)] border-[var(--stroke-1)] h-8 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__ignore__">Ignorar</SelectItem>
          <SelectItem value="__new__">+ Criar novo produto</SelectItem>
          {suggestions.length > 0 && (
            <>
              <div className="px-2 py-1 text-[10px] text-[var(--fg-4)] uppercase tracking-wider">Sugestões</div>
              {suggestions.map((s) => (
                <SelectItem key={s.id} value={`e:${s.id}`}>
                  {s.label}
                  <span className="ml-1 text-[var(--fg-4)]">({Math.round(s.similarity * 100)}%)</span>
                </SelectItem>
              ))}
            </>
          )}
          {existingProducts.length > 0 && (
            <>
              <div className="px-2 py-1 text-[10px] text-[var(--fg-4)] uppercase tracking-wider">Todos os produtos</div>
              {existingProducts.map((p) => (
                <SelectItem key={p.id} value={`e:${p.id}`}>{p.name}</SelectItem>
              ))}
            </>
          )}
        </SelectContent>
      </Select>
      {/* Reserve the input row even when not in "new" mode so the layout
          doesn't jump when the analyst toggles between options. */}
      <div className={state.mode === "new" ? "" : "invisible"} aria-hidden={state.mode !== "new"}>
        <Input
          value={state.mode === "new" ? state.name : ""}
          onChange={(e) => onChange({ mode: "new", name: e.target.value })}
          placeholder="Nome do novo produto"
          tabIndex={state.mode === "new" ? 0 : -1}
          className="h-7 text-xs bg-[var(--bg-1)] border-[var(--stroke-1)]"
        />
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ReviewWizard — guides the analyst through reconciling each detected product,
// then each tag, and finally a summary before confirming the import.
// ─────────────────────────────────────────────────────────────────────────────

type ProductGroup = {
  key: string;
  detectedName: string;
  campaignIndices: number[];
  spend: number;
  impressions: number;
  suggestions: { id: string; label: string; similarity: number }[];
};

function normalizeProductKey(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

// Collects the names of products the analyst has chosen — for each campaign
// whose product pick is "new", uses the typed name; for "existing", looks up
// the existing product's name. Used to suppress identical tokens from also
// being qualified as a tag.
function collectChosenProductNames(
  campaignState: CampaignState[],
  preview: PreviewImportResponse,
): Set<string> {
  const out = new Set<string>();
  campaignState.forEach((cs) => {
    if (!cs || cs.product.mode === "ignore") return;
    if (cs.product.mode === "new") {
      const n = (cs.product.name ?? "").trim();
      if (n) out.add(normalizeProductKey(n));
    } else {
      const ep = preview.existingProducts.find((p: { id: string; name: string }) => p.id === cs.product.id);
      if (ep) out.add(normalizeProductKey(ep.name));
    }
  });
  return out;
}

function buildProductGroups(preview: PreviewImportResponse): ProductGroup[] {
  const groupOf = (c: PreviewImportCampaign): { key: string; name: string } => {
    const top = c.productSuggestions[0];
    if (top && top.similarity >= 0.85) return { key: `e:${top.id}`, name: top.label };
    const longestToken = c.tokens.length > 0
      ? c.tokens.reduce((a, b) => (a.rawValue.length >= b.rawValue.length ? a : b)).rawValue
      : "";
    const name = top?.label ?? longestToken ?? c.campaignNameRaw;
    return { key: `n:${name.toLowerCase().trim()}`, name };
  };
  const map = new Map<string, ProductGroup>();
  preview.campaigns.forEach((c, i) => {
    const { key, name } = groupOf(c);
    let g = map.get(key);
    if (!g) {
      g = { key, detectedName: name, campaignIndices: [], spend: 0, impressions: 0, suggestions: [] };
      map.set(key, g);
    }
    g.campaignIndices.push(i);
    g.spend += c.metrics.spend ?? 0;
    g.impressions += c.metrics.impressions ?? 0;
    for (const s of c.productSuggestions) {
      if (!g.suggestions.find((x) => x.id === s.id)) g.suggestions.push(s);
    }
  });
  return Array.from(map.values());
}

interface ReviewWizardProps {
  preview: PreviewImportResponse;
  campaignState: CampaignState[];
  tokenCatMap: TokenCatMap;
  mergedInto: Record<string, string>;
  setMergedInto: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setCampaignState: React.Dispatch<React.SetStateAction<CampaignState[]>>;
  updateCampaign: (idx: number, patch: Partial<CampaignState>) => void;
  updateTokenCat: (rawValue: string, cat: CategoryPick) => void;
  renameNewCategory: (rawValue: string, oldName: string, newName: string) => void;
  subStep: "products" | "tags" | "summary";
  setSubStep: (s: "products" | "tags" | "summary") => void;
  productCursor: number;
  setProductCursor: React.Dispatch<React.SetStateAction<number>>;
  tokenCursor: number;
  setTokenCursor: React.Dispatch<React.SetStateAction<number>>;
  showIgnored: boolean;
  setShowIgnored: React.Dispatch<React.SetStateAction<boolean>>;
  confirming: boolean;
  onBack: () => void;
  onConfirm: () => void;
}

function ReviewWizard(props: ReviewWizardProps) {
  const {
    preview, campaignState, tokenCatMap, mergedInto, setMergedInto,
    setCampaignState, updateCampaign, updateTokenCat, renameNewCategory,
    subStep, setSubStep, productCursor, setProductCursor,
    tokenCursor, setTokenCursor, showIgnored, setShowIgnored,
    confirming, onBack, onConfirm,
  } = props;

  const allGroups = useMemo(() => buildProductGroups(preview), [preview]);
  const groupByKey = useMemo(() => {
    const m = new Map<string, ProductGroup>();
    for (const g of allGroups) m.set(g.key, g);
    return m;
  }, [allGroups]);

  // visible = groups that haven't been merged into another
  const visibleGroups = useMemo(
    () => allGroups.filter((g) => !mergedInto[g.key]),
    [allGroups, mergedInto],
  );

  // Tokens that match a chosen product name are skipped — they're already
  // qualified as the product itself, so re-categorizing them as a tag is
  // redundant and noisy.
  const chosenProductNames = useMemo(
    () => collectChosenProductNames(campaignState, preview),
    [campaignState, preview],
  );
  const tokens = useMemo(
    () => Object.keys(tokenCatMap).filter((t) => !chosenProductNames.has(normalizeProductKey(t))),
    [tokenCatMap, chosenProductNames],
  );

  // Clamp cursors
  const safeProductIdx = Math.max(0, Math.min(productCursor, visibleGroups.length - 1));
  const safeTokenIdx = Math.max(0, Math.min(tokenCursor, tokens.length - 1));

  // Helper: write a product pick to all campaigns in a group (and into any
  // groups that have been merged into it, so merge stays consistent).
  function writeProductForGroup(group: ProductGroup, pick: ProductPick) {
    const targetKey = group.key;
    const allIndices = new Set<number>(group.campaignIndices);
    for (const [src, tgt] of Object.entries(mergedInto)) {
      if (tgt === targetKey) {
        const srcG = groupByKey.get(src);
        if (srcG) for (const i of srcG.campaignIndices) allIndices.add(i);
      }
    }
    setCampaignState((prev) =>
      prev.map((cs, i) => (allIndices.has(i) ? { ...cs, product: pick } : cs)),
    );
  }

  function mergeCurrentInto(targetKey: string) {
    const cur = visibleGroups[safeProductIdx];
    if (!cur || targetKey === cur.key) return;
    const target = groupByKey.get(targetKey);
    if (!target) return;
    // Adopt target's pick for all of cur's campaigns
    const targetFirst = target.campaignIndices.find((i) => campaignState[i]?.product.mode !== "ignore") ?? target.campaignIndices[0]!;
    const targetPick = campaignState[targetFirst]?.product ?? { mode: "new" as const, name: target.detectedName };
    setCampaignState((prev) =>
      prev.map((cs, i) => (cur.campaignIndices.includes(i) ? { ...cs, product: targetPick } : cs)),
    );
    setMergedInto((m) => ({ ...m, [cur.key]: targetKey }));
    // Stay on same index — visibleGroups shrinks by one
    setProductCursor((c) => Math.max(0, Math.min(c, visibleGroups.length - 2)));
  }

  function unmergeKey(srcKey: string) {
    setMergedInto((m) => {
      const n = { ...m };
      delete n[srcKey];
      return n;
    });
  }

  function ignoreCurrent() {
    const cur = visibleGroups[safeProductIdx];
    if (!cur) return;
    writeProductForGroup(cur, { mode: "ignore" });
  }

  // ── Batch actions ──────────────────────────────────────────────────────
  // Apply each visible group's top suggestion (when one exists) in a single
  // pass — useful when the analyst has scanned the list and trusts the
  // automatic matches.
  function acceptAllSuggestions() {
    setCampaignState((prev) => {
      const next = [...prev];
      for (const g of visibleGroups) {
        const top = g.suggestions[0];
        if (!top) continue;
        const allIndices = new Set<number>(g.campaignIndices);
        for (const [src, tgt] of Object.entries(mergedInto)) {
          if (tgt === g.key) {
            const srcG = groupByKey.get(src);
            if (srcG) for (const i of srcG.campaignIndices) allIndices.add(i);
          }
        }
        for (const i of allIndices) {
          next[i] = { ...next[i]!, product: { mode: "existing", id: top.id } };
        }
      }
      return next;
    });
  }

  // Mark every group from the current cursor onward as "ignore". Lets the
  // analyst quickly bail out of the tail of a long, messy import once the
  // signal-to-noise ratio drops.
  function ignoreRemaining() {
    setCampaignState((prev) => {
      const next = [...prev];
      for (let idx = safeProductIdx; idx < visibleGroups.length; idx++) {
        const g = visibleGroups[idx]!;
        const allIndices = new Set<number>(g.campaignIndices);
        for (const [src, tgt] of Object.entries(mergedInto)) {
          if (tgt === g.key) {
            const srcG = groupByKey.get(src);
            if (srcG) for (const i of srcG.campaignIndices) allIndices.add(i);
          }
        }
        for (const i of allIndices) {
          next[i] = { ...next[i]!, product: { mode: "ignore" } };
        }
      }
      return next;
    });
  }

  // ── Keyboard shortcuts (products + tags substeps) ──────────────────────
  // Lets analysts power through long imports without leaving the keyboard.
  // We attach to window so shortcuts work no matter which control has focus,
  // but bail out when the user is typing in an input/textarea/contentEditable
  // so we don't hijack normal text editing.
  useEffect(() => {
    if (subStep === "summary") return;
    const handler = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (t && t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (subStep === "products") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          setProductCursor((c) => Math.max(0, c - 1));
        } else if (e.key === "ArrowRight" || e.key === "Enter") {
          e.preventDefault();
          if (safeProductIdx >= visibleGroups.length - 1) {
            setSubStep(tokens.length > 0 ? "tags" : "summary");
          } else {
            setProductCursor((c) => c + 1);
          }
        } else if (e.key === "i" || e.key === "I") {
          e.preventDefault();
          ignoreCurrent();
        }
      } else if (subStep === "tags") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          if (safeTokenIdx === 0) setSubStep("products");
          else setTokenCursor((c) => Math.max(0, c - 1));
        } else if (e.key === "ArrowRight" || e.key === "Enter") {
          e.preventDefault();
          if (safeTokenIdx >= tokens.length - 1) setSubStep("summary");
          else setTokenCursor((c) => c + 1);
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [subStep, safeProductIdx, safeTokenIdx, visibleGroups.length, tokens.length, setProductCursor, setTokenCursor, setSubStep]);

  // ── PRODUCTS substep ──
  function renderProducts() {
    if (visibleGroups.length === 0) {
      return (
        <div className="rounded-lg border border-[var(--stroke-1)] bg-[var(--bg-2)] p-6 text-sm text-[var(--fg-3)]">
          Nenhum produto a revisar.
        </div>
      );
    }
    const cur = visibleGroups[safeProductIdx]!;
    const firstActive = cur.campaignIndices.find((i) => campaignState[i]?.product.mode !== "ignore") ?? cur.campaignIndices[0]!;
    const groupPick = campaignState[firstActive]?.product ?? { mode: "new" as const, name: cur.detectedName };
    const sampleNames = cur.campaignIndices.slice(0, 5).map((i) => preview.campaigns[i]!.campaignNameRaw);
    const remaining = cur.campaignIndices.length - sampleNames.length;
    const mergedSources = Object.entries(mergedInto)
      .filter(([, tgt]) => tgt === cur.key)
      .map(([src]) => groupByKey.get(src))
      .filter((g): g is ProductGroup => !!g);
    const mergeOptions = visibleGroups.filter((g) => g.key !== cur.key);
    const isLast = safeProductIdx >= visibleGroups.length - 1;

    return (
      <div className="rounded-lg border border-[var(--stroke-1)] bg-[var(--bg-2)] p-5 space-y-5">
        <div className="flex items-center justify-between">
          <p className="eyebrow text-[var(--fg-3)]">
            Produto {safeProductIdx + 1} de {visibleGroups.length}
          </p>
          <Badge variant="outline" className="text-xs tabular-nums">
            {cur.campaignIndices.length} campanha(s) · R$ {fmtNumber(cur.spend)} · {fmtNumber(cur.impressions)} imp
          </Badge>
        </div>

        <div>
          <h2 className="font-serif text-2xl text-[var(--fg-1)] leading-tight">
            {cur.detectedName.trim() || "(produto não detectado)"}
          </h2>
          <div className="mt-2 space-y-0.5">
            {sampleNames.map((n, i) => (
              <p key={i} className="text-xs text-[var(--fg-4)] truncate">· {n}</p>
            ))}
            {remaining > 0 && (
              <p className="text-xs text-[var(--fg-4)]">… e mais {remaining} campanha(s)</p>
            )}
          </div>
        </div>

        {mergedSources.length > 0 && (
          <div className="rounded border border-[var(--tg-accent-matcha,#2F7D5B)]/30 bg-[var(--tg-accent-matcha-wash,#e6f4ee)] p-3 space-y-1.5">
            <p className="text-xs font-medium text-[var(--fg-2)]">Mesclados neste produto:</p>
            {mergedSources.map((s) => (
              <div key={s.key} className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--fg-2)]">· {s.detectedName}</span>
                <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => unmergeKey(s.key)}>
                  Desfazer
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          <label className="eyebrow text-[var(--fg-3)]">Vincular a um produto</label>
          <ProductPicker
            state={groupPick.mode === "ignore" ? { mode: "new", name: cur.detectedName } : groupPick}
            existingProducts={preview.existingProducts}
            suggestions={cur.suggestions}
            onChange={(p) => writeProductForGroup(cur, p)}
          />
        </div>

        {mergeOptions.length > 0 && (
          <div className="space-y-2">
            <label className="eyebrow text-[var(--fg-3)]">… ou mesclar com outro produto desta importação</label>
            <Select value="" onValueChange={(v) => mergeCurrentInto(v)}>
              <SelectTrigger className="h-9 text-sm bg-[var(--bg-1)] border-[var(--stroke-1)] max-w-md">
                <SelectValue placeholder="Selecione o produto onde mesclar…" />
              </SelectTrigger>
              <SelectContent>
                {mergeOptions.map((g) => (
                  <SelectItem key={g.key} value={g.key}>
                    {g.detectedName.trim() || "(sem nome)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-[var(--fg-4)]">
              Útil quando o mesmo produto aparece com variações de nome no CSV.
            </p>
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setProductCursor((c) => Math.max(0, c - 1))} disabled={safeProductIdx === 0}>
              Anterior
            </Button>
            <Button variant="outline" size="sm" onClick={ignoreCurrent}>
              Ignorar campanhas
            </Button>
          </div>
          <div className="flex items-center gap-2">
            {!isLast ? (
              <Button onClick={() => setProductCursor((c) => c + 1)}>Próximo produto</Button>
            ) : (
              <Button onClick={() => setSubStep(tokens.length > 0 ? "tags" : "summary")}>
                {tokens.length > 0 ? "Próximo: Tags" : "Próximo: Revisão"}
              </Button>
            )}
          </div>
        </div>

        {visibleGroups.length > 3 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--stroke-1)] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-[var(--fg-3)]"
                onClick={acceptAllSuggestions}
                title="Aplica a melhor sugestão automática para todos os produtos visíveis"
              >
                Aceitar todas as sugestões
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-[var(--fg-3)]"
                onClick={ignoreRemaining}
                title="Marca todos os produtos a partir deste como ignorados"
              >
                Ignorar todos os restantes
              </Button>
            </div>
            <p className="text-[11px] text-[var(--fg-4)]">
              Atalhos: <kbd className="font-mono">←</kbd>/<kbd className="font-mono">→</kbd> navegar · <kbd className="font-mono">Enter</kbd> avançar · <kbd className="font-mono">I</kbd> ignorar
            </p>
          </div>
        )}
      </div>
    );
  }

  // ── TAGS substep ──
  // Unique "new" categories the user has defined for any tag in this session,
  // deduplicated by normalized name. Each entry's `key` (the normalized name)
  // is used as the Select option value (`n:<key>`); `name` is the canonical
  // label to show.
  const newCategoryOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const entry of Object.values(tokenCatMap)) {
      if (entry.category.mode !== "new") continue;
      const name = entry.category.name.trim();
      if (!name) continue;
      const k = normalizeProductKey(name);
      if (!seen.has(k)) seen.set(k, name);
    }
    return Array.from(seen.entries()).map(([key, name]) => ({ key, name }));
  }, [tokenCatMap]);

  function renderTags() {
    if (tokens.length === 0) {
      return (
        <div className="rounded-lg border border-[var(--stroke-1)] bg-[var(--bg-2)] p-6 text-sm text-[var(--fg-3)]">
          Nenhuma tag para revisar.
        </div>
      );
    }
    const rawValue = tokens[safeTokenIdx]!;
    const entry = tokenCatMap[rawValue]!;
    const cat = entry.category;
    const recognized = entry.existingTagId !== null;
    // If the tag is on a "new" category with a name, surface it as the
    // selected `n:<key>` option so the trigger reflects the shared category.
    // Otherwise (empty name or first-time creation) keep the "+ Nova" sentinel.
    const catValue = cat.mode === "existing"
      ? `e:${cat.id}`
      : cat.name.trim()
        ? `n:${normalizeProductKey(cat.name)}`
        : "__new__";
    // Find sample campaigns containing this token
    const sampleCampaigns = preview.campaigns
      .filter((c) => c.tokens.some((t) => t.rawValue === rawValue))
      .slice(0, 5)
      .map((c) => c.campaignNameRaw);
    const isLast = safeTokenIdx >= tokens.length - 1;

    return (
      <div className="rounded-lg border border-[var(--stroke-1)] bg-[var(--bg-2)] p-5 space-y-5">
        <div className="flex items-center justify-between">
          <p className="eyebrow text-[var(--fg-3)]">
            Tag {safeTokenIdx + 1} de {tokens.length}
          </p>
          {recognized && (
            <span className="text-[10px] font-medium text-[var(--tg-accent-matcha,#2F7D5B)] bg-[var(--tg-accent-matcha-wash,#e6f4ee)] border border-[var(--tg-accent-matcha,#2F7D5B)]/30 rounded px-1.5 py-0.5">
              Reconhecida
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-[var(--fg-3)]" />
          <span className="font-mono text-sm bg-[var(--bg-1)] border border-[var(--stroke-1)] rounded px-2 py-1 text-[var(--fg-1)]">
            [{rawValue}]
          </span>
        </div>

        {sampleCampaigns.length > 0 && (
          <div className="space-y-0.5">
            <p className="text-[11px] uppercase tracking-wider text-[var(--fg-4)]">Aparece em</p>
            {sampleCampaigns.map((n, i) => (
              <p key={i} className="text-xs text-[var(--fg-3)] truncate">· {n}</p>
            ))}
          </div>
        )}

        <div className="space-y-2">
          <label className="eyebrow text-[var(--fg-3)]">Categoria</label>
          <Select
            value={catValue}
            onValueChange={(v) => {
              if (v === "__new__") {
                // Reset name so "+ Nova categoria" actually starts a fresh
                // category — otherwise typing into the input would bleed into
                // whichever category this tag was on before.
                updateTokenCat(rawValue, { mode: "new", name: "" });
              } else if (v.startsWith("e:")) {
                updateTokenCat(rawValue, { mode: "existing", id: v.slice(2) });
              } else if (v.startsWith("n:")) {
                const opt = newCategoryOptions.find((o) => o.key === v.slice(2));
                if (opt) updateTokenCat(rawValue, { mode: "new", name: opt.name });
              }
            }}
          >
            <SelectTrigger className="h-9 text-sm bg-[var(--bg-1)] border-[var(--stroke-1)] max-w-md">
              <SelectValue placeholder="Categoria" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__new__">+ Nova categoria</SelectItem>
              {preview.existingCategories.map((ec) => (
                <SelectItem key={ec.id} value={`e:${ec.id}`}>
                  {ec.name}{ec.isSystem ? " ★" : ""}
                </SelectItem>
              ))}
              {newCategoryOptions.map((o) => (
                <SelectItem key={`n:${o.key}`} value={`n:${o.key}`}>
                  Nova: {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {cat.mode === "new" && (
            <Input
              value={cat.name}
              onChange={(e) => renameNewCategory(rawValue, cat.name, e.target.value)}
              placeholder="Nome da nova categoria"
              className="h-8 text-sm bg-[var(--bg-1)] border-[var(--stroke-1)] max-w-md"
            />
          )}
        </div>

        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => {
              if (safeTokenIdx === 0) setSubStep("products");
              else setTokenCursor((c) => Math.max(0, c - 1));
            }}>
              Anterior
            </Button>
          </div>
          <div className="flex items-center gap-2">
            {!isLast ? (
              <Button onClick={() => setTokenCursor((c) => c + 1)}>Próxima tag</Button>
            ) : (
              <Button onClick={() => setSubStep("summary")}>Próximo: Revisão</Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── SUMMARY substep ──
  function renderSummary() {
    const ignoredIdx: number[] = [];
    preview.campaigns.forEach((c, i) => {
      if (c.ignoredByDefault && campaignState[i]?.product.mode === "ignore") ignoredIdx.push(i);
    });

    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <p className="eyebrow text-[var(--fg-3)]">Produtos a importar</p>
          <div className="rounded-lg border border-[var(--stroke-1)] divide-y divide-[var(--stroke-1)] overflow-hidden">
            {visibleGroups.map((g) => {
              const firstActive = g.campaignIndices.find((i) => campaignState[i]?.product.mode !== "ignore") ?? g.campaignIndices[0]!;
              const pick = campaignState[firstActive]?.product;
              const mergedSources = Object.entries(mergedInto).filter(([, t]) => t === g.key).map(([s]) => groupByKey.get(s)).filter((x): x is ProductGroup => !!x);
              const totalCampaigns = g.campaignIndices.length + mergedSources.reduce((a, b) => a + b.campaignIndices.length, 0);
              let label = "—";
              if (pick?.mode === "ignore") label = "(ignorado)";
              else if (pick?.mode === "existing") {
                const ep = preview.existingProducts.find((p) => p.id === pick.id);
                label = ep ? `Existente: ${ep.name}` : "Existente";
              } else if (pick?.mode === "new") label = `Novo: ${pick.name || g.detectedName}`;
              return (
                <div key={g.key} className="flex items-start gap-3 px-4 py-3 bg-[var(--bg-2)]">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-[var(--fg-1)] font-medium">{g.detectedName.trim() || "(sem nome)"}</p>
                    <p className="text-xs text-[var(--fg-4)] tabular-nums mt-0.5">
                      {totalCampaigns} campanha(s)
                      {mergedSources.length > 0 && (
                        <> · mesclado com {mergedSources.map((s) => s.detectedName).join(", ")}</>
                      )}
                    </p>
                  </div>
                  <span className="text-xs text-[var(--fg-2)] shrink-0 max-w-[12rem] truncate">{label}</span>
                </div>
              );
            })}
          </div>
          <Button variant="ghost" size="sm" className="text-[var(--fg-3)]" onClick={() => { setProductCursor(0); setSubStep("products"); }}>
            ← Editar produtos
          </Button>
        </div>

        {tokens.length > 0 && (
          <div className="space-y-2">
            <p className="eyebrow text-[var(--fg-3)]">Tags a importar</p>
            <div className="rounded-lg border border-[var(--stroke-1)] divide-y divide-[var(--stroke-1)] overflow-hidden">
              {tokens.map((rawValue) => {
                const entry = tokenCatMap[rawValue]!;
                const cat = entry.category;
                let label = "—";
                if (cat.mode === "existing") {
                  const ec = preview.existingCategories.find((c) => c.id === cat.id);
                  label = ec ? `Existente: ${ec.name}` : "Existente";
                } else if (cat.mode === "new") {
                  label = `Novo: ${cat.name || "(sem nome)"}`;
                }
                return (
                  <div key={rawValue} className="flex items-center gap-3 px-4 py-2.5 bg-[var(--bg-2)]">
                    <span className="font-mono text-xs bg-[var(--bg-1)] border border-[var(--stroke-1)] rounded px-1.5 py-0.5 text-[var(--fg-2)]">
                      [{rawValue}]
                    </span>
                    <span className="flex-1" />
                    <span className="text-xs text-[var(--fg-2)] truncate max-w-[14rem]">{label}</span>
                  </div>
                );
              })}
            </div>
            <Button variant="ghost" size="sm" className="text-[var(--fg-3)]" onClick={() => { setTokenCursor(0); setSubStep("tags"); }}>
              ← Editar tags
            </Button>
          </div>
        )}

        {ignoredIdx.length > 0 && (
          <div className="border border-[var(--stroke-1)] rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowIgnored((v) => !v)}
              className="w-full flex items-center gap-2 px-4 py-3 text-sm hover:bg-[var(--elevate-1)] text-left"
            >
              {showIgnored ? <ChevronDown className="w-4 h-4 text-[var(--fg-3)]" /> : <ChevronRight className="w-4 h-4 text-[var(--fg-3)]" />}
              <span className="font-medium">Ignoradas — gasto zero</span>
              <Badge variant="outline" className="ml-1 text-xs">{ignoredIdx.length}</Badge>
            </button>
            {showIgnored && (
              <div className="border-t border-[var(--stroke-1)] divide-y divide-[var(--stroke-1)]">
                {ignoredIdx.map((ci) => {
                  const c = preview.campaigns[ci]!;
                  return (
                    <div key={ci} className="px-4 py-3 flex items-center gap-4">
                      <p className="flex-1 text-sm truncate text-[var(--fg-2)]">{c.campaignNameRaw}</p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs shrink-0"
                        onClick={() => updateCampaign(ci, {
                          product: c.productSuggestions[0]
                            ? { mode: "existing", id: c.productSuggestions[0].id }
                            : { mode: "new", name: c.campaignNameRaw },
                        })}
                      >
                        Reincluir
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-[var(--stroke-1)]">
          <Button variant="outline" onClick={onBack}>Voltar ao upload</Button>
          <Button onClick={onConfirm} disabled={confirming} className="gap-2 min-w-36">
            {confirming ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Confirmar importação
          </Button>
        </div>
      </div>
    );
  }

  // ── Substep nav (breadcrumbs) ──
  return (
    <div className="space-y-4">
      <nav className="flex items-center gap-1.5 text-xs">
        {([
          { id: "products", label: "Produtos", count: visibleGroups.length },
          { id: "tags", label: "Tags", count: tokens.length },
          { id: "summary", label: "Revisão", count: null },
        ] as const).map((s, i) => {
          const active = subStep === s.id;
          return (
            <span key={s.id} className="flex items-center gap-1.5">
              {i > 0 && <ChevronRight className="w-3 h-3 text-[var(--fg-4)]" />}
              <button
                type="button"
                onClick={() => setSubStep(s.id)}
                className={
                  active
                    ? "text-[var(--tg-red)] font-semibold"
                    : "text-[var(--fg-3)] hover:text-[var(--fg-1)]"
                }
              >
                {s.label}{s.count !== null ? ` (${s.count})` : ""}
              </button>
            </span>
          );
        })}
      </nav>
      {subStep === "products" && renderProducts()}
      {subStep === "tags" && renderTags()}
      {subStep === "summary" && renderSummary()}
    </div>
  );
}
