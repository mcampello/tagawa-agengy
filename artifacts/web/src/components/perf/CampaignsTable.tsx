import { useMemo, useState } from "react";
import { CampaignRow } from "@workspace/api-client-react";
import { formatCurrency, formatPercent, formatNumber } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ArrowDown, ArrowUp, ArrowUpDown, Download, SlidersHorizontal, Layers, List } from "lucide-react";

type SortKey = "campaignName" | "spend" | "conversions" | "cpa" | "ctr" | "cpc" | "cpm";
type SortDir = "asc" | "desc";
type ViewMode = "flat" | "grouped";

const SORT_ACCESSOR: Record<SortKey, (c: CampaignRow) => number | string> = {
  campaignName: (c) => c.campaignName.toLowerCase(),
  spend: (c) => c.spend,
  conversions: (c) => c.conversions,
  cpa: (c) => c.cpa ?? Number.POSITIVE_INFINITY,
  ctr: (c) => c.ctr ?? 0,
  cpc: (c) => c.cpc ?? 0,
  cpm: (c) => c.cpm ?? 0,
};

interface Props {
  data: CampaignRow[];
}

function csvEscape(value: string | number | null | undefined): string {
  if (value == null) return "";
  const s = String(value);
  if (/[",;\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadCsv(rows: CampaignRow[]) {
  const header = ["Campanha", "Plataforma", "Objetivo", "Veículo", "Status", "Investimento", "Impressões", "Cliques", "CTR%", "CPC", "CPM", "Conversões", "CPA"];
  const lines = [header.join(";")];
  for (const c of rows) {
    lines.push([
      csvEscape(c.campaignName),
      csvEscape(c.platform),
      csvEscape(c.objectiveName ?? ""),
      csvEscape(c.vehicleName ?? ""),
      csvEscape(c.status ?? ""),
      csvEscape(c.spend.toFixed(2).replace(".", ",")),
      csvEscape(c.impressions),
      csvEscape(c.clicks),
      csvEscape((c.ctr ?? 0).toFixed(2).replace(".", ",")),
      csvEscape((c.cpc ?? 0).toFixed(2).replace(".", ",")),
      csvEscape((c.cpm ?? 0).toFixed(2).replace(".", ",")),
      csvEscape(c.conversions.toFixed(2).replace(".", ",")),
      csvEscape((c.cpa ?? 0).toFixed(2).replace(".", ",")),
    ].join(";"));
  }
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `campanhas-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const ALL_COLUMNS: { key: SortKey; label: string; numeric: boolean }[] = [
  { key: "campaignName", label: "Campanha", numeric: false },
  { key: "spend", label: "Invest.", numeric: true },
  { key: "conversions", label: "Conv.", numeric: true },
  { key: "cpa", label: "CPA", numeric: true },
  { key: "ctr", label: "CTR", numeric: true },
  { key: "cpc", label: "CPC", numeric: true },
  { key: "cpm", label: "CPM", numeric: true },
];

const UNGROUPED_OBJECTIVE = "— Sem objetivo";
const UNGROUPED_VEHICLE = "— Sem veículo";

function aggregate(rows: CampaignRow[]) {
  let spend = 0, impressions = 0, clicks = 0, conversions = 0;
  for (const r of rows) {
    spend += r.spend;
    impressions += r.impressions;
    clicks += r.clicks;
    conversions += r.conversions;
  }
  const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
  const cpc = clicks > 0 ? spend / clicks : 0;
  const cpm = impressions > 0 ? (spend / impressions) * 1000 : 0;
  const cpa = conversions > 0 ? spend / conversions : null;
  return { spend, impressions, clicks, conversions, ctr, cpc, cpm, cpa };
}

export default function CampaignsTable({ data }: Props) {
  const [filter, setFilter] = useState("");
  const [platform, setPlatform] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [objectiveFilter, setObjectiveFilter] = useState<string>("all");
  const [vehicleFilter, setVehicleFilter] = useState<string>("all");
  const [minSpend, setMinSpend] = useState<string>("");
  const [maxSpend, setMaxSpend] = useState<string>("");
  const [visibleCols, setVisibleCols] = useState<Set<SortKey>>(new Set(ALL_COLUMNS.map((c) => c.key)));
  const [sortKey, setSortKey] = useState<SortKey>("spend");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [viewMode, setViewMode] = useState<ViewMode>("grouped");

  const platforms = useMemo(() => Array.from(new Set(data.map((c) => c.platform))), [data]);
  const statuses = useMemo(() => Array.from(new Set(data.map((c) => (c.status ?? "").trim()).filter(Boolean))), [data]);
  const objectives = useMemo(() => Array.from(new Set(data.map((c) => c.objectiveName ?? "").filter(Boolean))).sort(), [data]);
  const vehicles = useMemo(() => Array.from(new Set(data.map((c) => c.vehicleName ?? "").filter(Boolean))).sort(), [data]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const min = minSpend ? Number(minSpend.replace(",", ".")) : null;
    const max = maxSpend ? Number(maxSpend.replace(",", ".")) : null;
    return data.filter((c) => {
      if (platform !== "all" && c.platform !== platform) return false;
      if (statusFilter !== "all" && (c.status ?? "") !== statusFilter) return false;
      if (objectiveFilter !== "all" && (c.objectiveName ?? "") !== objectiveFilter) return false;
      if (vehicleFilter !== "all" && (c.vehicleName ?? "") !== vehicleFilter) return false;
      if (min != null && c.spend < min) return false;
      if (max != null && c.spend > max) return false;
      if (q) {
        const hay = [c.campaignName, c.objectiveName ?? "", c.vehicleName ?? ""].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, filter, platform, statusFilter, objectiveFilter, vehicleFilter, minSpend, maxSpend]);

  const sorted = useMemo(() => {
    const accessor = SORT_ACCESSOR[sortKey];
    const arr = [...filtered];
    arr.sort((a, b) => {
      const av = accessor(a); const bv = accessor(b);
      if (typeof av === "string" && typeof bv === "string") return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      const an = typeof av === "number" ? av : 0; const bn = typeof bv === "number" ? bv : 0;
      return sortDir === "asc" ? an - bn : bn - an;
    });
    return arr;
  }, [filtered, sortKey, sortDir]);

  // Build the Objetivo → Veículo → Campanha tree, ordered by the manual
  // sortOrder configured on the Configurações page (lowest first), with
  // unmapped buckets pinned to the bottom.
  const grouped = useMemo(() => {
    type VehBucket = { vehicleName: string; vehicleColor: string | null; vehicleSortOrder: number; rows: CampaignRow[] };
    type ObjBucket = { objectiveName: string; objectiveColor: string | null; objectiveSortOrder: number; vehicles: Map<string, VehBucket> };
    const objMap = new Map<string, ObjBucket>();
    const UNRANKED = Number.MAX_SAFE_INTEGER;
    for (const c of sorted) {
      const oKey = c.objectiveName ?? UNGROUPED_OBJECTIVE;
      const vKey = c.vehicleName ?? UNGROUPED_VEHICLE;
      let bucket = objMap.get(oKey);
      if (!bucket) {
        bucket = {
          objectiveName: oKey,
          objectiveColor: c.objectiveName ? c.objectiveColor ?? null : null,
          objectiveSortOrder: c.objectiveName ? c.objectiveSortOrder ?? UNRANKED : UNRANKED,
          vehicles: new Map(),
        };
        objMap.set(oKey, bucket);
      }
      let veh = bucket.vehicles.get(vKey);
      if (!veh) {
        veh = {
          vehicleName: vKey,
          vehicleColor: c.vehicleName ? c.vehicleColor ?? null : null,
          vehicleSortOrder: c.vehicleName ? c.vehicleSortOrder ?? UNRANKED : UNRANKED,
          rows: [],
        };
        bucket.vehicles.set(vKey, veh);
      }
      veh.rows.push(c);
    }
    const objs = Array.from(objMap.values()).sort((a, b) => {
      if (a.objectiveSortOrder !== b.objectiveSortOrder) return a.objectiveSortOrder - b.objectiveSortOrder;
      return a.objectiveName.localeCompare(b.objectiveName, "pt-BR");
    });
    return objs.map((o) => {
      const vehicles = Array.from(o.vehicles.values()).sort((a, b) => {
        if (a.vehicleSortOrder !== b.vehicleSortOrder) return a.vehicleSortOrder - b.vehicleSortOrder;
        return a.vehicleName.localeCompare(b.vehicleName, "pt-BR");
      });
      const allRowsInObj: CampaignRow[] = [];
      const vehicleGroups = vehicles.map((v) => {
        allRowsInObj.push(...v.rows);
        return { vehicleName: v.vehicleName, vehicleColor: v.vehicleColor, rows: v.rows, agg: aggregate(v.rows) };
      });
      return { objectiveName: o.objectiveName, objectiveColor: o.objectiveColor, vehicles: vehicleGroups, agg: aggregate(allRowsInObj) };
    });
  }, [sorted]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir(key === "campaignName" ? "asc" : "desc"); }
  }
  function toggleColumn(key: SortKey) {
    setVisibleCols((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      if (next.size === 0) next.add("campaignName");
      return next;
    });
  }
  function SortIcon({ k }: { k: SortKey }) {
    if (sortKey !== k) return <ArrowUpDown className="w-3 h-3 inline ml-1 opacity-40" />;
    return sortDir === "asc" ? <ArrowUp className="w-3 h-3 inline ml-1" /> : <ArrowDown className="w-3 h-3 inline ml-1" />;
  }

  const visibleColCount = visibleCols.size;

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
      <CardHeader className="pb-3 border-b border-[var(--stroke-1)]">
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-1">
              <div className="eyebrow text-[var(--fg-3)]">Detalhamento</div>
              <CardTitle className="text-base font-serif font-medium tracking-tight">Desempenho por Campanha</CardTitle>
              <p className="text-xs text-[var(--fg-3)]">Filtre, agrupe por Objetivo → Veículo → Campanha, ordene e exporte.</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-md border border-[var(--stroke-1)] bg-[var(--bg-1)] p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("grouped")}
                  aria-label="Visualização agrupada"
                  className={`h-7 px-2 rounded text-xs flex items-center gap-1 ${viewMode === "grouped" ? "bg-[var(--bg-2)] text-[var(--fg-1)]" : "text-[var(--fg-3)]"}`}
                >
                  <Layers className="w-3.5 h-3.5" />Agrupado
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("flat")}
                  aria-label="Visualização plana"
                  className={`h-7 px-2 rounded text-xs flex items-center gap-1 ${viewMode === "flat" ? "bg-[var(--bg-2)] text-[var(--fg-1)]" : "text-[var(--fg-3)]"}`}
                >
                  <List className="w-3.5 h-3.5" />Lista
                </button>
              </div>
              <Button variant="outline" size="sm" className="h-8" onClick={() => downloadCsv(sorted)}>
                <Download className="w-3.5 h-3.5 mr-1.5" />
                Exportar CSV
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              placeholder="Buscar campanha, objetivo ou veículo…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="h-8 w-[260px] bg-[var(--bg-1)] border-[var(--stroke-1)]"
            />
            <Select value={platform} onValueChange={setPlatform}>
              <SelectTrigger className="h-8 w-[140px] bg-[var(--bg-1)] border-[var(--stroke-1)] capitalize"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas plataformas</SelectItem>
                {platforms.map((p) => (<SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>))}
              </SelectContent>
            </Select>
            <Select value={objectiveFilter} onValueChange={setObjectiveFilter}>
              <SelectTrigger className="h-8 w-[160px] bg-[var(--bg-1)] border-[var(--stroke-1)]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos objetivos</SelectItem>
                {objectives.map((o) => (<SelectItem key={o} value={o}>{o}</SelectItem>))}
              </SelectContent>
            </Select>
            <Select value={vehicleFilter} onValueChange={setVehicleFilter}>
              <SelectTrigger className="h-8 w-[140px] bg-[var(--bg-1)] border-[var(--stroke-1)]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos veículos</SelectItem>
                {vehicles.map((v) => (<SelectItem key={v} value={v}>{v}</SelectItem>))}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-8 w-[140px] bg-[var(--bg-1)] border-[var(--stroke-1)] capitalize"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos status</SelectItem>
                {statuses.map((s) => (<SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>))}
              </SelectContent>
            </Select>
            <div className="flex items-center gap-1">
              <Input placeholder="Invest. min" value={minSpend} onChange={(e) => setMinSpend(e.target.value)} className="h-8 w-[100px] bg-[var(--bg-1)] border-[var(--stroke-1)]" />
              <span className="text-xs text-[var(--fg-4)]">–</span>
              <Input placeholder="max" value={maxSpend} onChange={(e) => setMaxSpend(e.target.value)} className="h-8 w-[80px] bg-[var(--bg-1)] border-[var(--stroke-1)]" />
            </div>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="h-8">
                  <SlidersHorizontal className="w-3.5 h-3.5 mr-1.5" />
                  Colunas
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-52 p-3 bg-[var(--bg-2)] border-[var(--stroke-1)]">
                <div className="space-y-2">
                  {ALL_COLUMNS.map((col) => (
                    <Label key={col.key} className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox
                        checked={visibleCols.has(col.key)}
                        onCheckedChange={() => toggleColumn(col.key)}
                        disabled={col.key === "campaignName"}
                      />
                      <span>{col.label}</span>
                    </Label>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-[var(--stroke-1)] hover:bg-transparent">
              {ALL_COLUMNS.filter((c) => visibleCols.has(c.key)).map((col) => (
                <TableHead
                  key={col.key}
                  className={`text-[10px] uppercase tracking-wider font-medium text-[var(--fg-3)] cursor-pointer select-none h-10 ${col.numeric ? "text-right" : "w-[320px]"}`}
                  onClick={() => toggleSort(col.key)}
                >
                  {col.label}<SortIcon k={col.key} />
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={visibleColCount} className="text-center py-8 text-[var(--fg-3)]">
                  Nenhuma campanha encontrada.
                </TableCell>
              </TableRow>
            ) : viewMode === "flat" ? (
              sorted.map((c, idx) => renderCampaignRow(c, idx, visibleCols))
            ) : (
              grouped.flatMap((objGroup) => [
                <TableRow
                  key={`obj:${objGroup.objectiveName}`}
                  className="border-[var(--stroke-1)] hover:bg-[var(--tg-red-wash)]"
                  style={{
                    background: objGroup.objectiveColor ? `${objGroup.objectiveColor}1a` : "var(--tg-red-wash)",
                    boxShadow: `inset 4px 0 0 0 ${objGroup.objectiveColor ?? "var(--tg-red)"}`,
                  }}
                >
                  <TableCell colSpan={visibleColCount} className="py-2 align-middle">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Layers className="w-3.5 h-3.5" style={{ color: objGroup.objectiveColor ?? "var(--tg-red-deep)" }} />
                      <span className="eyebrow text-[10px] font-semibold" style={{ color: objGroup.objectiveColor ?? "var(--tg-red-deep)" }}>Objetivo</span>
                      <span className="font-serif text-sm font-medium" style={{ color: objGroup.objectiveColor ?? "var(--tg-red-deep)" }}>{objGroup.objectiveName}</span>
                      <span className="text-[10px] ml-auto tabular-nums" style={{ color: objGroup.objectiveColor ?? "var(--tg-red-deep)" }}>
                        {formatCurrency(objGroup.agg.spend)} · {formatNumber(objGroup.agg.conversions, 0)} conv.
                      </span>
                    </div>
                  </TableCell>
                </TableRow>,
                ...objGroup.vehicles.flatMap((vehGroup) => [
                  <TableRow
                    key={`obj:${objGroup.objectiveName}|veh:${vehGroup.vehicleName}`}
                    className="border-[var(--stroke-1)] hover:bg-[var(--bg-1)]"
                    style={{
                      background: vehGroup.vehicleColor ? `${vehGroup.vehicleColor}10` : "var(--bg-1)",
                      boxShadow: vehGroup.vehicleColor ? `inset 4px 0 0 0 ${vehGroup.vehicleColor}` : undefined,
                    }}
                  >
                    <TableCell colSpan={visibleColCount} className="py-1.5 align-middle">
                      <div className="flex items-center gap-2 pl-5">
                        <span className="eyebrow text-[10px]" style={{ color: vehGroup.vehicleColor ?? "var(--fg-3)" }}>Veículo</span>
                        <span className="text-xs font-medium" style={{ color: vehGroup.vehicleColor ?? "var(--fg-2)" }}>{vehGroup.vehicleName}</span>
                        <span className="text-[10px] text-[var(--fg-3)] ml-auto tabular-nums">
                          {formatCurrency(vehGroup.agg.spend)} · {formatNumber(vehGroup.agg.conversions, 0)} conv.
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>,
                  ...vehGroup.rows.map((c, idx) => renderCampaignRow(c, idx, visibleCols, true)),
                ]),
              ])
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function renderCampaignRow(c: CampaignRow, idx: number, visibleCols: Set<SortKey>, indented = false) {
  return (
    <TableRow key={c.campaignId} className={`border-[var(--stroke-1)] hover:bg-[var(--elevate-1)] ${idx % 2 === 1 ? "bg-[var(--bg-1)]/40" : ""}`}>
      {visibleCols.has("campaignName") && (
        <TableCell className={`py-3 align-top ${indented ? "pl-10" : ""}`}>
          <div className="flex flex-col gap-1.5">
            <div className="font-medium text-sm leading-snug line-clamp-2 text-[var(--fg-1)]" title={c.campaignName}>{c.campaignName}</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-[var(--stroke-2)] bg-[var(--bg-1)] font-medium text-[var(--fg-2)] capitalize">{c.platform}</Badge>
              {c.status && <span className="text-[10px] text-[var(--fg-3)] capitalize">{c.status}</span>}
              {c.objectiveName && (
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap border"
                  style={
                    c.objectiveColor
                      ? { background: `${c.objectiveColor}1f`, color: c.objectiveColor, borderColor: `${c.objectiveColor}55` }
                      : { background: "var(--tg-red-wash)", color: "var(--tg-red-deep)", borderColor: "transparent" }
                  }
                >
                  {c.objectiveName}
                </span>
              )}
              {c.vehicleName && (
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap border"
                  style={
                    c.vehicleColor
                      ? { background: `${c.vehicleColor}14`, color: c.vehicleColor, borderColor: `${c.vehicleColor}55` }
                      : { background: "var(--bg-1)", color: "var(--fg-2)", borderColor: "var(--stroke-2)" }
                  }
                >
                  {c.vehicleName}
                </span>
              )}
            </div>
          </div>
        </TableCell>
      )}
      {visibleCols.has("spend") && <TableCell className="text-right tabular-nums text-sm align-top py-3">{formatCurrency(c.spend)}</TableCell>}
      {visibleCols.has("conversions") && <TableCell className="text-right tabular-nums text-sm align-top py-3">{formatNumber(c.conversions, 0)}</TableCell>}
      {visibleCols.has("cpa") && <TableCell className="text-right tabular-nums text-sm font-medium align-top py-3">{formatCurrency(c.cpa)}</TableCell>}
      {visibleCols.has("ctr") && <TableCell className="text-right tabular-nums text-sm align-top py-3">{formatPercent(c.ctr ?? 0, 2)}</TableCell>}
      {visibleCols.has("cpc") && <TableCell className="text-right tabular-nums text-sm align-top py-3">{formatCurrency(c.cpc)}</TableCell>}
      {visibleCols.has("cpm") && <TableCell className="text-right tabular-nums text-sm text-[var(--fg-3)] align-top py-3">{formatCurrency(c.cpm)}</TableCell>}
    </TableRow>
  );
}
