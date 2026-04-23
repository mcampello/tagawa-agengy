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
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)]">
        <CardTitle className="text-lg font-serif tracking-tight">Por Plataforma</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <div className="divide-y divide-[var(--stroke-1)]">
          {data.map((p) => {
            const pct = totalSpend > 0 ? (p.spend / totalSpend) * 100 : 0;
            const colorVar = `--platform-${p.platform}`;
            
            return (
              <div key={p.platform} className="p-4 flex flex-col gap-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <div 
                      className="w-3 h-3 rounded-full" 
                      style={{ backgroundColor: `var(${colorVar})` }} 
                    />
                    <span className="font-medium capitalize">{p.platform}</span>
                  </div>
                  <span className="tabular-nums font-medium text-sm">{formatCurrency(p.spend)}</span>
                </div>
                
                <div className="w-full bg-[var(--bg-3)] h-1.5 rounded-full overflow-hidden">
                  <div 
                    className="h-full rounded-full" 
                    style={{ width: `${pct}%`, backgroundColor: `var(${colorVar})` }}
                  />
                </div>
                
                <div className="grid grid-cols-3 gap-2 mt-1">
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-[var(--fg-4)]">CPA</div>
                    <div className="text-xs font-medium tabular-nums">{formatCurrency(p.cpa)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-[var(--fg-4)]">Conv.</div>
                    <div className="text-xs font-medium tabular-nums">{formatNumber(p.conversions, 0)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-[var(--fg-4)]">ROAS</div>
                    <div className="text-xs font-medium tabular-nums">-</div>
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
