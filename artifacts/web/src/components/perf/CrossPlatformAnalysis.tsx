import { useMemo } from "react";
import { CampaignRow } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency, formatPercent } from "@/lib/format";
import {
  PieChart, Pie, Cell, ResponsiveContainer, Tooltip,
  ScatterChart, Scatter, XAxis, YAxis, ZAxis, ReferenceLine, CartesianGrid,
} from "recharts";

interface Props {
  campaigns: CampaignRow[];
}

const PLATFORM_COLOR: Record<string, string> = {
  meta: "var(--platform-meta, #1877F2)",
  google: "var(--platform-google, #4285F4)",
  tiktok: "var(--platform-tiktok, #000000)",
};

function colorFor(platform: string): string {
  return PLATFORM_COLOR[platform] ?? "var(--tg-red)";
}

interface ScatterPoint {
  x: number;
  y: number;
  z: number;
  name: string;
  platform: string;
}

interface QuadrantPoint {
  x: number;
  y: number;
  z: number;
  name: string;
  platform: string;
}

export default function CrossPlatformAnalysis({ campaigns }: Props) {
  const eligible = useMemo(() => campaigns.filter((c) => c.spend > 0), [campaigns]);

  const sortedByCpa = useMemo(() => {
    return [...eligible].filter((c) => c.cpa != null && c.conversions > 0).sort((a, b) => (a.cpa ?? 0) - (b.cpa ?? 0));
  }, [eligible]);
  const top10 = sortedByCpa.slice(0, 10);
  const bottom10 = sortedByCpa.slice(-10).reverse();

  const platformDist = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of campaigns) map.set(c.platform, (map.get(c.platform) ?? 0) + c.spend);
    return Array.from(map.entries()).map(([platform, spend]) => ({ platform, spend }));
  }, [campaigns]);
  const totalSpend = platformDist.reduce((s, p) => s + p.spend, 0);

  const scatterData: ScatterPoint[] = useMemo(
    () => eligible.filter((c) => c.conversions > 0).map((c) => ({
      x: c.spend,
      y: c.conversions,
      z: c.cpa ?? 0,
      name: c.campaignName,
      platform: c.platform,
    })),
    [eligible],
  );

  const quadrantData: QuadrantPoint[] = useMemo(
    () => eligible.filter((c) => c.cpm != null && c.ctr != null && c.impressions > 0).map((c) => ({
      x: c.cpm ?? 0,
      y: c.ctr ?? 0,
      z: c.spend,
      name: c.campaignName,
      platform: c.platform,
    })),
    [eligible],
  );

  const medianCpm = useMemo(() => {
    const xs = quadrantData.map((d) => d.x).sort((a, b) => a - b);
    return xs.length ? xs[Math.floor(xs.length / 2)] : 0;
  }, [quadrantData]);
  const medianCtr = useMemo(() => {
    const ys = quadrantData.map((d) => d.y).sort((a, b) => a - b);
    return ys.length ? ys[Math.floor(ys.length / 2)] : 0;
  }, [quadrantData]);

  if (eligible.length === 0) return null;

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
      <CardHeader className="pb-3 border-b border-[var(--stroke-1)] space-y-1">
        <div className="eyebrow text-[var(--fg-3)]">Diagnóstico</div>
        <CardTitle className="text-base font-serif font-medium tracking-tight">Análise Cruzada</CardTitle>
        <p className="text-xs text-[var(--fg-3)]">Distribuição de verba, eficiência por campanha e ranking de CPA.</p>
      </CardHeader>
      <CardContent className="p-6 space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Donut: distribuição de verba */}
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <div className="eyebrow text-[var(--fg-3)]">Distribuição de Verba</div>
              <span className="text-[10px] text-[var(--fg-3)]">por plataforma</span>
            </div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={platformDist}
                    dataKey="spend"
                    nameKey="platform"
                    innerRadius={55}
                    outerRadius={90}
                    paddingAngle={2}
                    stroke="var(--bg-2)"
                  >
                    {platformDist.map((p, i) => (
                      <Cell key={i} fill={colorFor(p.platform)} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(v: number) => formatCurrency(v)}
                    contentStyle={{ background: "var(--bg-1)", border: "1px solid var(--stroke-1)", borderRadius: 4, fontSize: 12 }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-2 space-y-1 text-xs">
              {platformDist.map((p) => (
                <li key={p.platform} className="flex justify-between">
                  <span className="flex items-center gap-2 capitalize">
                    <span className="inline-block w-2 h-2 rounded-full" style={{ background: colorFor(p.platform) }} />
                    {p.platform}
                  </span>
                  <span className="tabular-nums">
                    {formatCurrency(p.spend)} · {totalSpend > 0 ? formatPercent((p.spend / totalSpend) * 100) : "0%"}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Scatter: investimento × conversões */}
          <div>
            <div className="eyebrow mb-2 text-[var(--fg-3)]">Investimento × Conversões</div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 8, right: 8, bottom: 24, left: 32 }}>
                  <CartesianGrid stroke="var(--stroke-1)" strokeDasharray="2 4" />
                  <XAxis
                    type="number" dataKey="x" name="Investimento"
                    tick={{ fontSize: 10, fill: "var(--fg-3)" }}
                    tickFormatter={(v) => formatCurrency(v)}
                    label={{ value: "Investimento", position: "insideBottom", offset: -8, fontSize: 11, fill: "var(--fg-3)" }}
                  />
                  <YAxis
                    type="number" dataKey="y" name="Conversões"
                    tick={{ fontSize: 10, fill: "var(--fg-3)" }}
                    label={{ value: "Conversões", angle: -90, position: "insideLeft", fontSize: 11, fill: "var(--fg-3)" }}
                  />
                  <ZAxis type="number" dataKey="z" range={[80, 320]} />
                  <Tooltip
                    cursor={{ strokeDasharray: "3 3" }}
                    contentStyle={{ background: "var(--bg-1)", border: "1px solid var(--stroke-1)", borderRadius: 4, fontSize: 12 }}
                    formatter={(v: number, n: string) => n === "Investimento" ? formatCurrency(v) : v.toFixed(0)}
                    labelFormatter={() => ""}
                  />
                  <Scatter data={scatterData} fillOpacity={0.55}>
                    {scatterData.map((p, i) => <Cell key={i} fill={colorFor(p.platform)} fillOpacity={0.55} stroke={colorFor(p.platform)} strokeWidth={1} />)}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Quadrant: CPM × CTR */}
        <div>
          <div className="eyebrow mb-2 text-[var(--fg-3)]">Eficiência: CPM × CTR</div>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 8, bottom: 24, left: 32 }}>
                <CartesianGrid stroke="var(--stroke-1)" strokeDasharray="2 4" />
                <XAxis
                  type="number" dataKey="x" name="CPM"
                  tick={{ fontSize: 10, fill: "var(--fg-3)" }}
                  tickFormatter={(v) => formatCurrency(v)}
                  label={{ value: "CPM (menor é melhor →)", position: "insideBottom", offset: -8, fontSize: 11, fill: "var(--fg-3)" }}
                />
                <YAxis
                  type="number" dataKey="y" name="CTR"
                  tick={{ fontSize: 10, fill: "var(--fg-3)" }}
                  tickFormatter={(v) => formatPercent(v)}
                  label={{ value: "CTR (maior é melhor ↑)", angle: -90, position: "insideLeft", fontSize: 11, fill: "var(--fg-3)" }}
                />
                <ZAxis type="number" dataKey="z" range={[80, 360]} />
                <ReferenceLine x={medianCpm} stroke="var(--fg-3)" strokeDasharray="3 3" label={{ value: "CPM mediano", position: "insideTopRight", fontSize: 9, fill: "var(--fg-3)" }} />
                <ReferenceLine y={medianCtr} stroke="var(--fg-3)" strokeDasharray="3 3" label={{ value: "CTR mediano", position: "insideTopLeft", fontSize: 9, fill: "var(--fg-3)" }} />
                <Tooltip
                  cursor={{ strokeDasharray: "3 3" }}
                  contentStyle={{ background: "var(--bg-1)", border: "1px solid var(--stroke-1)", borderRadius: 4, fontSize: 12 }}
                  formatter={(v: number, n: string) => n === "CPM" ? formatCurrency(v) : n === "CTR" ? formatPercent(v) : formatCurrency(v)}
                  labelFormatter={() => ""}
                />
                <Scatter data={quadrantData}>
                  {quadrantData.map((p, i) => <Cell key={i} fill={colorFor(p.platform)} fillOpacity={0.55} stroke={colorFor(p.platform)} strokeWidth={1} />)}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 text-xs">
            <div className="flex items-start gap-2 rounded-md border border-[var(--stroke-1)] bg-[var(--bg-1)] px-3 py-2">
              <span className="mt-0.5 inline-flex items-center justify-center w-5 h-5 rounded-full bg-[var(--tg-accent-matcha)]/15 text-[var(--tg-accent-matcha)] text-[10px] font-bold">★</span>
              <div className="leading-snug">
                <div className="font-medium text-[var(--fg-1)]">Estrelas</div>
                <div className="text-[var(--fg-3)]">Quadrante superior-esquerdo · CPM baixo + CTR alto</div>
              </div>
            </div>
            <div className="flex items-start gap-2 rounded-md border border-[var(--stroke-1)] bg-[var(--bg-1)] px-3 py-2">
              <span className="mt-0.5 inline-flex items-center justify-center w-5 h-5 rounded-full bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)] text-[10px] font-bold">!</span>
              <div className="leading-snug">
                <div className="font-medium text-[var(--fg-1)]">Drenos</div>
                <div className="text-[var(--fg-3)]">Quadrante inferior-direito · CPM alto + CTR baixo</div>
              </div>
            </div>
          </div>
        </div>

        {/* Top/Bottom 10 ranking */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-3 border-t border-[var(--stroke-1)]">
          <div>
            <div className="eyebrow mb-2 text-[var(--fg-3)]">Top 10 — menor CPA</div>
            <ol className="space-y-1.5 text-sm">
              {top10.map((c, i) => (
                <li key={c.campaignId} className="flex justify-between gap-3">
                  <span className="truncate text-[var(--fg-2)]"><span className="text-[var(--fg-4)] tabular-nums mr-2">{i + 1}.</span>{c.campaignName}</span>
                  <span className="tabular-nums shrink-0 font-medium">{formatCurrency(c.cpa)}</span>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <div className="eyebrow mb-2 text-[var(--fg-3)]">Bottom 10 — maior CPA</div>
            <ol className="space-y-1.5 text-sm">
              {bottom10.map((c, i) => (
                <li key={c.campaignId} className="flex justify-between gap-3">
                  <span className="truncate text-[var(--fg-2)]"><span className="text-[var(--fg-4)] tabular-nums mr-2">{i + 1}.</span>{c.campaignName}</span>
                  <span className="tabular-nums shrink-0 font-medium">{formatCurrency(c.cpa)}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
