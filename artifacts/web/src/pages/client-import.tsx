import { useState, useMemo, useRef, useEffect, type ReactNode } from "react";
import { useRoute, Link, useLocation } from "wouter";
import {
  useListClients,
  previewImport,
  confirmImport,
  previewImportFromSource,
  ApiError,
} from "@workspace/api-client-react";
import type {
  PreviewImportResponse,
  PreviewImportCampaign,
  CampaignBinding,
  Platform,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loader2, ArrowLeft, Upload, ChevronRight, CheckCircle2, AlertTriangle, Link2, Plus, Lock } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { createProduct, createObjective, createVehicle } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { isCampaignComplete } from "@/lib/isCampaignComplete";

const PLATFORMS: Platform[] = ["google", "meta", "tiktok"];
const PLATFORM_LABEL: Record<Platform, string> = { google: "Google Ads", meta: "Meta Ads", tiktok: "TikTok Ads" };

function clientIsoWeekRange(year: number, week: number): { start: string; end: string } {
  const simple = new Date(Date.UTC(year, 0, 1 + (week - 1) * 7));
  const dow = simple.getUTCDay();
  const monday = new Date(simple);
  if (dow <= 4) monday.setUTCDate(simple.getUTCDate() - simple.getUTCDay() + 1);
  else monday.setUTCDate(simple.getUTCDate() + 8 - simple.getUTCDay());
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return { start: monday.toISOString().slice(0, 10), end: sunday.toISOString().slice(0, 10) };
}
function getIsoWeekFromDate(d: Date): { year: number; week: number } {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((x.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { year: x.getUTCFullYear(), week };
}
function monthWeekToIso(year: number, month: number, weekOfMonth: number) {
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

function fmtNumber(n: number) { return n.toLocaleString("pt-BR"); }
function fmtCurrencyBRL(n: number) {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
}

// ---------- Per-row bracket-based suggestion (cliente offline; sem chamada à IA) ----------
// O nome de cada campanha costuma seguir [TW][Objetivo|Produto][Produto|Objetivo][Tags...]
// O produto pode aparecer em qualquer slot — escolhemos o token que NÃO está na blocklist
// e que combine com o universo conhecido do cliente.
const SUGGEST_BLOCKLIST = new Set<string>([
  "tw", "tagawa",
  "ig", "fb", "meta", "facebook", "instagram", "google", "ga", "tiktok", "tt", "youtube", "yt", "linkedin",
  "lead form", "leadform", "leads", "lead", "form", "perguntas",
  "tráfego", "trafego", "traffic", "alcance", "reach",
  "conversão", "conversao", "conversões", "conversoes", "conversion",
  "vendas", "sales", "engajamento", "engagement", "demand gen", "demandgen", "performance max", "pmax", "search", "display", "shopping", "video",
  "campanha", "campaign", "ads", "ad", "anúncios", "anuncios", "publicidade",
  "volume", "raio maior", "raio menor", "advantage", "advantage+", "asc",
  "csv", "report", "relatório", "relatorio", "export", "data",
]);
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
function extractBrackets(s: string): string[] {
  const out: string[] = [];
  const re = /\[([^\]]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) { const t = m[1].trim(); if (t) out.push(t); }
  return out;
}
function suggestProductForRow(
  campaignName: string,
  existingProducts: { id: string; name: string }[],
): { existingId: string | null; suggestedName: string | null } {
  const tokens = extractBrackets(campaignName);
  if (tokens.length === 0) return { existingId: null, suggestedName: null };
  const existingByNorm = new Map(existingProducts.map((p) => [norm(p.name), p] as const));
  // 1) match exato com produto existente
  for (const t of tokens) {
    const hit = existingByNorm.get(norm(t));
    if (hit) return { existingId: hit.id, suggestedName: hit.name };
  }
  // 2) primeiro token "limpo" (não-blocklist, não numérico, len>=2)
  for (const t of tokens) {
    const tn = norm(t);
    if (SUGGEST_BLOCKLIST.has(tn)) continue;
    if (/^\d+$/.test(t)) continue;
    if (t.length < 2) continue;
    return { existingId: null, suggestedName: t };
  }
  return { existingId: null, suggestedName: null };
}
const OBJECTIVE_HINTS: Record<string, string[]> = {
  "geração de leads": ["lead form", "leadform", "leads", "lead", "geracao de leads", "geração de leads"],
  "tráfego": ["tráfego", "trafego", "traffic"],
  "alcance": ["alcance", "reach"],
  "conversão": ["conversão", "conversao", "conversion", "conversões", "conversoes", "demand gen", "demandgen"],
  "vendas": ["vendas", "sales", "shopping"],
  "engajamento": ["engajamento", "engagement"],
};
function suggestObjectiveForRow(
  campaignName: string,
  existingObjectives: { id: string; name: string; isArchived: boolean }[],
): { existingId: string | null; suggestedName: string | null } {
  const tokens = extractBrackets(campaignName);
  if (tokens.length === 0) return { existingId: null, suggestedName: null };
  const existingActive = existingObjectives.filter((o) => !o.isArchived);
  for (const t of tokens) {
    const tn = norm(t);
    for (const [canonical, syns] of Object.entries(OBJECTIVE_HINTS)) {
      if (syns.includes(tn)) {
        const hit = existingActive.find((o) => norm(o.name).includes(norm(canonical)));
        if (hit) return { existingId: hit.id, suggestedName: hit.name };
        return { existingId: null, suggestedName: canonical.charAt(0).toUpperCase() + canonical.slice(1) };
      }
    }
  }
  return { existingId: null, suggestedName: null };
}

// Per-row binding state. For auto-linked campaigns, mode = "existing" with a
// resolved campaignId. For manual rows the operator must pick product + objective
// + vehicle + name (defaulted from CSV).
type RowState = {
  ignored: boolean;
  mode: "existing" | "new";
  existingCampaignId: string | null;
  productId: string;
  objectiveId: string;
  vehicleId: string;
  name: string;
};

function deriveInitialRow(
  c: PreviewImportCampaign,
  existingProducts: { id: string; name: string }[],
  existingObjectives: { id: string; name: string; isArchived: boolean }[],
  defaultVehicleId: string | null,
): RowState {
  if (c.existingCampaign) {
    return {
      ignored: c.ignoredByDefault,
      mode: "existing",
      existingCampaignId: c.existingCampaign.id,
      productId: c.existingCampaign.productId,
      objectiveId: c.existingCampaign.objectiveId,
      vehicleId: c.existingCampaign.vehicleId,
      name: c.existingCampaign.name,
    };
  }
  // Per-row heuristic: try to match brackets in the campaign name to existing entries.
  const productMatch = suggestProductForRow(c.campaignNameRaw, existingProducts);
  const objectiveMatch = suggestObjectiveForRow(c.campaignNameRaw, existingObjectives);
  return {
    ignored: c.ignoredByDefault,
    mode: "new",
    existingCampaignId: null,
    productId: productMatch.existingId ?? "",
    objectiveId: objectiveMatch.existingId ?? "",
    vehicleId: defaultVehicleId ?? "",
    name: c.campaignNameRaw,
  };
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
  const [preview, setPreview] = useState<PreviewImportResponse | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [conflicts, setConflicts] = useState<{ productId: string; productName: string; existingImportId: string }[]>([]);
  const [rows, setRows] = useState<RowState[]>([]);
  const [showIgnored, setShowIgnored] = useState(false);
  const [filterName, setFilterName] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "ok" | "incomplete">("all");
  const [filterProductId, setFilterProductId] = useState("__all__");
  const [filterObjectiveId, setFilterObjectiveId] = useState("__all__");
  const [filterVehicleId, setFilterVehicleId] = useState("__all__");
  const [manualMonth, setManualMonth] = useState<string>("");
  const [manualMonthWeek, setManualMonthWeek] = useState<string>("");
  const [manualYear, setManualYear] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [quickCreate, setQuickCreate] = useState<
    | { kind: "product" | "objective" | "vehicle"; rowIndex: number; name: string; busy: boolean }
    | null
  >(null);
  const [showImportConfirm, setShowImportConfirm] = useState(false);

  const openQuickCreate = (kind: "product" | "objective" | "vehicle", rowIndex: number) => {
    let preset: string | null = null;
    if (preview && kind !== "vehicle") {
      const camp = preview.campaigns[rowIndex];
      const campName = camp?.campaignNameRaw ?? "";
      if (kind === "product") {
        const m = suggestProductForRow(campName, preview.existingProducts);
        // Não sugerir nome que já exista (o diálogo é para CADASTRAR novo)
        const existsAlready = m.suggestedName
          && preview.existingProducts.some((p) => norm(p.name) === norm(m.suggestedName!));
        preset = existsAlready ? null : m.suggestedName;
      } else {
        const m = suggestObjectiveForRow(campName, preview.existingObjectives);
        const existsAlready = m.suggestedName
          && preview.existingObjectives.some((o) => norm(o.name) === norm(m.suggestedName!));
        preset = existsAlready ? null : m.suggestedName;
      }
    }
    setQuickCreate({ kind, rowIndex, name: preset ?? "", busy: false });
  };

  const submitQuickCreate = async () => {
    if (!quickCreate || !preview) return;
    const name = quickCreate.name.trim();
    if (!name) return;
    setQuickCreate({ ...quickCreate, busy: true });
    try {
      if (quickCreate.kind === "product") {
        const created = await createProduct({ clientId, name });
        setPreview({
          ...preview,
          existingProducts: [...preview.existingProducts, { id: created.id, name: created.name }],
        });
        updateRow(quickCreate.rowIndex, { productId: created.id });
      } else if (quickCreate.kind === "objective") {
        const created = await createObjective({ name });
        setPreview({
          ...preview,
          existingObjectives: [
            ...preview.existingObjectives,
            { id: created.id, name: created.name, isArchived: false, sortOrder: created.sortOrder, color: created.color ?? null, usageCount: 0, createdAt: created.createdAt ?? new Date() },
          ],
        });
        updateRow(quickCreate.rowIndex, { objectiveId: created.id });
      } else {
        const created = await createVehicle({ name });
        setPreview({
          ...preview,
          existingVehicles: [
            ...preview.existingVehicles,
            { id: created.id, name: created.name, isArchived: false, sortOrder: created.sortOrder, color: created.color ?? null, usageCount: 0, createdAt: created.createdAt ?? new Date() },
          ],
        });
        updateRow(quickCreate.rowIndex, { vehicleId: created.id });
      }
      toast({ title: "Cadastrado." });
      setQuickCreate(null);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Erro ao cadastrar.";
      toast({ title: msg, variant: "destructive" });
      setQuickCreate({ ...quickCreate, busy: false });
    }
  };

  useEffect(() => { setStep(1); setPreview(null); setRows([]); setCsvText(""); setCsvFileName(""); }, [clientId]);

  // Hydrate from /sync deep-link: when navigated with ?fromSync=1, read the
  // pre-fetched preview from sessionStorage and jump straight to step 2 (mapping).
  // Skips the CSV upload step entirely. The session entry is consumed once.
  useEffect(() => {
    if (!clientId) return;
    if (typeof window === "undefined") return;
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("fromSync") !== "1") return;
    const storageKey = `tagawa:sync-preview:${clientId}`;
    let raw: string | null = null;
    try { raw = sessionStorage.getItem(storageKey); } catch { return; }
    if (!raw) {
      // No session data — re-fetch directly from the API using URL params.
      const urlPlatform = qs.get("platform");
      const urlYear = parseInt(qs.get("year") ?? "", 10);
      const urlIsoWeek = parseInt(qs.get("isoWeek") ?? "", 10);
      if (!urlPlatform || !urlYear || !urlIsoWeek) {
        toast({ title: "Sessão de sync expirou", description: "Volte para /sync e busque os dados novamente.", variant: "destructive" });
        return;
      }
      setPreviewing(true);
      previewImportFromSource({ clientId, platform: urlPlatform as "meta", year: urlYear, isoWeek: urlIsoWeek, dryRun: true })
        .then((res) => {
          setPreview(res);
          if (res.platform) setPlatform(res.platform as Platform);
          setCsvText("__from_sync__");
          setCsvFileName("(dados da Meta API)");
          const visibleCount = res.campaigns.filter((c) => !c.ignoredByDefault).length;
          setShowIgnored(visibleCount === 0 && res.campaigns.length > 0);
          const dvId = res.existingVehicles.find((v) => !v.isArchived)?.id ?? res.existingVehicles[0]?.id ?? null;
          setRows(res.campaigns.map((c) => deriveInitialRow(c, res.existingProducts, res.existingObjectives, dvId)));
          setStep(2);
        })
        .catch((err: unknown) => {
          const msg = (err as Error).message ?? "Falha ao buscar dados";
          toast({ title: "Falha ao carregar pré-visualização", description: msg, variant: "destructive" });
        })
        .finally(() => setPreviewing(false));
      return;
    }
    try {
      const parsed = JSON.parse(raw) as { preview: PreviewImportResponse; savedAt: number };
      if (!parsed.preview) return;
      const res = parsed.preview;
      setPreview(res);
      if (res.platform) setPlatform(res.platform as Platform);
      // Use a sentinel csvText so any code path that gates on its presence
      // (e.g., the "Buscar pré-visualização" button) treats us as having data.
      setCsvText("__from_sync__");
      setCsvFileName("(dados da Meta API)");
      const visibleCount = res.campaigns.filter((c) => !c.ignoredByDefault).length;
      setShowIgnored(visibleCount === 0 && res.campaigns.length > 0);
      const dvId = res.existingVehicles.find((v) => !v.isArchived)?.id ?? res.existingVehicles[0]?.id ?? null;
      setRows(res.campaigns.map((c) => deriveInitialRow(c, res.existingProducts, res.existingObjectives, dvId)));
      setStep(2);
      try { sessionStorage.removeItem(storageKey); } catch { /* noop */ }
    } catch {
      toast({ title: "Falha ao carregar pré-visualização", variant: "destructive" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setCsvFileName(f.name);
    const reader = new FileReader();
    reader.onload = () => {
      const buf = reader.result as ArrayBuffer | null;
      if (!buf) { setCsvText(""); return; }
      const view = new Uint8Array(buf);
      let encoding = "utf-8"; let offset = 0;
      if (view.length >= 2 && view[0] === 0xff && view[1] === 0xfe) { encoding = "utf-16le"; offset = 2; }
      else if (view.length >= 2 && view[0] === 0xfe && view[1] === 0xff) { encoding = "utf-16be"; offset = 2; }
      else if (view.length >= 3 && view[0] === 0xef && view[1] === 0xbb && view[2] === 0xbf) { offset = 3; }
      try { setCsvText(new TextDecoder(encoding, { fatal: false }).decode(view.subarray(offset))); }
      catch { setCsvText(new TextDecoder("utf-8").decode(view.subarray(offset))); }
    };
    reader.readAsArrayBuffer(f);
  };

  const handlePreview = async () => {
    if (!csvText) return;
    setPreviewing(true);
    try {
      const res = await previewImport({ clientId, platform, csvText });
      setPreview(res);
      if (res.platform && res.platform !== platform) setPlatform(res.platform as Platform);
      const visibleCount = res.campaigns.filter((c) => !c.ignoredByDefault).length;
      setShowIgnored(visibleCount === 0 && res.campaigns.length > 0);
      // Default vehicle = first ative do cliente. Produto/Objetivo são deduzidos
      // por linha a partir do nome da campanha (heurística por colchetes); não há
      // mais fallback "first product of the list" — isso causava pré-seleção errada.
      const dvId = res.existingVehicles.find((v) => !v.isArchived)?.id ?? res.existingVehicles[0]?.id ?? null;
      setRows(res.campaigns.map((c) => deriveInitialRow(c, res.existingProducts, res.existingObjectives, dvId)));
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

  const updateRow = (idx: number, patch: Partial<RowState>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const buildPayload = (overwrite: boolean) => {
    if (!preview) throw new Error("Pré-visualização indisponível.");
    let isoWeek: number; let year: number;
    let weekStart: string; let weekEnd: string;
    let periodStart: string; let periodEnd: string;
    if (preview.isoWeek != null && preview.year != null && preview.weekStart && preview.weekEnd && preview.periodStart && preview.periodEnd) {
      isoWeek = preview.isoWeek; year = preview.year;
      weekStart = preview.weekStart; weekEnd = preview.weekEnd;
      periodStart = preview.periodStart; periodEnd = preview.periodEnd;
    } else {
      const mNum = parseInt(manualMonth, 10);
      const wNum = parseInt(manualMonthWeek, 10);
      const yNum = parseInt(manualYear, 10);
      if (
        !Number.isInteger(mNum) || mNum < 1 || mNum > 12
        || !Number.isInteger(wNum) || wNum < 1 || wNum > 5
        || !Number.isInteger(yNum) || yNum < 2000 || yNum > 2100
      ) throw new Error("Selecione o mês, a semana (1–5) e o ano para prosseguir.");
      const r = monthWeekToIso(yNum, mNum, wNum);
      isoWeek = r.isoWeek; year = r.isoYear;
      weekStart = r.weekStart; weekEnd = r.weekEnd;
      periodStart = preview.periodStart ?? r.weekStart;
      periodEnd = preview.periodEnd ?? r.weekEnd;
    }

    const bindings: CampaignBinding[] = preview.campaigns.map((c, i) => {
      const r = rows[i];
      if (!r || r.ignored) {
        return {
          platformCampaignId: c.platformCampaignId,
          campaignNameRaw: c.campaignNameRaw,
          existingCampaignId: null,
          newCampaign: null,
          ignored: true,
        };
      }
      if (r.mode === "existing" && r.existingCampaignId) {
        return {
          platformCampaignId: c.platformCampaignId,
          campaignNameRaw: c.campaignNameRaw,
          existingCampaignId: r.existingCampaignId,
          newCampaign: null,
          ignored: false,
        };
      }
      return {
        platformCampaignId: c.platformCampaignId,
        campaignNameRaw: c.campaignNameRaw,
        existingCampaignId: null,
        newCampaign: {
          productId: r.productId,
          objectiveId: r.objectiveId,
          vehicleId: r.vehicleId,
          name: r.name.trim() || c.campaignNameRaw,
        },
        ignored: false,
      };
    });
    const records = preview.campaigns.map((c) => c.metrics);
    return { clientId, platform, isoWeek, year, weekStart, weekEnd, periodStart, periodEnd, overwrite, bindings, records };
  };

  const validateBeforeSubmit = (): string | null => {
    if (!preview) return null;
    for (let i = 0; i < preview.campaigns.length; i++) {
      const c = preview.campaigns[i];
      const r = rows[i]; if (!r || r.ignored) continue;
      if (!c.platformCampaignId) {
        return `A linha "${c.campaignNameRaw}" não tem ID nativo da plataforma. Reexporte o relatório com a coluna de ID ou ignore essa linha.`;
      }
      // Incomplete rows (missing product/objective/vehicle) are silently skipped on the backend.
      // Only validate name when all mapping fields are present for a new campaign.
      if (r.mode === "new" && r.productId && r.objectiveId && r.vehicleId) {
        if (!r.name.trim()) return `Informe um nome para "${c.campaignNameRaw}".`;
      }
    }
    return null;
  };

  function isRowComplete(r: RowState): boolean {
    if (r.mode === "existing") return true;
    return isCampaignComplete({ productId: r.productId, objectiveId: r.objectiveId, vehicleId: r.vehicleId });
  }

  const submitConfirm = async (overwrite: boolean) => {
    if (!preview) return;
    const err = validateBeforeSubmit();
    if (err) { toast({ title: "Verifique as vinculações", description: err, variant: "destructive" }); return; }
    setConfirming(true);
    try {
      const payload = buildPayload(overwrite);
      if (payload.bindings.every((b) => b.ignored)) {
        toast({
          title: "Nada para importar",
          description: "Todas as campanhas estão ignoradas.",
          variant: "destructive",
        });
        setConfirming(false);
        return;
      }
      const res = await confirmImport(payload);
      const resAny = res as typeof res & { imported?: number; skipped?: number };
      const importedCount = resAny.imported ?? res.results.length;
      const skippedCount = resAny.skipped ?? 0;
      const skippedMsg = skippedCount > 0 ? `, ${skippedCount} ignorada(s) por dados incompletos` : "";
      toast({ title: "Importação concluída", description: `${importedCount} campanha(s) importada(s)${skippedMsg}.` });
      navigate(`/clientes/${clientId}/produtos`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const data = err.data as { conflicts?: { productId: string; productName: string; existingImportId: string }[] } | null;
        if (data?.conflicts && data.conflicts.length > 0) {
          setConflicts(data.conflicts); setStep(3); setConfirming(false); return;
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

  const visibleRows = preview ? preview.campaigns
    .map((c, i) => ({ c, i }))
    .filter(({ c, i }) => {
      const r = rows[i];
      if (!showIgnored && r?.ignored) return false;
      if (filterName.trim()) {
        const q = filterName.trim().toLowerCase();
        if (!c.campaignNameRaw.toLowerCase().includes(q)) return false;
      }
      if (filterStatus === "ok" && !(r && !r.ignored && isRowComplete(r))) return false;
      if (filterStatus === "incomplete" && (r && !r.ignored && isRowComplete(r))) return false;
      if (filterProductId !== "__all__" && r?.productId !== filterProductId) return false;
      if (filterObjectiveId !== "__all__" && r?.objectiveId !== filterObjectiveId) return false;
      if (filterVehicleId !== "__all__" && r?.vehicleId !== filterVehicleId) return false;
      return true;
    }) : [];

  return (
    <div className="space-y-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <Button variant="ghost" size="sm" asChild className="text-[var(--fg-3)] mb-2 -ml-2">
            <Link href="/clientes"><ArrowLeft className="w-3.5 h-3.5 mr-1" />Clientes</Link>
          </Button>
          <h1 className="h1">Importar relatório</h1>
          <p className="lead mt-1">{client.name} · <span className="text-[var(--fg-3)]">{PLATFORM_LABEL[platform]}</span></p>
        </div>
        <nav className="flex items-center gap-1.5 text-sm mt-1">
          {(["Upload", "Revisar", "Confirmar"] as const).map((label, i) => {
            const n = (i + 1) as 1 | 2 | 3;
            const active = step === n; const done = step > n;
            return (
              <span key={n} className="flex items-center gap-1.5">
                {i > 0 && <ChevronRight className="w-3.5 h-3.5 text-[var(--fg-4)]" />}
                <span className={active ? "text-[var(--tg-red)] font-semibold" : done ? "text-[var(--fg-3)]" : "text-[var(--fg-4)]"}>
                  {n}. {label}
                </span>
              </span>
            );
          })}
        </nav>
      </header>
      {/* Step 1: Upload */}
      {step === 1 && (
        <section className="space-y-6 max-w-lg">
          <div className="space-y-2">
            <label className="eyebrow text-[var(--fg-3)]">Plataforma</label>
            <Select value={platform} onValueChange={(v) => setPlatform(v as Platform)}>
              <SelectTrigger className="bg-[var(--bg-2)] border-[var(--stroke-1)]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PLATFORMS.map((p) => (<SelectItem key={p} value={p}>{PLATFORM_LABEL[p]}</SelectItem>))}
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
                : <p className="text-sm text-[var(--fg-3)]">Clique para selecionar o CSV exportado da plataforma</p>}
              <p className="text-xs text-[var(--fg-4)] mt-1">Inclua a coluna “ID da campanha” no export para vinculação automática.</p>
            </div>
            <input ref={fileInputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={onFileChange} />
          </div>
          <Button onClick={handlePreview} disabled={!csvText || previewing} className="gap-2 w-full sm:w-auto">
            {previewing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Analisar arquivo
          </Button>
        </section>
      )}
      {/* Step 2: Review */}
      {step === 2 && preview && (
        <section className="space-y-6 mt-[0px] mb-[0px]">
          {preview.isoWeek != null && preview.year != null ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-xs">
                {MONTHS_PT[(new Date(preview.weekStart + "T12:00:00Z")).getUTCMonth()] ?? ""}
                {" · semana ISO "}{preview.isoWeek}/{preview.year}
              </Badge>
              <Badge variant="outline" className="text-xs tabular-nums">{preview.weekStart} → {preview.weekEnd}</Badge>
              <Badge variant="outline" className="text-xs">{preview.campaigns.length} campanha(s)</Badge>
              {preview.warnings.length > 0 && (
                <Badge variant="outline" className="text-xs border-[var(--tg-red)] text-[var(--tg-red)]">{preview.warnings.length} aviso(s)</Badge>
              )}
            </div>
          ) : (
            <div className="border border-[var(--stroke-1)] rounded-2xl bg-white shadow-sm p-4 space-y-4">
              <div>
                <p className="text-sm font-medium text-[var(--fg-1)]">Período não detectado</p>
                <p className="text-xs text-[var(--fg-4)] mt-0.5">Selecione o período manualmente.</p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-[var(--fg-3)]">Mês</label>
                  <Select value={manualMonth} onValueChange={setManualMonth}>
                    <SelectTrigger className="w-36"><SelectValue placeholder="Mês" /></SelectTrigger>
                    <SelectContent>
                      {MONTHS_PT.map((name, i) => (<SelectItem key={i} value={String(i + 1)}>{name}</SelectItem>))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-[var(--fg-3)]">Semana do mês</label>
                  <Select value={manualMonthWeek} onValueChange={setManualMonthWeek}>
                    <SelectTrigger className="w-36"><SelectValue placeholder="Semana" /></SelectTrigger>
                    <SelectContent>
                      {[1, 2, 3, 4, 5].map((i) => (<SelectItem key={i} value={String(i)}>{`${i}ª semana`}</SelectItem>))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-[var(--fg-3)]">Ano</label>
                  <Input type="number" min={2000} max={2100} value={manualYear} onChange={(e) => setManualYear(e.target.value)} className="w-24" />
                </div>
              </div>
            </div>
          )}

          {(() => {
            const missingIdCount = rows
              .filter((r, i) => r && !r.ignored && !preview.campaigns[i]?.platformCampaignId).length;
            const noProducts = preview.existingProducts.length === 0;
            const noObjOrVeh = preview.existingObjectives.length === 0 || preview.existingVehicles.length === 0;
            const blockers: { title: string; body: ReactNode }[] = [];
            if (noProducts) {
              blockers.push({
                title: "Cliente sem produtos",
                body: (<>Cadastre um produto antes de importar. <Link className="underline font-medium" href={`/clientes/${clientId}/produtos`}>Cadastrar produto</Link>.</>),
              });
            }
            if (missingIdCount > 0) {
              blockers.push({
                title: `${missingIdCount} linha(s) sem ID nativo da plataforma`,
                body: (<>Essas linhas não podem ser importadas. Marque-as como ignoradas, ou reexporte o relatório incluindo a coluna de ID (“ID da campanha” no Meta, “Campaign ID” no Google).</>),
              });
            }
            const warns: { title: string; body: ReactNode }[] = [];
            if (noObjOrVeh) {
              warns.push({
                title: "Faltam objetivos ou veículos",
                body: (<>Cadastre as listas globais de objetivos e veículos para vincular as campanhas. <Link className="underline font-medium" href={`/clientes/${clientId}/configuracoes`}>Configurar agora</Link>.</>),
              });
            }
            for (const w of preview.warnings) warns.push({ title: w, body: null });
            if (blockers.length === 0 && warns.length === 0) return null;
            return (
              <div className="space-y-2">
                {blockers.length > 0 && (
                  <div className="rounded-2xl border border-[var(--tg-red)] bg-[var(--tg-red-wash)] p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <AlertTriangle className="w-4 h-4 text-[var(--tg-red-deep)]" />
                      <p className="text-sm font-semibold text-[var(--tg-red-deep)]">
                        {blockers.length === 1 ? "1 bloqueio" : `${blockers.length} bloqueios`} para importar
                      </p>
                    </div>
                    <ul className="space-y-2 pl-6">
                      {blockers.map((b, i) => (
                        <li key={i} className="text-sm text-[var(--tg-red-deep)] list-disc">
                          <span className="font-medium">{b.title}.</span>{" "}
                          <span className="text-[var(--fg-2)]">{b.body}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {warns.length > 0 && (
                  <div className="rounded-2xl border border-[var(--stroke-1)] bg-white shadow-sm p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <AlertTriangle className="w-4 h-4 text-[var(--tg-red)]" />
                      <p className="text-sm font-semibold text-[var(--fg-1)]">
                        {warns.length === 1 ? "1 aviso" : `${warns.length} avisos`}
                      </p>
                    </div>
                    <ul className="space-y-1.5 pl-6">
                      {warns.map((w, i) => (
                        <li key={i} className="text-sm text-[var(--fg-2)] list-disc">
                          <span className="font-medium text-[var(--fg-1)]">{w.title}.</span>
                          {w.body ? <> <span>{w.body}</span></> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="space-y-2">
            <p className="text-sm text-[var(--fg-3)]">
              Vincule cada campanha a um produto, objetivo e veículo. Campanhas com ID já cadastrado são vinculadas automaticamente.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {/* Name search */}
              <Input
                className="h-8 text-xs w-48"
                placeholder="Buscar campanha…"
                value={filterName}
                onChange={(e) => setFilterName(e.target.value)}
              />
              {/* Status */}
              <Select value={filterStatus} onValueChange={(v) => setFilterStatus(v as typeof filterStatus)}>
                <SelectTrigger className="h-8 text-xs w-44"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os status</SelectItem>
                  <SelectItem value="ok">OK para importar</SelectItem>
                  <SelectItem value="incomplete">Incompletas</SelectItem>
                </SelectContent>
              </Select>
              {/* Product */}
              <Select value={filterProductId || "__all__"} onValueChange={(v) => setFilterProductId(v === "__all__" ? "" : v)}>
                <SelectTrigger className="h-8 text-xs w-44"><SelectValue placeholder="Produto" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Todos os produtos</SelectItem>
                  {preview.existingProducts.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
              {/* Objective */}
              <Select value={filterObjectiveId || "__all__"} onValueChange={(v) => setFilterObjectiveId(v === "__all__" ? "" : v)}>
                <SelectTrigger className="h-8 text-xs w-44"><SelectValue placeholder="Objetivo" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Todos os objetivos</SelectItem>
                  {preview.existingObjectives.filter((o) => !o.isArchived).map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
                </SelectContent>
              </Select>
              {/* Vehicle */}
              <Select value={filterVehicleId || "__all__"} onValueChange={(v) => setFilterVehicleId(v === "__all__" ? "" : v)}>
                <SelectTrigger className="h-8 text-xs w-40"><SelectValue placeholder="Veículo" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Todos os veículos</SelectItem>
                  {preview.existingVehicles.filter((v) => !v.isArchived).map((v) => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}
                </SelectContent>
              </Select>
              {/* Show not-selected toggle */}
              <label className="flex items-center gap-2 text-xs text-[var(--fg-3)] ml-auto shrink-0">
                <input type="checkbox" checked={showIgnored} onChange={(e) => setShowIgnored(e.target.checked)} />
                Mostrar não selecionadas
              </label>
            </div>
          </div>

          <div className="border border-[var(--stroke-1)] rounded-2xl divide-y divide-[var(--stroke-1)] overflow-hidden">
            {visibleRows.length === 0 ? (
              <div className="p-6 text-center text-sm text-[var(--fg-3)]">Nenhuma campanha visível.</div>
            ) : visibleRows.map(({ c, i }) => {
              const r = rows[i];
              if (!r) return null;
              const auto = !!c.existingCampaign;
              return (
                <div key={i} className="p-4 space-y-3 bg-[var(--bg-2)] mt-[0px] mb-[0px] pt-[23px] pb-[23px]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm text-[var(--fg-1)]">{c.campaignNameRaw}</span>
                        {auto ? (
                          <Badge className="text-[10px] border-transparent bg-[color-mix(in_srgb,var(--tg-accent-matcha)_15%,transparent)] text-[var(--tg-accent-matcha)]">
                            <CheckCircle2 className="w-3 h-3 mr-1" />Vinculação automática
                          </Badge>
                        ) : c.platformCampaignId ? (
                          <Badge className="text-[10px] border-transparent bg-[color-mix(in_srgb,var(--tg-red)_15%,transparent)] text-[var(--tg-red)]">
                            <Link2 className="w-3 h-3 mr-1" />Nova campanha
                          </Badge>
                        ) : (
                          <Badge className="text-[10px] border-[var(--tg-red)] bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)]">
                            <AlertTriangle className="w-3 h-3 mr-1" />Sem ID nativo
                          </Badge>
                        )}
                        {!r.ignored && isRowComplete(r) && (
                          <Badge className="text-[10px] border-transparent bg-emerald-50 text-emerald-700">
                            <CheckCircle2 className="w-3 h-3 mr-1" />OK para importar
                          </Badge>
                        )}
                        {c.platformCampaignId && (
                          <span className="text-[10px] text-[var(--fg-4)] font-mono">ID: {c.platformCampaignId}</span>
                        )}
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-[var(--fg-3)] shrink-0">
                      <input type="checkbox" checked={!r.ignored} onChange={(e) => updateRow(i, { ignored: !e.target.checked })} />
                      Selecionar para importar
                    </label>
                  </div>

                  {!r.ignored && (
                    auto ? (
                      <div className="text-xs text-[var(--fg-3)] bg-[var(--bg-1)] rounded p-2">
                        Vinculada a <span className="font-medium text-[var(--fg-1)]">{c.existingCampaign!.name}</span> ·
                        Produto: <span className="text-[var(--fg-2)]">{c.existingCampaign!.productName}</span> ·
                        Objetivo: <span className="text-[var(--fg-2)]">{c.existingCampaign!.objectiveName}</span> ·
                        Veículo: <span className="text-[var(--fg-2)]">{c.existingCampaign!.vehicleName}</span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                        <div className="space-y-1">
                          <label className="text-[10px] uppercase tracking-wider text-[var(--fg-4)]">Produto</label>
                          <div className="flex gap-1">
                            <Select value={r.productId} onValueChange={(v) => updateRow(i, { productId: v })}>
                              <SelectTrigger className="h-8 text-xs flex-1"><SelectValue placeholder="Selecione…" /></SelectTrigger>
                              <SelectContent>
                                {preview.existingProducts.map((p) => (<SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>))}
                              </SelectContent>
                            </Select>
                            <button
                              type="button"
                              onClick={() => openQuickCreate("product", i)}
                              className="h-8 w-8 flex items-center justify-center rounded border border-[var(--stroke-1)] bg-[var(--bg-1)] text-[var(--fg-3)] hover:text-[var(--tg-red)] hover:border-[var(--tg-red)] transition-colors shrink-0"
                              title="Cadastrar novo produto"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] uppercase tracking-wider text-[var(--fg-4)]">Objetivo</label>
                          <div className="flex gap-1">
                            <Select value={r.objectiveId} onValueChange={(v) => updateRow(i, { objectiveId: v })}>
                              <SelectTrigger className="h-8 text-xs flex-1"><SelectValue placeholder="Selecione…" /></SelectTrigger>
                              <SelectContent>
                                {preview.existingObjectives.filter((o) => !o.isArchived).map((o) => (<SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>))}
                              </SelectContent>
                            </Select>
                            <button
                              type="button"
                              onClick={() => openQuickCreate("objective", i)}
                              className="h-8 w-8 flex items-center justify-center rounded border border-[var(--stroke-1)] bg-[var(--bg-1)] text-[var(--fg-3)] hover:text-[var(--tg-red)] hover:border-[var(--tg-red)] transition-colors shrink-0"
                              title="Cadastrar novo objetivo"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] uppercase tracking-wider text-[var(--fg-4)]">Veículo</label>
                          <div className="flex gap-1">
                            <Select value={r.vehicleId} onValueChange={(v) => updateRow(i, { vehicleId: v })}>
                              <SelectTrigger className="h-8 text-xs flex-1"><SelectValue placeholder="Selecione…" /></SelectTrigger>
                              <SelectContent>
                                {preview.existingVehicles.filter((v) => !v.isArchived).map((v) => (<SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>))}
                              </SelectContent>
                            </Select>
                            <button
                              type="button"
                              onClick={() => openQuickCreate("vehicle", i)}
                              className="h-8 w-8 flex items-center justify-center rounded border border-[var(--stroke-1)] bg-[var(--bg-1)] text-[var(--fg-3)] hover:text-[var(--tg-red)] hover:border-[var(--tg-red)] transition-colors shrink-0"
                              title="Cadastrar novo veículo"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] uppercase tracking-wider text-[var(--fg-4)]">Nome interno</label>
                          <Input className="h-8 text-xs" value={r.name} onChange={(e) => updateRow(i, { name: e.target.value })} />
                        </div>
                      </div>
                    )
                  )}
                </div>
              );
            })}
          </div>

          {(() => {
            const willImport = preview ? rows.filter((r, i) => r && !r.ignored && isRowComplete(r) && preview.campaigns[i]?.platformCampaignId).length : 0;
            const blockedRows = preview ? rows
              .map((r, i) => ({ r, c: preview.campaigns[i] }))
              .filter(({ r, c }) => r && !r.ignored && (!isRowComplete(r) || !c?.platformCampaignId)) : [];
            return (
              <>
                <div className="flex items-center justify-between gap-3">
                  <Button variant="ghost" onClick={() => setStep(1)}>Voltar</Button>
                  <Button
                    onClick={() => setShowImportConfirm(true)}
                    disabled={confirming}
                    className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white gap-2"
                    data-testid="button-confirm-import"
                  >
                    {confirming && <Loader2 className="w-4 h-4 animate-spin" />}
                    Confirmar importação
                  </Button>
                </div>

                <Dialog open={showImportConfirm} onOpenChange={(open) => { if (!open) setShowImportConfirm(false); }}>
                  <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                      <DialogTitle>Resumo da importação</DialogTitle>
                      <DialogDescription>
                        Revise o que será importado antes de confirmar.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                      <p className="text-sm text-[var(--fg-2)]">
                        <span className="font-semibold text-emerald-700">{willImport} campanha(s)</span> serão importadas
                        {blockedRows.length > 0 && <>, <span className="font-semibold text-slate-500">{blockedRows.length}</span> serão ignoradas por dados incompletos</>}.
                        {" "}Deseja continuar?
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-lg bg-emerald-50 p-3">
                          <div className="text-xs uppercase text-emerald-700 opacity-75">Serão importadas</div>
                          <div className="text-2xl font-semibold text-emerald-700 mt-1">{willImport}</div>
                        </div>
                        <div className="rounded-lg bg-slate-100 p-3">
                          <div className="text-xs uppercase text-slate-500 opacity-75">Bloqueadas</div>
                          <div className="text-2xl font-semibold text-slate-500 mt-1">{blockedRows.length}</div>
                        </div>
                      </div>
                      {blockedRows.length > 0 && (
                        <div className="rounded-lg border border-[var(--stroke-1)] bg-[var(--bg-2)] p-3 space-y-1.5">
                          <p className="text-xs font-semibold text-[var(--fg-3)] uppercase tracking-wider">Campanhas bloqueadas por dados incompletos</p>
                          <ul className="space-y-1 max-h-48 overflow-y-auto pr-1">
                            {blockedRows.map(({ c }, idx) => (
                              <li key={idx} className="flex items-center gap-2 text-sm text-[var(--fg-2)]">
                                <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                                {c?.campaignNameRaw ?? "—"}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <p className="text-xs text-[var(--fg-4)]">
                        {blockedRows.length > 0
                          ? "Volte e complete as vinculações para importar as campanhas bloqueadas."
                          : "Todas as campanhas ativas estão prontas para importar."}
                      </p>
                    </div>
                    <DialogFooter>
                      <Button variant="ghost" onClick={() => setShowImportConfirm(false)}>Voltar e corrigir</Button>
                      <Button
                        onClick={() => { setShowImportConfirm(false); submitConfirm(false); }}
                        disabled={confirming || willImport === 0}
                        className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white gap-2"
                        data-testid="button-confirm-import-submit"
                      >
                        {confirming && <Loader2 className="w-4 h-4 animate-spin" />}
                        {willImport === 0 ? "Nada para importar" : `Importar ${willImport} campanha(s)`}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </>
            );
          })()}
        </section>
      )}
      <Dialog open={!!quickCreate} onOpenChange={(open) => { if (!open) setQuickCreate(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {quickCreate?.kind === "product" && "Cadastrar produto"}
              {quickCreate?.kind === "objective" && "Cadastrar objetivo"}
              {quickCreate?.kind === "vehicle" && "Cadastrar veículo"}
            </DialogTitle>
            <DialogDescription>
              {quickCreate?.kind === "product"
                ? `Será criado para ${client?.name ?? "este cliente"} e selecionado nesta linha.`
                : "Será adicionado à lista global da sua conta e selecionado nesta linha."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label className="text-xs uppercase tracking-wider text-[var(--fg-4)]">Nome</label>
            <Input
              autoFocus
              value={quickCreate?.name ?? ""}
              onChange={(e) => quickCreate && setQuickCreate({ ...quickCreate, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitQuickCreate(); } }}
              placeholder={
                quickCreate?.kind === "product" ? "Ex.: Reserva São Caetano Gran Resort"
                : quickCreate?.kind === "objective" ? "Ex.: Geração de leads"
                : "Ex.: Meta · Lead Form"
              }
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setQuickCreate(null)} disabled={!!quickCreate?.busy}>Cancelar</Button>
            <Button
              onClick={submitQuickCreate}
              disabled={!quickCreate?.name?.trim() || !!quickCreate?.busy}
              className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white gap-2"
            >
              {quickCreate?.busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Cadastrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Step 3: Conflict resolution */}
      {step === 3 && (
        <section className="space-y-4 max-w-2xl">
          <div className="border border-[var(--stroke-1)] bg-white rounded-2xl shadow-sm p-4 space-y-2">
            <p className="text-sm font-medium text-[var(--fg-1)]">Já existe importação para esta semana</p>
            <p className="text-xs text-[var(--fg-3)]">Os seguintes produtos já têm dados desta semana/plataforma. Sobrescrever substitui completamente.</p>
            <ul className="text-sm text-[var(--fg-2)] space-y-1 mt-2">
              {conflicts.map((c) => (<li key={c.productId}>· {c.productName}</li>))}
            </ul>
          </div>
          <div className="flex justify-between">
            <Button variant="ghost" onClick={() => { setStep(2); setConflicts([]); }}>Cancelar</Button>
            <Button onClick={() => submitConfirm(true)} disabled={confirming} className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white gap-2">
              {confirming && <Loader2 className="w-4 h-4 animate-spin" />}
              Sobrescrever
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
