import { TimeseriesPoint } from "@workspace/api-client-react";
import { formatCurrency, formatNumber } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";

interface TimeseriesChartProps {
  data: TimeseriesPoint[];
}

export default function TimeseriesChart({ data }: TimeseriesChartProps) {
  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none h-full">
      <CardHeader className="pb-3 border-b border-[var(--stroke-1)] space-y-1">
        <div className="eyebrow text-[var(--fg-3)]">Série Temporal</div>
        <CardTitle className="text-base font-serif font-medium tracking-tight">Evolução do Desempenho</CardTitle>
        <p className="text-xs text-[var(--fg-3)]">Investimento (R$) e conversões (qtd.) ao longo do período.</p>
      </CardHeader>
      <CardContent className="p-5 pt-6 h-[340px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, left: 8, bottom: 28 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--stroke-1)" />
            <XAxis 
              dataKey="label" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fontSize: 11, fill: "var(--fg-3)" }} 
              dy={10}
            />
            <YAxis 
              yAxisId="left" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fontSize: 11, fill: "var(--fg-3)" }} 
              tickFormatter={(v) => formatNumber(v, 0)}
              width={56}
              label={{ value: "R$", angle: 0, position: "insideTopLeft", offset: -4, fontSize: 10, fill: "var(--fg-3)" }}
            />
            <YAxis 
              yAxisId="right" 
              orientation="right" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fontSize: 11, fill: "var(--fg-3)" }} 
              tickFormatter={(v) => formatNumber(v, 0)}
              width={48}
              label={{ value: "qtd.", angle: 0, position: "insideTopRight", offset: -4, fontSize: 10, fill: "var(--fg-3)" }}
            />
            <Tooltip 
              contentStyle={{ backgroundColor: "var(--bg-3)", borderColor: "var(--stroke-1)", borderRadius: "var(--r-md)", color: "var(--fg-1)", fontSize: 12 }}
              itemStyle={{ color: "var(--fg-1)" }}
              labelStyle={{ color: "var(--fg-3)", marginBottom: "4px", fontWeight: 600 }}
              formatter={(value: number, name: string) => [
                name === "Investimento" ? formatCurrency(value) : formatNumber(value, 0),
                name
              ]}
            />
            <Legend
              verticalAlign="bottom"
              align="left"
              iconType="circle"
              iconSize={8}
              wrapperStyle={{ paddingTop: "12px", fontSize: "11px", color: "var(--fg-2)" }}
            />
            <Line 
              yAxisId="left" 
              type="monotone" 
              dataKey="spend" 
              name="Investimento" 
              stroke="var(--tg-red)" 
              strokeWidth={2} 
              dot={{ r: 3, fill: "var(--tg-red)" }} 
              activeDot={{ r: 5 }} 
            />
            <Line 
              yAxisId="right" 
              type="monotone" 
              dataKey="conversions" 
              name="Conversões" 
              stroke="var(--tg-ink-mute)" 
              strokeWidth={2} 
              dot={{ r: 3, fill: "var(--tg-ink-mute)" }} 
              activeDot={{ r: 5 }} 
            />
          </LineChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
