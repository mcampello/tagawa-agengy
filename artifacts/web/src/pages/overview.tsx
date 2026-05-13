import { useGetOverview, useListSyncRuns, useGetSyncSettings } from "@workspace/api-client-react";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, AlertTriangle, AlertCircle, RefreshCw, CheckCircle2 } from "lucide-react";

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch { return iso; }
}

function LastMetaSyncWidget() {
  const { data: runs } = useListSyncRuns({ limit: 1 });
  const { data: settings } = useGetSyncSettings();
  const last = runs?.[0];
  const ok = last?.status === "success" || last?.status === "partial";
  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none" data-testid="widget-last-meta-sync">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)] flex-row items-center justify-between">
        <CardTitle className="text-base font-serif tracking-tight flex items-center gap-2">
          <RefreshCw className="w-4 h-4 text-[var(--tg-red)]" /> Última sincronização Meta
        </CardTitle>
        <Link href="/sync"><Button variant="outline" size="sm" data-testid="link-overview-sync">Abrir</Button></Link>
      </CardHeader>
      <CardContent className="p-4 text-sm space-y-2">
        {!last ? (
          <div className="text-[var(--fg-3)]">Nenhuma sincronização registrada ainda.</div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              {ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-red-600" />}
              <span className="font-medium">{last.clientName ?? "—"}</span>
              <span className="text-[var(--fg-4)] text-xs">sem {last.isoWeek}/{last.year} · {last.source}</span>
            </div>
            <div className="text-xs text-[var(--fg-3)]">{formatDateTime(last.startedAt)} · status {last.status}</div>
            {last.errorMessage && <div className="text-xs text-red-700 truncate">{last.errorMessage}</div>}
            {!ok && (
              <Link href={`/sync?clientId=${last.clientId}&year=${last.year}&isoWeek=${last.isoWeek}`}>
                <Button variant="outline" size="sm" data-testid="button-overview-sync-retry"><RefreshCw className="w-3 h-3 mr-1" />Tentar novamente</Button>
              </Link>
            )}
          </>
        )}
        {settings?.nextRunAt && (
          <div className="text-xs text-[var(--fg-4)] pt-1 border-t border-[var(--stroke-1)]">
            Próxima execução automática: {formatDateTime(settings.nextRunAt)}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function Overview() {
  const { data: overview, isLoading } = useGetOverview();
  const { data: allRuns } = useListSyncRuns({ limit: 200 });

  if (isLoading) {
    return <div className="flex py-12 justify-center"><Loader2 className="w-6 h-6 animate-spin text-[var(--tg-red)]" /></div>;
  }

  const cards = overview || [];
  // Build per-product latest sync map. The runs list is ordered DESC by
  // startedAt server-side, so the first run encountered for a productId is
  // the most recent — we keep that one and ignore older entries.
  const lastSyncByProduct = new Map<string, { startedAt: string; status: string; clientId: string | null; year: number | null; isoWeek: number | null }>();
  for (const r of allRuns ?? []) {
    if (!r.productId) continue;
    if (lastSyncByProduct.has(r.productId)) continue;
    lastSyncByProduct.set(r.productId, { startedAt: r.startedAt, status: r.status, clientId: r.clientId ?? null, year: r.year ?? null, isoWeek: r.isoWeek ?? null });
  }

  return (
    <div className="space-y-8">
      <header>
        <h1 className="h1">Visão Geral</h1>
        <p className="lead mt-2">Status semanal dos produtos ativos.</p>
      </header>

      <LastMetaSyncWidget />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {cards.map((card) => (
          <Link key={card.productId} href={`/produtos/${card.productId}`}>
            <Card className="hover-elevate cursor-pointer h-full transition-all border-[var(--stroke-1)] hover:border-[var(--tg-red)]">
              <CardHeader className="pb-2">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="eyebrow mb-1">{card.clientName}</div>
                    <CardTitle className="text-xl font-serif tracking-tight">{card.productName}</CardTitle>
                  </div>
                  <Badge variant="outline" className={`
                    ${card.statusColor === 'green' ? 'bg-[var(--tg-accent-matcha)]/10 text-[var(--tg-accent-matcha)] border-[var(--tg-accent-matcha)]/20' : ''}
                    ${card.statusColor === 'yellow' ? 'bg-[var(--tg-accent-gold)]/10 text-[var(--tg-accent-gold)] border-[var(--tg-accent-gold)]/20' : ''}
                    ${card.statusColor === 'red' ? 'bg-[var(--tg-red)]/10 text-[var(--tg-red)] border-[var(--tg-red)]/20' : ''}
                    ${card.statusColor === 'gray' ? 'bg-[var(--bg-3)] text-[var(--fg-3)]' : ''}
                  `}>
                    {card.currentWeekStatus === 'importada' ? 'Importada' : 
                     card.currentWeekStatus === 'sem_veiculacao' ? 'Sem veiculação' : 'Pendente'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                {(() => {
                  const ls = lastSyncByProduct.get(card.productId);
                  if (!ls) return <div className="text-xs text-[var(--fg-4)] mt-2">Sem sincronização registrada.</div>;
                  return (
                    <div className="text-xs text-[var(--fg-3)] mt-2 flex items-center gap-1" data-testid={`product-last-sync-${card.productId}`}>
                      <RefreshCw className="w-3 h-3" />
                      Última sync: {formatDateTime(ls.startedAt)} · {ls.status}
                    </div>
                  );
                })()}
                <div className="flex items-center gap-4 mt-4">
                  <div className="flex -space-x-2">
                    {(['meta', 'google', 'tiktok'] as const).map(p => {
                      const isImported = card.importedPlatforms.includes(p);
                      const colorVar = `--platform-${p}`;
                      return (
                        <div 
                          key={p}
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold border-2 border-[var(--bg-2)] ${isImported ? 'text-white' : 'bg-[var(--bg-3)] text-[var(--fg-4)]'}`}
                          style={{ backgroundColor: isImported ? `var(${colorVar})` : undefined }}
                          title={p}
                        >
                          {p.charAt(0).toUpperCase()}
                        </div>
                      )
                    })}
                  </div>
                  
                  <div className="flex ml-auto gap-3 text-sm">
                    {card.criticalAlertCount > 0 && (
                      <div className="flex items-center gap-1 text-[var(--tg-red)]">
                        <AlertCircle className="w-4 h-4" />
                        <span className="font-medium tabular-nums">{card.criticalAlertCount}</span>
                      </div>
                    )}
                    {card.warningAlertCount > 0 && (
                      <div className="flex items-center gap-1 text-[var(--tg-accent-gold)]">
                        <AlertTriangle className="w-4 h-4" />
                        <span className="font-medium tabular-nums">{card.warningAlertCount}</span>
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
        {cards.length === 0 && (
          <div className="col-span-full py-12 text-center text-[var(--fg-3)] border border-dashed rounded-lg border-[var(--stroke-1)]">
            Nenhum produto encontrado. Adicione clientes e produtos.
          </div>
        )}
      </div>
    </div>
  );
}
