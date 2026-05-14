import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  useListClients,
  useListProducts,
  useGetSyncSettings,
  useUpdateSyncSettings,
  useListSyncRuns,
  previewImportFromSource,
} from "@workspace/api-client-react";
import type { Client, Product, PreviewFromSourceResponse, SyncSettings } from "@workspace/api-client-react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Loader2, RefreshCw, AlertCircle, CheckCircle2, ChevronRight, History, Settings as SettingsIcon, Lock } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const WINDOW_LABELS: Record<string, string> = {
  previous_week: "Semana anterior",
  last_two_weeks: "Últimas 2 semanas",
  current_week: "Semana atual",
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch { return iso; }
}

function tokenStatusBadge(s: SyncSettings) {
  const status = s.tokenStatus;
  if (status === "ok") return <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-700"><CheckCircle2 className="w-3 h-3" />Token OK</span>;
  if (status === "expiring_soon") return <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-800"><AlertCircle className="w-3 h-3" />Token expirando</span>;
  if (status === "invalid") return <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-red-100 text-red-800"><AlertCircle className="w-3 h-3" />Token inválido</span>;
  return <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700">Token não verificado</span>;
}

function currentIsoWeek(): { year: number; isoWeek: number } {
  const d = new Date();
  const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { year: dt.getUTCFullYear(), isoWeek: week };
}

function isoWeeksInYear(year: number): number {
  const jan1Day = new Date(Date.UTC(year, 0, 1)).getUTCDay();
  const dec31Day = new Date(Date.UTC(year, 11, 31)).getUTCDay();
  return jan1Day === 4 || dec31Day === 4 ? 53 : 52;
}

function previousIsoWeek(w: { year: number; isoWeek: number }): { year: number; isoWeek: number } {
  if (w.isoWeek > 1) return { year: w.year, isoWeek: w.isoWeek - 1 };
  return { year: w.year - 1, isoWeek: isoWeeksInYear(w.year - 1) };
}

const MONTHS_PT = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function getIsoWeekFromDate(d: Date): { year: number; week: number } {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((x.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { year: x.getUTCFullYear(), week };
}

// Convert Month (1-12) + Week-of-month (1-5) → ISO year+week.
// Uses the Thursday of the desired week-of-month as anchor (ISO weeks are
// identified by the year of their Thursday).
function monthWeekToIso(year: number, month: number, weekOfMonth: number): { isoYear: number; isoWeek: number } {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dayInMonth = Math.min((weekOfMonth - 1) * 7 + 4, lastDay);
  const ref = new Date(Date.UTC(year, month - 1, dayInMonth));
  const { year: isoYear, week: isoWeek } = getIsoWeekFromDate(ref);
  return { isoYear, isoWeek };
}

// Inverse: given ISO year+week, derive (calendar year, month, week-of-month)
// from the Thursday of that ISO week so the form pre-fills consistently.
function isoToMonthWeek(isoYear: number, isoWeek: number): { year: number; month: number; weekOfMonth: number } {
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const mondayWeek1 = new Date(jan4);
  mondayWeek1.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));
  const thursday = new Date(mondayWeek1);
  thursday.setUTCDate(mondayWeek1.getUTCDate() + (isoWeek - 1) * 7 + 3);
  const y = thursday.getUTCFullYear();
  const m = thursday.getUTCMonth() + 1;
  const day = thursday.getUTCDate();
  return { year: y, month: m, weekOfMonth: Math.min(5, Math.max(1, Math.ceil(day / 7))) };
}

function weeksInMonth(year: number, month: number): number {
  // Count distinct ISO weeks whose Thursday falls in this month — bounded 4–5.
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const seen = new Set<string>();
  for (let d = 1; d <= lastDay; d++) {
    const ref = new Date(Date.UTC(year, month - 1, d));
    const { year: y, week: w } = getIsoWeekFromDate(ref);
    seen.add(`${y}-${w}`);
  }
  return Math.max(4, Math.min(5, seen.size));
}

