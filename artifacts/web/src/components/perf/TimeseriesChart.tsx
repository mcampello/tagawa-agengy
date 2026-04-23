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
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)]">
        <CardTitle className="text-lg font-serif tracking-tight">Evolução do Desempenho</CardTitle>
      </CardHeader>
      <CardContent className="p-6 h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 5, right: 0, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--stroke-1)" />
            <XAxis 
              dataKey="label" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fontSize: 12, fill: "var(--fg-3)" }} 
              dy={10}
            />
            <YAxis 
              yAxisId="left" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fontSize: 12, fill: "var(--fg-3)" }} 
              tickFormatter={(v) => formatNumber(v, 0)}
            />
            <YAxis 
              yAxisId="right" 
              orientation="right" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fontSize: 12, fill: "var(--fg-3)" }} 
              tickFormatter={(v) => formatNumber(v, 0)}
            />
            <Tooltip 
              contentStyle={{ backgroundColor: "var(--bg-3)", borderColor: "var(--stroke-1)", borderRadius: "var(--r-md)", color: "var(--fg-1)" }}
              itemStyle={{ color: "var(--fg-1)" }}
              labelStyle={{ color: "var(--fg-3)", marginBottom: "4px", fontWeight: "bold" }}
              formatter={(value: number, name: string) => [
                name === "Investimento" ? formatCurrency(value) : formatNumber(value, 0),
                name
              ]}
            />
            <Legend wrapperStyle={{ paddingTop: "20px", fontSize: "12px", color: "var(--fg-2)" }} />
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
