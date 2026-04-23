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
import { ArrowDown, ArrowUp, ArrowUpDown, Download, SlidersHorizontal, Tag } from "lucide-react";

type SortKey = "campaignName" | "spend" | "conversions" | "cpa" | "ctr" | "cpc" | "cpm";
type SortDir = "asc" | "desc";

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
  const header = ["Campanha", "Plataforma", "Status", "Investimento", "Impressões", "Cliques", "CTR%", "CPC", "CPM", "Conversões", "CPA"];
  const lines = [header.join(";")];
  for (const c of rows) {
    lines.push([
      csvEscape(c.campaignName),
      csvEscape(c.platform),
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
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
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

export default function CampaignsTable({ data }: Props) {
  const [filter, setFilter] = useState("");
  const [platform, setPlatform] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [minSpend, setMinSpend] = useState<string>("");
  const [maxSpend, setMaxSpend] = useState<string>("");
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [visibleCols, setVisibleCols] = useState<Set<SortKey>>(new Set(ALL_COLUMNS.map((c) => c.key)));
  const [sortKey, setSortKey] = useState<SortKey>("spend");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const platforms = useMemo(() => Array.from(new Set(data.map((c) => c.platform))), [data]);
  const statuses = useMemo(() => Array.from(new Set(data.map((c) => (c.status ?? "").trim()).filter(Boolean))), [data]);
  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const c of data) for (const t of c.tags ?? []) set.add(t.value);
    return Array.from(set).sort();
  }, [data]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const min = minSpend ? Number(minSpend.replace(",", ".")) : null;
    const max = maxSpend ? Number(maxSpend.replace(",", ".")) : null;
    return data.filter((c) => {
      if (platform !== "all" && c.platform !== platform) return false;
      if (statusFilter !== "all" && (c.status ?? "") !== statusFilter) return false;
      if (min != null && c.spend < min) return false;
      if (max != null && c.spend > max) return false;
      if (q && !c.campaignName.toLowerCase().includes(q) && !(c.tags ?? []).some((t) => t.value.toLowerCase().includes(q))) return false;
      if (selectedTags.size > 0) {
        const tagSet = new Set((c.tags ?? []).map((t) => t.value));
        for (const t of selectedTags) if (!tagSet.has(t)) return false;
      }
      return true;
    });
  }, [data, filter, platform, statusFilter, minSpend, maxSpend, selectedTags]);

  const sorted = useMemo(() => {
    const accessor = SORT_ACCESSOR[sortKey];
    const arr = [...filtered];
    arr.sort((a, b) => {
      const av = accessor(a);
      const bv = accessor(b);
      if (typeof av === "string" && typeof bv === "string") {
        return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      const an = typeof av === "number" ? av : 0;
      const bn = typeof bv === "number" ? bv : 0;
      return sortDir === "asc" ? an - bn : bn - an;
    });
    return arr;
  }, [filtered, sortKey, sortDir]);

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

  function toggleTag(tag: string) {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag); else next.add(tag);
      return next;
    });
  }

  function SortIcon({ k }: { k: SortKey }) {
    if (sortKey !== k) return <ArrowUpDown className="w-3 h-3 inline ml-1 opacity-40" />;
    return sortDir === "asc" ? <ArrowUp className="w-3 h-3 inline ml-1" /> : <ArrowDown className="w-3 h-3 inline ml-1" />;
  }

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
      <CardHeader className="pb-3 border-b border-[var(--stroke-1)]">
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-1">
              <div className="eyebrow text-[var(--fg-3)]">Detalhamento</div>
              <CardTitle className="text-base font-serif font-medium tracking-tight">Desempenho por Campanha</CardTitle>
              <p className="text-xs text-[var(--fg-3)]">Filtre, ordene e exporte as campanhas desta semana.</p>
            </div>
            <Button variant="outline" size="sm" className="h-8" onClick={() => downloadCsv(sorted)}>
              <Download className="w-3.5 h-3.5 mr-1.5" />
              Exportar CSV
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              placeholder="Buscar campanha ou tag…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="h-8 w-[220px] bg-[var(--bg-1)] border-[var(--stroke-1)]"
            />
            <Select value={platform} onValueChange={setPlatform}>
              <SelectTrigger className="h-8 w-[140px] bg-[var(--bg-1)] border-[var(--stroke-1)] capitalize">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas plataformas</SelectItem>
                {platforms.map((p) => (
                  <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-8 w-[140px] bg-[var(--bg-1)] border-[var(--stroke-1)] capitalize">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos status</SelectItem>
                {statuses.map((s) => (
                  <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex items-center gap-1">
              <Input
                placeholder="Invest. min"
                value={minSpend}
                onChange={(e) => setMinSpend(e.target.value)}
                className="h-8 w-[100px] bg-[var(--bg-1)] border-[var(--stroke-1)]"
              />
              <span className="text-xs text-[var(--fg-4)]">–</span>
              <Input
                placeholder="max"
                value={maxSpend}
                onChange={(e) => setMaxSpend(e.target.value)}
                className="h-8 w-[80px] bg-[var(--bg-1)] border-[var(--stroke-1)]"
              />
            </div>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="h-8">
                  <Tag className="w-3.5 h-3.5 mr-1.5" />
                  Tags{selectedTags.size > 0 ? ` (${selectedTags.size})` : ""}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-3 max-h-[280px] overflow-auto bg-[var(--bg-2)] border-[var(--stroke-1)]">
                {allTags.length === 0 ? (
                  <div className="text-xs text-[var(--fg-3)]">Nenhuma tag detectada.</div>
                ) : (
                  <div className="space-y-2">
                    {allTags.map((t) => (
                      <Label key={t} className="flex items-center gap-2 text-sm cursor-pointer">
                        <Checkbox checked={selectedTags.has(t)} onCheckedChange={() => toggleTag(t)} />
                        <span>{t}</span>
                      </Label>
                    ))}
                    {selectedTags.size > 0 && (
                      <Button variant="ghost" size="sm" className="h-7 w-full mt-2" onClick={() => setSelectedTags(new Set())}>
                        Limpar
                      </Button>
                    )}
                  </div>
                )}
              </PopoverContent>
            </Popover>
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
                <TableCell colSpan={visibleCols.size} className="text-center py-8 text-[var(--fg-3)]">
                  Nenhuma campanha encontrada.
                </TableCell>
              </TableRow>
            ) : (
              sorted.map((c, idx) => (
                <TableRow
                  key={c.campaignId}
                  className={`border-[var(--stroke-1)] hover:bg-[var(--elevate-1)] ${idx % 2 === 1 ? "bg-[var(--bg-1)]/40" : ""}`}
                >
                  {visibleCols.has("campaignName") && (
                    <TableCell className="py-3 align-top">
                      <div className="flex flex-col gap-1.5">
                        <div className="font-medium text-sm leading-snug line-clamp-2 text-[var(--fg-1)]" title={c.campaignName}>{c.campaignName}</div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-[var(--stroke-2)] bg-[var(--bg-1)] font-medium text-[var(--fg-2)] capitalize">
                            {c.platform}
                          </Badge>
                          {c.status && <span className="text-[10px] text-[var(--fg-3)] capitalize">{c.status}</span>}
                          {(c.tags ?? []).slice(0, 3).map((t, i) => (
                            <span key={i} className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)] font-medium whitespace-nowrap">
                              {t.value}
                            </span>
                          ))}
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
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
