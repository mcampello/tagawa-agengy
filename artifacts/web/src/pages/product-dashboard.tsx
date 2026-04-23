import { useGetProduct, useListWeeks, useGetPerformance, useListAlerts, usePersistAlerts, getGetProductQueryKey, getListWeeksQueryKey, getGetPerformanceQueryKey } from "@workspace/api-client-react";
import { Link, useRoute } from "wouter";
import { useState, useEffect, useRef } from "react";
import { Loader2, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRightPanel } from "@/components/shell/RightPanelContext";
import { formatWeek } from "@/lib/format";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbSeparator, BreadcrumbPage } from "@/components/ui/breadcrumb";
import { computeDeterministicAlerts } from "@/lib/alerts";

import KpiGrid from "@/components/perf/KpiGrid";
import TimeseriesChart from "@/components/perf/TimeseriesChart";
import PlatformBreakdown from "@/components/perf/PlatformBreakdown";
import CampaignsTable from "@/components/perf/CampaignsTable";
import CrossPlatformAnalysis from "@/components/perf/CrossPlatformAnalysis";
import InsightsPanel from "@/components/perf/InsightsPanel";
import AlertsPanel from "@/components/perf/AlertsPanel";
import DataMissingBand from "@/components/perf/DataMissingBand";

export default function ProductDashboard() {
  const [, params] = useRoute("/produtos/:productId");
  const productId = params?.productId || "";
  
  const { data: product } = useGetProduct(productId, { query: { enabled: !!productId, queryKey: getGetProductQueryKey(productId) } });
  const { data: weeks, isLoading: isLoadingWeeks } = useListWeeks({ productId }, { query: { enabled: !!productId, queryKey: getListWeeksQueryKey({ productId }) } });
  
  const sortedWeeks = (weeks || []).sort((a, b) => b.year - a.year || b.isoWeek - a.isoWeek);
  const latestWeekId = sortedWeeks.length > 0 ? sortedWeeks[0].id : undefined;
  
  const [selectedWeekId, setSelectedWeekId] = useState<string | undefined>();

  useEffect(() => {
    if (!selectedWeekId && latestWeekId) {
      setSelectedWeekId(latestWeekId);
    }
  }, [latestWeekId, selectedWeekId]);

  const { data: performance, isLoading: isLoadingPerf } = useGetPerformance(
    { productId, weekId: selectedWeekId },
    { query: { enabled: !!productId && !!selectedWeekId, queryKey: getGetPerformanceQueryKey({ productId, weekId: selectedWeekId ?? undefined }) } }
  );

  const persistAlerts = usePersistAlerts();
  const alertsComputedRef = useRef<Record<string, boolean>>({});

  const { open: openRightPanel, close: closeRightPanel, isOpen: rightPanelOpen } = useRightPanel();

  // Close the right panel whenever we leave this page so the AI panel doesn't
  // linger over unrelated screens.
  useEffect(() => () => closeRightPanel(), [closeRightPanel]);

  useEffect(() => {
    if (performance && selectedWeekId && !alertsComputedRef.current[selectedWeekId]) {
      const computed = computeDeterministicAlerts(performance);
      if (computed.length > 0) {
        persistAlerts.mutate({ data: { productId, weekId: selectedWeekId, alerts: computed } });
      }
      alertsComputedRef.current[selectedWeekId] = true;
    }
  }, [performance, selectedWeekId, productId, persistAlerts]);

  if (isLoadingWeeks) {
    return <div className="flex py-12 justify-center"><Loader2 className="w-6 h-6 animate-spin text-[var(--tg-red)]" /></div>;
  }

  return (
    <div className="space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
        <div className="space-y-5">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild><Link href="/clientes">Clientes</Link></BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="font-serif" />
              <BreadcrumbItem>
                <BreadcrumbLink asChild><Link href={`/clientes/${product?.clientId}/produtos`}>{product?.clientName || '...'}</Link></BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="font-serif" />
              <BreadcrumbItem>
                <BreadcrumbPage>{product?.name || '...'}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>

          <div className="space-y-2">
            <h1 className="font-serif font-medium tracking-tight text-[24px] sm:text-[28px] lg:text-[34px] leading-[1.1] text-[var(--fg-1)]">Painel Analítico</h1>
            <p className="text-sm text-[var(--fg-3)] max-w-prose">Visão detalhada do desempenho de mídia para {product?.name || 'este produto'}.</p>
          </div>
        </div>

        <div className="flex items-end gap-2">
          {product?.clientId && (
            <Button asChild variant="outline" size="default" className="h-10 gap-2">
              <Link href={`/clientes/${product.clientId}/importar`}>
                <Upload className="w-4 h-4" />
                Importar semana
              </Link>
            </Button>
          )}
          {selectedWeekId && (
            <Button
              variant={rightPanelOpen ? "default" : "outline"}
              size="default"
              className="h-10 gap-2"
              onClick={() => {
                if (rightPanelOpen) closeRightPanel();
                else openRightPanel({
                  title: "Análise IA",
                  content: (
                    <InsightsPanel
                      productId={productId}
                      weekId={selectedWeekId}
                      contextData={performance ? { kpis: performance.kpis, platforms: performance.platforms } : {}}
                    />
                  ),
                });
              }}
            >
              <Sparkles className="w-4 h-4" />
              Análise IA
            </Button>
          )}
          {sortedWeeks.length > 0 && (
          <div className="w-[280px]">
            <Select value={selectedWeekId} onValueChange={setSelectedWeekId}>
              <SelectTrigger className="bg-[var(--bg-2)] border-[var(--stroke-1)] h-10">
                <SelectValue placeholder="Selecione a semana" />
              </SelectTrigger>
              <SelectContent>
                {sortedWeeks.map(w => (
                  <SelectItem key={w.id} value={w.id}>
                    {formatWeek(w.isoWeek, w.weekStart, w.weekEnd)}
                    {w.status !== 'importada' && ` (${w.status})`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          )}
        </div>
      </div>

      {selectedWeekId && (
        <DataMissingBand weeks={sortedWeeks} selectedWeekId={selectedWeekId} productId={productId} clientId={product?.clientId} />
      )}

      {!selectedWeekId && (
        <div className="py-16 text-center border border-dashed border-[var(--stroke-1)] rounded-lg text-[var(--fg-3)]">
          Nenhuma semana importada ainda. Importe dados para visualizar o painel.
        </div>
      )}

      {selectedWeekId && isLoadingPerf && (
        <div className="flex py-24 justify-center"><Loader2 className="w-8 h-8 animate-spin text-[var(--tg-red)]" /></div>
      )}

      {selectedWeekId && performance && !isLoadingPerf && (
        <div className="space-y-8 animate-in fade-in duration-500">
          <KpiGrid kpis={performance.kpis} />
          
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2">
              <TimeseriesChart data={performance.timeseries} />
            </div>
            <div>
              <PlatformBreakdown data={performance.platforms} />
            </div>
          </div>

          <CrossPlatformAnalysis campaigns={performance.campaigns} />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2">
              <CampaignsTable data={performance.campaigns} />
            </div>
            <div className="space-y-5">
              <AlertsPanel productId={productId} weekId={selectedWeekId} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
