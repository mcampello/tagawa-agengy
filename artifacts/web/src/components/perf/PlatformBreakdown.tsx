import { PlatformBreakdown as PlatformBreakdownType } from "@workspace/api-client-react";
import { formatCurrency, formatPercent, formatNumber } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface PlatformBreakdownProps {
  data: PlatformBreakdownType[];
}

export default function PlatformBreakdown({ data }: PlatformBreakdownProps) {
  const totalSpend = data.reduce((acc, curr) => acc + curr.spend, 0);

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none h-full">
      <CardHeader className="pb-3 border-b border-[var(--stroke-1)] space-y-1">
        <div className="eyebrow text-[var(--fg-3)]">Distribuição</div>
        <CardTitle className="text-base font-serif font-medium tracking-tight">Por Plataforma</CardTitle>
        <p className="text-xs text-[var(--fg-3)]">Participação no investimento e custo por plataforma.</p>
      </CardHeader>
      <CardContent className="p-0">
        <div className="divide-y divide-[var(--stroke-1)]">
          {data.map((p) => {
            const pct = totalSpend > 0 ? (p.spend / totalSpend) * 100 : 0;
            const colorVar = `--platform-${p.platform}`;
            
            return (
              <div key={p.platform} className="p-5 flex flex-col gap-3">
                <div className="flex justify-between items-center gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <div 
                      className="w-2.5 h-2.5 rounded-full shrink-0" 
                      style={{ backgroundColor: `var(${colorVar})` }} 
                    />
                    <span className="font-medium capitalize text-sm">{p.platform}</span>
                    <span className="text-[11px] text-[var(--fg-3)] tabular-nums">{pct.toFixed(0)}%</span>
                  </div>
                  <span className="tabular-nums font-medium text-sm">{formatCurrency(p.spend)}</span>
                </div>
                
                <div className="w-full bg-[var(--bg-3)] h-2 rounded-full overflow-hidden">
                  <div 
                    className="h-full rounded-full transition-all" 
                    style={{ width: `${pct}%`, backgroundColor: `var(${colorVar})` }}
                  />
                </div>
                
                <div className="grid grid-cols-3 gap-3 pt-1">
                  <div>
                    <div className="eyebrow text-[var(--fg-3)] mb-0.5">CPA</div>
                    <div className="text-xs font-medium tabular-nums text-[var(--fg-1)]">{formatCurrency(p.cpa)}</div>
                  </div>
                  <div>
                    <div className="eyebrow text-[var(--fg-3)] mb-0.5">Conv.</div>
                    <div className="text-xs font-medium tabular-nums text-[var(--fg-1)]">{formatNumber(p.conversions, 0)}</div>
                  </div>
                  <div>
                    <div className="eyebrow text-[var(--fg-3)] mb-0.5">ROAS</div>
                    <div className="text-xs font-medium tabular-nums text-[var(--fg-3)]">—</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
