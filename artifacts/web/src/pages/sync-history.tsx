import { useState } from "react";
import { Link } from "wouter";
import { useListSyncRuns, useGetSyncRun } from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChevronLeft, History, Loader2 } from "lucide-react";

function fmt(iso: string | null | undefined): string {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch { return iso; }
}

const statusLabel: Record<string, string> = {
  running: "Em execução",
  success: "Sucesso",
  failed: "Falha",
  partial: "Parcial",
};
const sourceLabel: Record<string, string> = {
  manual: "Manual",
  auto: "Automática",
  dry_run: "Pré-visualização",
};

export default function SyncHistoryPage() {
  const { data, isLoading } = useListSyncRuns({ limit: 200 });
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className="px-6 py-8 max-w-6xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><History className="w-6 h-6 text-[var(--tg-red)]" /> Histórico de sincronizações</h1>
          <p className="text-sm text-[var(--fg-3)] mt-1">Auditoria de todas as execuções (manuais, automáticas e pré-visualizações).</p>
        </div>
        <Link href="/sync"><Button variant="outline" size="sm"><ChevronLeft className="w-4 h-4 mr-1" />Voltar</Button></Link>
      </div>

      <Card className="p-0 overflow-hidden">
        {isLoading ? (
          <div className="p-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[var(--fg-3)]" /></div>
        ) : !data || data.length === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--fg-3)]">Nenhuma execução registrada ainda.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-hover)] text-left">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)]">Status</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)]">Origem</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)]">Cliente</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)]">Produto</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)]">Semana</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)]">Iniciada</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)]">Concluída</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--fg-3)]">Resumo</th>
                  <th className="px-4 py-3 text-sm"></th>
                </tr>
              </thead>
              <tbody>
                {data.map((r) => {
                  const cls = r.status === "success" ? "bg-emerald-100 text-emerald-700"
                    : r.status === "failed" ? "bg-red-100 text-red-800"
                    : r.status === "partial" ? "bg-amber-100 text-amber-800"
                    : "bg-slate-100 text-slate-700";
                  const summary = r.summary as Record<string, unknown> | null | undefined;
                  return (
                    <tr key={r.id} className="border-t border-[var(--stroke-1)]" data-testid={`row-sync-run-${r.id}`}>
                      <td className="px-4 py-3 text-sm"><span className={`text-xs px-2 py-0.5 rounded ${cls}`}>{statusLabel[r.status] ?? r.status}</span></td>
                      <td className="px-4 py-3 text-xs">{sourceLabel[r.source] ?? r.source}</td>
                      <td className="px-4 py-3 text-sm">{r.clientName ?? "—"}</td>
                      <td className="px-4 py-3 text-sm">{r.productName ?? "—"}</td>
                      <td className="px-4 py-3 text-xs">{r.year && r.isoWeek ? `${r.isoWeek}/${r.year}` : "—"}</td>
                      <td className="px-4 py-3 text-xs">{fmt(r.startedAt)}</td>
                      <td className="px-4 py-3 text-xs">{fmt(r.finishedAt)}</td>
                      <td className="px-4 py-3 text-xs">
                        {r.errorMessage ? (
                          <span className="text-red-700">{r.errorMessage}</span>
                        ) : summary ? (
                          <span className="text-[var(--fg-3)]">
                            {typeof summary["fetched"] === "number" && `${summary["fetched"]} buscadas`}
                            {typeof summary["imported"] === "number" && ` · ${summary["imported"]} importadas`}
                            {typeof summary["newCount"] === "number" && ` · ${summary["newCount"]} novas`}
                            {typeof summary["updatedCount"] === "number" && ` · ${summary["updatedCount"]} atualizadas`}
                            {typeof summary["missingCount"] === "number" && ` · ${summary["missingCount"]} faltantes`}
                          </span>
                        ) : "—"}
                      </td>
                      <td className="px-4 py-3 text-right text-sm">
                        <Button size="sm" variant="ghost" onClick={() => setOpenId(r.id)} data-testid={`button-detail-${r.id}`}>Ver detalhes</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Dialog open={!!openId} onOpenChange={(v) => { if (!v) setOpenId(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Detalhes da execução</DialogTitle></DialogHeader>
          {openId && <RunDetail id={openId} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RunDetail({ id }: { id: string }) {
  const { data, isLoading } = useGetSyncRun(id);
  if (isLoading || !data) return <div className="p-6 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[var(--fg-3)]" /></div>;
  const summary = data.summary as Record<string, unknown> | null | undefined;
  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Status" value={statusLabel[data.status] ?? data.status} />
        <Field label="Origem" value={sourceLabel[data.source] ?? data.source} />
        <Field label="Cliente" value={data.clientName ?? "—"} />
        <Field label="Produto" value={data.productName ?? "—"} />
        <Field label="Semana" value={data.year && data.isoWeek ? `${data.isoWeek}/${data.year}` : "—"} />
        <Field label="Plataforma" value={data.platform} />
        <Field label="Iniciada" value={fmt(data.startedAt)} />
        <Field label="Concluída" value={fmt(data.finishedAt)} />
      </div>
      {data.errorMessage && (
        <div className="bg-[var(--tg-red-wash)] border border-[#F8C9D4] rounded-xl p-3 text-[var(--tg-red-deep)] text-xs">
          <div className="font-medium mb-1">Erro</div>
          {data.errorMessage}
        </div>
      )}
      {summary && <DiffSections summary={summary} />}
      {data.year && data.isoWeek && data.clientId && (
        <div className="pt-2 flex gap-2 flex-wrap">
          <Link href={`/sync?clientId=${data.clientId}&platform=${data.platform}&year=${data.year}&isoWeek=${data.isoWeek}${data.productId ? `&productId=${data.productId}` : ""}`}>
            <Button size="sm" variant="outline" data-testid="button-reprocess-run">Reprocessar esta semana</Button>
          </Link>
          <Link href={`/clientes/${data.clientId}/importar?fromSync=1&platform=${data.platform}&year=${data.year}&isoWeek=${data.isoWeek}`}>
            <Button size="sm" variant="ghost" data-testid="button-reopen-run">Reabrir no assistente</Button>
          </Link>
        </div>
      )}
    </div>
  );
}

function fmtNum(n: unknown): string {
  if (typeof n !== "number" || !isFinite(n)) return "—";
  return n.toLocaleString("pt-BR");
}
function fmtMoney(n: unknown): string {
  if (typeof n !== "number" || !isFinite(n)) return "—";
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function fmtPct(n: unknown): string {
  if (typeof n !== "number" || !isFinite(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(1)}%`;
}

interface DiffRow {
  platformCampaignId?: string;
  campaignNameRaw?: string;
  spend?: number;
  impressions?: number;
  conversions?: number;
  prevSpend?: number | null;
  prevImpressions?: number | null;
  prevConversions?: number | null;
  deltaSpendPct?: number | null;
  deltaConversionsPct?: number | null;
}

function DiffSections({ summary }: { summary: Record<string, unknown> }) {
  const totals = summary["totals"] as Record<string, unknown> | undefined;
  const newC = (summary["newCampaigns"] as DiffRow[] | undefined) ?? [];
  const updC = (summary["updatedCampaigns"] as DiffRow[] | undefined) ?? [];
  const misC = (summary["missingCampaigns"] as DiffRow[] | undefined) ?? [];
  const warns = (summary["warnings"] as string[] | undefined) ?? [];
  return (
    <div className="space-y-3">
      {totals && (
        <div className="bg-[var(--bg-hover)] rounded p-3 grid grid-cols-2 md:grid-cols-4 gap-3">
          <Field label="Investimento" value={fmtMoney(totals["spend"])} />
          <Field label="Impressões" value={fmtNum(totals["impressions"])} />
          <Field label="Cliques" value={fmtNum(totals["clicks"])} />
          <Field label="Conversões" value={fmtNum(totals["conversions"])} />
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl p-2"><div className="font-medium text-emerald-800">{newC.length} novas</div></div>
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-2"><div className="font-medium text-amber-800">{updC.length} atualizadas</div></div>
        <div className="bg-[var(--tg-red-wash)] border border-[#F8C9D4] rounded-xl p-2"><div className="font-medium text-[var(--tg-red-deep)]">{misC.length} faltantes</div></div>
      </div>
      {warns.length > 0 && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3">
          <div className="text-xs font-medium text-amber-800 mb-1">Avisos</div>
          <ul className="text-xs text-amber-900 list-disc pl-4 space-y-0.5">
            {warns.slice(0, 20).map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}
      {newC.length > 0 && <DiffTable title="Novas campanhas" rows={newC} variant="new" />}
      {updC.length > 0 && <DiffTable title="Campanhas atualizadas" rows={updC} variant="upd" />}
      {misC.length > 0 && <DiffTable title="Campanhas faltantes" rows={misC} variant="mis" />}
    </div>
  );
}

function DiffTable({ title, rows, variant }: { title: string; rows: DiffRow[]; variant: "new" | "upd" | "mis" }) {
  return (
    <div className="border border-[var(--stroke-1)] rounded-2xl overflow-hidden">
      <div className="px-3 py-2 bg-[var(--bg-hover)] text-xs font-medium">{title}</div>
      <div className="overflow-x-auto max-h-64">
        <table className="w-full text-xs">
          <thead className="bg-[var(--bg-hover)] text-left sticky top-0">
            <tr>
              <th className="px-2 py-1 font-medium">Campanha</th>
              <th className="px-2 py-1 font-medium text-right">Investimento</th>
              {variant !== "new" && <th className="px-2 py-1 font-medium text-right">Anterior</th>}
              {variant === "upd" && <th className="px-2 py-1 font-medium text-right">Δ</th>}
              <th className="px-2 py-1 font-medium text-right">Conversões</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.platformCampaignId ?? i} className="border-t border-[var(--stroke-1)]">
                <td className="px-2 py-1">{r.campaignNameRaw ?? "—"}</td>
                <td className="px-2 py-1 text-right">{fmtMoney(r.spend)}</td>
                {variant !== "new" && <td className="px-2 py-1 text-right text-[var(--fg-3)]">{fmtMoney(r.prevSpend)}</td>}
                {variant === "upd" && <td className="px-2 py-1 text-right">{fmtPct(r.deltaSpendPct)}</td>}
                <td className="px-2 py-1 text-right">{fmtNum(r.conversions)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-[var(--fg-4)] uppercase">{label}</div>
      <div className="text-sm">{value}</div>
    </div>
  );
}
