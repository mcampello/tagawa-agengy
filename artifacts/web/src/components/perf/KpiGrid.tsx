import { PerformanceKpis, KpiVariation } from "@workspace/api-client-react";
import { formatCurrency, formatPercent, formatNumber } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";

interface KpiGridProps {
  kpis: PerformanceKpis;
}

export default function KpiGrid({ kpis }: KpiGridProps) {
  const renderKpi = (label: string, kpi: KpiVariation, formatter: (val: number | null | undefined) => string, inverseGood = false) => {
    const isUp = kpi.deltaPct && kpi.deltaPct > 0;
    const isDown = kpi.deltaPct && kpi.deltaPct < 0;
    
    let colorClass = "text-[var(--fg-3)]";
    if (kpi.deltaPct) {
      if (inverseGood) {
        colorClass = isDown ? "text-[var(--tg-accent-matcha)]" : "text-[var(--tg-red)]";
      } else {
        colorClass = isUp ? "text-[var(--tg-accent-matcha)]" : "text-[var(--tg-red)]";
      }
    }

    return (
      <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
        <CardContent className="p-5">
          <div className="eyebrow mb-2 text-[var(--fg-3)]">{label}</div>
          <div className="flex items-baseline gap-3">
            <span className="text-2xl font-serif font-medium tracking-tight tabular-nums">
              {formatter(kpi.current)}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-sm font-medium">
            <div className={`flex items-center gap-0.5 ${colorClass}`}>
              {isUp && <ArrowUpRight className="w-3.5 h-3.5" />}
              {isDown && <ArrowDownRight className="w-3.5 h-3.5" />}
              {!isUp && !isDown && <Minus className="w-3 h-3" />}
              <span className="tabular-nums">{kpi.deltaPct ? formatPercent(Math.abs(kpi.deltaPct * 100)) : "0,0%"}</span>
            </div>
            <span className="text-[var(--fg-4)] text-xs">vs. sem. ant.</span>
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {renderKpi("Investimento", kpis.spend, formatCurrency)}
      {renderKpi("Conversões", kpis.conversions, (v) => formatNumber(v, 0))}
      {renderKpi("CPA", kpis.cpa, formatCurrency, true)}
      {renderKpi("CTR", kpis.ctr, (v) => formatPercent(v, 2))}
      {renderKpi("CPC", kpis.cpc, formatCurrency, true)}
      {renderKpi("CPM", kpis.cpm, formatCurrency, true)}
      {renderKpi("Cliques", kpis.clicks, (v) => formatNumber(v, 0))}
      {renderKpi("Impressões", kpis.impressions, (v) => formatNumber(v, 0))}
    </div>
  );
}
