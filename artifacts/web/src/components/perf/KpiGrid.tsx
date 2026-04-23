import { PerformanceKpis, KpiVariation } from "@workspace/api-client-react";
import { formatCurrency, formatPercent, formatNumber } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";

interface KpiGridProps {
  kpis: PerformanceKpis;
}

type KpiDef = {
  label: string;
  kpi: KpiVariation;
  format: (val: number | null | undefined) => string;
  inverseGood?: boolean;
};

function renderValue(formatted: string) {
  // Render currency prefix (R$) one notch smaller than the number itself so
  // long values like "R$ 171.166,00" don't visually dominate the card.
  const m = formatted.match(/^(R\$)\s*(.*)$/);
  if (!m) return formatted;
  return (
    <>
      <span className="text-[0.7em] font-normal mr-1 text-[var(--fg-2)]">{m[1]}</span>
      {m[2]}
    </>
  );
}

export default function KpiGrid({ kpis }: KpiGridProps) {
  const renderKpi = ({ label, kpi, format, inverseGood = false }: KpiDef) => {
    const isUp = kpi.deltaPct != null && kpi.deltaPct > 0;
    const isDown = kpi.deltaPct != null && kpi.deltaPct < 0;

    let colorClass = "text-[var(--fg-3)]";
    if (kpi.deltaPct) {
      if (inverseGood) {
        colorClass = isDown ? "text-[var(--tg-accent-matcha)]" : "text-[var(--tg-red)]";
      } else {
        colorClass = isUp ? "text-[var(--tg-accent-matcha)]" : "text-[var(--tg-red)]";
      }
    }

    return (
      <Card key={label} className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
        <CardContent className="p-5">
          <div className="eyebrow mb-3 text-[var(--fg-3)]">{label}</div>
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="block w-full text-[18px] sm:text-[20px] lg:text-[22px] font-medium tracking-tight tabular-nums leading-none truncate">
              {renderValue(format(kpi.current))}
            </span>
          </div>
          <div className="mt-3 flex items-center gap-1.5 text-xs">
            <div className={`flex items-center gap-0.5 font-medium ${colorClass}`}>
              {isUp && <ArrowUpRight className="w-3.5 h-3.5" />}
              {isDown && <ArrowDownRight className="w-3.5 h-3.5" />}
              {!isUp && !isDown && <Minus className="w-3 h-3" />}
              <span className="tabular-nums">{kpi.deltaPct != null ? formatPercent(Math.abs(kpi.deltaPct)) : "—"}</span>
            </div>
            <span className="text-[var(--fg-3)]">vs. semana anterior</span>
          </div>
        </CardContent>
      </Card>
    );
  };

  const groups: { title: string; subtitle: string; items: KpiDef[] }[] = [
    {
      title: "Volume",
      subtitle: "Alcance e ações geradas",
      items: [
        { label: "Investimento", kpi: kpis.spend, format: formatCurrency },
        { label: "Impressões", kpi: kpis.impressions, format: (v) => formatNumber(v, 0) },
        { label: "Cliques", kpi: kpis.clicks, format: (v) => formatNumber(v, 0) },
        { label: "Conversões", kpi: kpis.conversions, format: (v) => formatNumber(v, 0) },
      ],
    },
    {
      title: "Custo & Eficiência",
      subtitle: "Quanto pagamos por resultado",
      items: [
        { label: "CPA", kpi: kpis.cpa, format: formatCurrency, inverseGood: true },
        { label: "CPC", kpi: kpis.cpc, format: formatCurrency, inverseGood: true },
        { label: "CPM", kpi: kpis.cpm, format: formatCurrency, inverseGood: true },
        { label: "CTR", kpi: kpis.ctr, format: (v) => formatPercent(v, 2) },
      ],
    },
  ];

  return (
    <section className="space-y-5" aria-label="Indicadores principais">
      {groups.map((g) => (
        <div key={g.title} className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-serif text-base font-medium tracking-tight text-[var(--fg-1)]">{g.title}</h2>
            <span className="text-xs text-[var(--fg-3)]">{g.subtitle}</span>
          </div>
          <div className="grid gap-4 grid-cols-2 md:grid-cols-4">
            {g.items.map(renderKpi)}
          </div>
        </div>
      ))}
    </section>
  );
}