function pctText(v: number | null | undefined): string {
  if (v == null || isNaN(v)) return "—";
  const sign = v > 0 ? "+" : "";
  return `${sign}${v.toFixed(1)}%`;
}

function pctClass(v: number | null | undefined): string {
  if (v == null || isNaN(v)) return "text-[var(--fg-4)]";
  if (v > 0) return "text-emerald-600";
  if (v < 0) return "text-red-600";
  return "text-[var(--fg-3)]";
}

export default function SyncPage() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const { data: settings, refetch: refetchSettings } = useGetSyncSettings();
  const { data: clients } = useListClients();
  const { data: products } = useListProducts();
  const { data: recent } = useListSyncRuns({ limit: 5 });
  const updateSettings = useUpdateSyncSettings();

  const eligibleClients = useMemo(
    () => (clients ?? []).filter((c: Client) => c.metaAdAccountId && c.metaAutoSyncEnabled !== false),
    [clients],
  );

  const cur = currentIsoWeek();
  const prev = previousIsoWeek(cur);
  // Hydrate initial state from URL query params so that "Tentar novamente"
  // / "Reprocessar esta semana" deep-links from the overview widget and the
  // history detail dialog land on a pre-filled form. The form lets the user
  // pick Mês + Semana do mês (1..N), but we always send year+isoWeek to the
  // API — they are derived from monthWeekToIso().
  const url = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const initialIso = {
    year: Number(url.get("year")) || prev.year,
    isoWeek: Number(url.get("isoWeek")) || prev.isoWeek,
  };
  const initialMW = isoToMonthWeek(initialIso.year, initialIso.isoWeek);
  const [selectedClientId, setSelectedClientId] = useState<string>(url.get("clientId") ?? "");
  const [selectedProductId, setSelectedProductId] = useState<string>(url.get("productId") ?? "");
  const [calYear, setCalYear] = useState<number>(initialMW.year);
  const [calMonth, setCalMonth] = useState<number>(initialMW.month);
  const [weekOfMonth, setWeekOfMonth] = useState<number>(initialMW.weekOfMonth);
  const { isoYear: year, isoWeek } = useMemo(
    () => monthWeekToIso(calYear, calMonth, weekOfMonth),
    [calYear, calMonth, weekOfMonth],
  );
  const maxWeekOfMonth = useMemo(() => weeksInMonth(calYear, calMonth), [calYear, calMonth]);
  const [preview, setPreview] = useState<PreviewFromSourceResponse | null>(null);
  const [showSyncConfirm, setShowSyncConfirm] = useState(false);

  const clientProducts = useMemo(
    () => (products ?? []).filter((p: Product) => p.clientId === selectedClientId),
    [products, selectedClientId],
  );

  const previewMut = useMutation({
    mutationFn: async () => {
      return previewImportFromSource({
        clientId: selectedClientId,
        productId: selectedProductId || undefined,
        platform: "meta" as const,
        year,
        isoWeek,
        dryRun: true,
      });
    },
    onSuccess: (data) => {
      setPreview(data);
      toast({ title: "Pré-visualização concluída", description: `${data.diff.newCampaigns.length} novas, ${data.diff.updatedCampaigns.length} atualizadas, ${data.diff.missingCampaigns.length} faltantes.` });
    },
    onError: (err: unknown) => {
      const msg = (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data?.message ?? (err as Error).message;
      toast({ title: "Falha ao buscar dados da Meta", description: msg, variant: "destructive" });
    },
  });

  const confirmMut = useMutation({
    mutationFn: async () => {
      return previewImportFromSource({
        clientId: selectedClientId,
        productId: selectedProductId || undefined,
        platform: "meta" as const,
        year,
        isoWeek,
        dryRun: false,
      });
    },
    onSuccess: (data) => {
      setPreview(data);
      const anyData = data as typeof data & { persisted?: { imported: number; skipped: number } | null };
      const imported = anyData.persisted?.imported ?? 0;
      const skipped = anyData.persisted?.skipped ?? 0;
      let desc = `${imported} campanha(s) importada(s)`;
      if (skipped > 0) desc += `, ${skipped} ignorada(s) por dados incompletos`;
      if (data.diff.missingCampaigns.length > 0) desc += ". Algumas campanhas estão faltando.";
      toast({ title: "Sincronização aplicada", description: desc });
    },
    onError: (err: unknown) => {
      const msg = (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data?.message ?? (err as Error).message;
      toast({ title: "Falha ao confirmar sincronização", description: msg, variant: "destructive" });
    },
  });

  function discardPreview() {
    setPreview(null);
  }

  const totals = preview?.diff.totals;

  return (
    <div className="px-6 py-8 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><RefreshCw className="w-6 h-6 text-[var(--tg-red)]" /> Sincronização Meta</h1>
          <p className="text-sm text-[var(--fg-3)] mt-1">Puxe dados de campanhas direto da API da Meta sem CSV.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/sync/historico"><Button variant="outline" size="sm" data-testid="link-sync-history"><History className="w-4 h-4 mr-1" />Histórico</Button></Link>
          <Link href="/sync/configuracoes"><Button variant="outline" size="sm" data-testid="link-sync-settings"><SettingsIcon className="w-4 h-4 mr-1" />Configurações</Button></Link>
        </div>
      </div>

      {settings && (
        <Card className="p-4 flex flex-wrap items-center gap-4">
          {tokenStatusBadge(settings)}
          <div className="text-sm">
            <span className="text-[var(--fg-3)]">Próxima execução automática:</span>{" "}
            <span className="font-medium">{formatDateTime(settings.nextRunAt)}</span>
          </div>
          <div className="text-sm">
            <span className="text-[var(--fg-3)]">Janela:</span>{" "}
            <span className="font-medium">{WINDOW_LABELS[settings.autoSyncWindow] ?? settings.autoSyncWindow}</span>
          </div>
          <div className="text-sm">
            <span className="text-[var(--fg-3)]">Clientes elegíveis:</span>{" "}
            <span className="font-medium">{eligibleClients.length}</span>
          </div>
          {settings.tokenStatusMessage && <div className="text-xs text-[var(--fg-4)] w-full">{settings.tokenStatusMessage}</div>}
        </Card>
      )}

      <Card className="p-5 space-y-4">
        <h2 className="font-semibold text-lg">Pré-visualização sob demanda</h2>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs text-[var(--fg-3)] mb-1">Cliente</label>
            <select
              value={selectedClientId}
              onChange={(e) => { setSelectedClientId(e.target.value); setSelectedProductId(""); }}
              className="w-full h-11 border border-[var(--stroke-strong)] rounded-xl px-4 bg-white text-sm focus:outline-none focus:border-[var(--fg-1)] focus:ring-2 focus:ring-[var(--fg-1)]/10"
              data-testid="select-sync-client"
            >
              <option value="">Selecione...</option>
              {eligibleClients.map((c: Client) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            {eligibleClients.length === 0 && (
              <div className="text-xs text-amber-700 mt-1">Nenhum cliente com ad_account_id configurado.</div>
            )}
          </div>
          <div>
            <label className="block text-xs text-[var(--fg-3)] mb-1">Produto (opcional)</label>
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              disabled={!selectedClientId}
              className="w-full h-11 border border-[var(--stroke-strong)] rounded-xl px-4 bg-white text-sm focus:outline-none focus:border-[var(--fg-1)] focus:ring-2 focus:ring-[var(--fg-1)]/10 disabled:opacity-50"
              data-testid="select-sync-product"
            >
              <option value="">Todos os produtos</option>
              {clientProducts.map((p: Product) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[var(--fg-3)] mb-1">Mês</label>
            <select
              value={`${calYear}-${calMonth}`}
              onChange={(e) => {
                const [y, m] = e.target.value.split("-").map(Number);
                setCalYear(y!); setCalMonth(m!);
                setWeekOfMonth((w) => Math.min(w, weeksInMonth(y!, m!)));
              }}
              className="w-full h-11 border border-[var(--stroke-strong)] rounded-xl px-4 bg-white text-sm focus:outline-none focus:border-[var(--fg-1)] focus:ring-2 focus:ring-[var(--fg-1)]/10"
              data-testid="select-sync-month"
            >
              {(() => {
                const opts: { y: number; m: number }[] = [];
                const now = new Date();
                for (let i = 0; i < 24; i++) {
                  const d = new Date(now.getUTCFullYear(), now.getUTCMonth() - i, 1);
                  opts.push({ y: d.getFullYear(), m: d.getMonth() + 1 });
                }
                return opts.map(({ y, m }) => (
                  <option key={`${y}-${m}`} value={`${y}-${m}`}>{MONTHS_PT[m - 1]} / {y}</option>
                ));
              })()}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[var(--fg-3)] mb-1">Semana do mês</label>
            <select
              value={weekOfMonth}
              onChange={(e) => setWeekOfMonth(Number(e.target.value))}
              className="w-full h-11 border border-[var(--stroke-strong)] rounded-xl px-4 bg-white text-sm focus:outline-none focus:border-[var(--fg-1)] focus:ring-2 focus:ring-[var(--fg-1)]/10"
              data-testid="select-sync-week-of-month"
            >
              {Array.from({ length: maxWeekOfMonth }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>{w}ª semana</option>
              ))}
            </select>
            <div className="text-[10px] text-[var(--fg-4)] mt-0.5">Semana ISO {isoWeek}/{year}</div>
          </div>
          <div className="flex items-end">
            <Button
              disabled={!selectedClientId || previewMut.isPending}
              onClick={() => previewMut.mutate()}
              className="w-full"
              data-testid="button-sync-preview"
            >
              {previewMut.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <RefreshCw className="w-4 h-4 mr-1" />}
              Buscar dados
            </Button>
          </div>
        </div>

        {preview && (
          <div className="space-y-4 pt-2">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              <SummaryStat label="Novas" value={preview.diff.newCampaigns.length} tone="emerald" />
              <SummaryStat label="Atualizadas" value={preview.diff.updatedCampaigns.length} tone="sky" />
              <SummaryStat label="Faltantes" value={preview.diff.missingCampaigns.length} tone="amber" />
            </div>

            {preview.warnings.length > 0 && (
              <div className="text-xs bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3 text-[#92400E]">
                {preview.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
              </div>
            )}

            <DiffSection title="Novas campanhas" rows={preview.diff.newCampaigns} kind="new" />
            <DiffSection title="Campanhas atualizadas" rows={preview.diff.updatedCampaigns} kind="updated" />
            <DiffSection title="Campanhas faltantes" rows={preview.diff.missingCampaigns} kind="missing" />

            <div className="flex flex-wrap justify-between items-center gap-3 pt-3 border-t border-[var(--stroke-1)]">
              <div className="text-xs text-[var(--fg-3)]">
                Período: {preview.weekStart} → {preview.weekEnd} (semana {preview.isoWeek}/{preview.year}) ·{" "}
                {preview.diff.baselineYear && preview.diff.baselineIsoWeek
                  ? `Comparado com semana ${preview.diff.baselineIsoWeek}/${preview.diff.baselineYear}`
                  : "Sem importação anterior para comparação"}
              </div>
              <div className="flex gap-2">
                <Button variant="outline" onClick={discardPreview} data-testid="button-discard-preview">Descartar</Button>
                <Button
                  variant="outline"
                  disabled={confirmMut.isPending || preview.diff.newCampaigns.length === 0 && preview.diff.updatedCampaigns.length === 0}
                  onClick={() => setShowSyncConfirm(true)}
                  data-testid="button-sync-now"
                >
                  {confirmMut.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <CheckCircle2 className="w-4 h-4 mr-1" />}
                  Sincronizar agora (campanhas mapeadas)
                </Button>
                <Button
                  data-testid="button-go-confirm"
                  onClick={() => {
                    if (!preview || !selectedClientId) return;
                    try {
                      sessionStorage.setItem(
                        `tagawa:sync-preview:${selectedClientId}`,
                        JSON.stringify({ preview, savedAt: Date.now() }),
                      );
                    } catch { /* quota / private mode — fallback to upload page */ }
                    navigate(`/clientes/${selectedClientId}/importar?fromSync=1&platform=meta&year=${year}&isoWeek=${isoWeek}`);
                  }}
                >
                  Mapear e confirmar manualmente<ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>

              {(() => {
                const mappedCount = preview.campaigns.filter((c) => !!c.existingCampaign).length;
                const blockedCampaigns = preview.campaigns.filter((c) => !c.existingCampaign);
                return (
                  <Dialog open={showSyncConfirm} onOpenChange={(open) => { if (!open) setShowSyncConfirm(false); }}>
                    <DialogContent className="sm:max-w-lg">
                      <DialogHeader>
                        <DialogTitle>Resumo da sincronização</DialogTitle>
                        <DialogDescription>
                          Revise o que será importado antes de confirmar.
                        </DialogDescription>
                      </DialogHeader>
                      <div className="space-y-4">
                        <p className="text-sm text-[var(--fg-2)]">
                          <span className="font-semibold text-emerald-700">{mappedCount} campanha(s)</span> serão importadas
                          {blockedCampaigns.length > 0 && <>, <span className="font-semibold text-slate-500">{blockedCampaigns.length}</span> serão ignoradas por dados incompletos</>}.
                          {" "}Deseja continuar?
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="rounded-lg bg-emerald-50 p-3">
                            <div className="text-xs uppercase text-emerald-700 opacity-75">Serão importadas</div>
                            <div className="text-2xl font-semibold text-emerald-700 mt-1">{mappedCount}</div>
                          </div>
                          <div className="rounded-lg bg-slate-100 p-3">
                            <div className="text-xs uppercase text-slate-500 opacity-75">Bloqueadas</div>
                            <div className="text-2xl font-semibold text-slate-500 mt-1">{blockedCampaigns.length}</div>
                          </div>
                        </div>
                        {blockedCampaigns.length > 0 && (
                          <div className="rounded-lg border border-[var(--stroke-1)] bg-[var(--bg-2)] p-3 space-y-1.5">
                            <p className="text-xs font-semibold text-[var(--fg-3)] uppercase tracking-wider">Campanhas bloqueadas por dados incompletos</p>
                            <ul className="space-y-1 max-h-48 overflow-y-auto pr-1">
                              {blockedCampaigns.map((c) => (
                                <li key={c.platformCampaignId} className="flex items-center gap-2 text-sm text-[var(--fg-2)]">
                                  <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                                  {c.campaignNameRaw}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        <p className="text-xs text-[var(--fg-4)]">
                          {blockedCampaigns.length > 0
                            ? 'Use "Mapear e confirmar manualmente" para vincular as campanhas bloqueadas.'
                            : "Todas as campanhas estão mapeadas e prontas para importar."}
                        </p>
                      </div>
                      <DialogFooter>
                        <Button variant="ghost" onClick={() => setShowSyncConfirm(false)}>Cancelar</Button>
                        <Button
                          onClick={() => { setShowSyncConfirm(false); confirmMut.mutate(); }}
                          disabled={confirmMut.isPending || mappedCount === 0}
                          className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white gap-2"
                          data-testid="button-sync-confirm-submit"
                        >
                          {confirmMut.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                          {mappedCount === 0 ? "Nada para importar" : `Sincronizar ${mappedCount} campanha(s)`}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                );
              })()}
            </div>
          </div>
        )}
      </Card>

      {recent && recent.length > 0 && (
        <Card className="p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold">Execuções recentes</h3>
            <Link href="/sync/historico"><Button variant="ghost" size="sm">Ver tudo</Button></Link>
          </div>
          <div className="space-y-1">
            {recent.slice(0, 5).map((r) => (
              <div key={r.id} className="flex items-center justify-between text-sm py-1.5 border-b border-[var(--stroke-1)] last:border-0">
                <div className="flex items-center gap-2">
                  <StatusDot status={r.status} />
                  <span className="font-medium">{r.clientName ?? "—"}</span>
                  {r.year && r.isoWeek && <span className="text-[var(--fg-4)] text-xs">sem {r.isoWeek}/{r.year}</span>}
                </div>
                <div className="text-xs text-[var(--fg-3)]">{r.source} · {formatDateTime(r.startedAt)}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function SummaryStat({ label, value, tone }: { label: string; value: string | number; tone: "emerald" | "sky" | "amber" | "default" | "locked" }) {
  const toneClass = tone === "emerald" ? "bg-emerald-50 text-emerald-700"
    : tone === "sky" ? "bg-sky-50 text-sky-700"
    : tone === "amber" ? "bg-amber-50 text-amber-800"
    : tone === "locked" ? "bg-slate-100 text-slate-500"
    : "bg-[var(--bg-hover)] text-[var(--fg-1)]";
  return (
    <div className={`rounded-lg p-3 ${toneClass}`}>
      <div className="text-xs uppercase opacity-75">{label}</div>
      <div className="text-xl font-semibold mt-1">{value}</div>
    </div>
  );
}

function StatusDot({ status }: { status: string }) {
  const cls = status === "success" ? "bg-emerald-500"
    : status === "failed" ? "bg-red-500"
    : status === "partial" ? "bg-amber-500"
    : "bg-slate-400";
  return <span className={`w-2 h-2 rounded-full ${cls}`} />;
}

interface DiffRow {
  platformCampaignId: string;
  campaignNameRaw: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  prevSpend?: number | null;
  prevImpressions?: number | null;
  prevConversions?: number | null;
  deltaSpendPct?: number | null;
  deltaImpressionsPct?: number | null;
  deltaConversionsPct?: number | null;
}

function DiffSection({ title, rows, kind }: { title: string; rows: DiffRow[]; kind: "new" | "updated" | "missing" }) {
  if (rows.length === 0) return null;
  return (
    <div>
      <div className="text-sm font-medium mb-2">{title} <span className="text-[var(--fg-4)]">({rows.length})</span></div>
      <div className="overflow-x-auto rounded-2xl border border-[var(--stroke-1)]">
        <table className="w-full text-sm">
          <thead className="bg-[var(--bg-hover)]">
            <tr className="text-left">
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)]">Campanha</th>
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)] text-right">Investimento</th>
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)] text-right">Impressões</th>
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)] text-right">Conversões</th>
              {kind === "updated" && <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)] text-right">Δ Investimento</th>}
              {kind === "updated" && <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)] text-right">Δ Conversões</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.platformCampaignId} className="border-t border-[var(--stroke-1)]">
                <td className="px-4 py-3 text-sm">
                  <div className="font-mono text-xs text-[var(--fg-4)]">{r.platformCampaignId}</div>
                  <div className="truncate max-w-md">{r.campaignNameRaw}</div>
                </td>
                <td className="px-4 py-3 text-right text-sm tabular-nums">R$ {r.spend.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td className="px-4 py-3 text-right text-sm tabular-nums">{r.impressions.toLocaleString("pt-BR")}</td>
                <td className="px-4 py-3 text-right text-sm tabular-nums">{r.conversions.toLocaleString("pt-BR")}</td>
                {kind === "updated" && <td className={`px-3 py-1.5 text-right tabular-nums ${pctClass(r.deltaSpendPct)}`}>{pctText(r.deltaSpendPct)}</td>}
                {kind === "updated" && <td className={`px-3 py-1.5 text-right tabular-nums ${pctClass(r.deltaConversionsPct)}`}>{pctText(r.deltaConversionsPct)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
