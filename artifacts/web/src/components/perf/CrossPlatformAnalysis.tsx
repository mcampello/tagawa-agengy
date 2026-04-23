import { CampaignRow } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency, formatPercent } from "@/lib/format";

interface Props {
  campaigns: CampaignRow[];
}

export default function CrossPlatformAnalysis({ campaigns }: Props) {
  const eligible = campaigns.filter((c) => c.cpa != null && c.conversions > 0);
  const sortedByCpa = [...eligible].sort((a, b) => (a.cpa ?? 0) - (b.cpa ?? 0));
  const top3 = sortedByCpa.slice(0, 3);
  const bottom3 = sortedByCpa.slice(-3).reverse();

  // Quadrant: high spend / low CPA = stars
  const totalSpend = campaigns.reduce((s, c) => s + c.spend, 0);
  const avgSpend = campaigns.length > 0 ? totalSpend / campaigns.length : 0;
  const cpasForMedian = sortedByCpa.map((c) => c.cpa ?? 0);
  const medianCpa = cpasForMedian.length > 0 ? cpasForMedian[Math.floor(cpasForMedian.length / 2)] : 0;
  const stars = eligible.filter((c) => c.spend >= avgSpend && (c.cpa ?? 0) <= medianCpa);
  const drainers = eligible.filter((c) => c.spend >= avgSpend && (c.cpa ?? 0) > medianCpa);

  if (eligible.length === 0) {
    return null;
  }

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)]">
        <CardTitle className="text-lg font-serif tracking-tight">Análise Cruzada</CardTitle>
      </CardHeader>
      <CardContent className="p-5 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <div className="eyebrow mb-2 text-[var(--fg-3)]">Top 3 — menor CPA</div>
            <ul className="space-y-1.5">
              {top3.map((c) => (
                <li key={c.campaignId} className="flex justify-between text-sm gap-3">
                  <span className="truncate" title={c.campaignName}>{c.campaignName}</span>
                  <span className="tabular-nums shrink-0 font-medium">{formatCurrency(c.cpa)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="eyebrow mb-2 text-[var(--fg-3)]">Bottom 3 — maior CPA</div>
            <ul className="space-y-1.5">
              {bottom3.map((c) => (
                <li key={c.campaignId} className="flex justify-between text-sm gap-3">
                  <span className="truncate" title={c.campaignName}>{c.campaignName}</span>
                  <span className="tabular-nums shrink-0 font-medium">{formatCurrency(c.cpa)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 pt-3 border-t border-[var(--stroke-1)]">
          <div>
            <div className="eyebrow mb-1 text-[var(--fg-3)]">Estrelas</div>
            <div className="text-sm text-[var(--fg-2)]">
              {stars.length} campanha(s) acima do investimento médio com CPA abaixo da mediana.
            </div>
          </div>
          <div>
            <div className="eyebrow mb-1 text-[var(--fg-3)]">Drenos</div>
            <div className="text-sm text-[var(--fg-2)]">
              {drainers.length} campanha(s) absorvendo investimento sem eficiência proporcional.
            </div>
          </div>
        </div>

        <div className="text-xs text-[var(--fg-4)]">
          Investimento médio por campanha: {formatCurrency(avgSpend)} · CPA mediano: {formatCurrency(medianCpa)}
        </div>
      </CardContent>
    </Card>
  );
}
