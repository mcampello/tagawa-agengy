import { useMemo, useState } from "react";
import { CampaignRow } from "@workspace/api-client-react";
import { formatCurrency, formatPercent, formatNumber } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowDown, ArrowUp, ArrowUpDown, Download } from "lucide-react";

type SortKey = "spend" | "conversions" | "cpa" | "ctr" | "cpc" | "cpm" | "campaignName";
type SortDir = "asc" | "desc";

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

export default function CampaignsTable({ data }: Props) {
  const [filter, setFilter] = useState("");
  const [platform, setPlatform] = useState<string>("all");
  const [sortKey, setSortKey] = useState<SortKey>("spend");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return data.filter((c) => {
      if (platform !== "all" && c.platform !== platform) return false;
      if (q && !c.campaignName.toLowerCase().includes(q) && !(c.tags ?? []).some((t) => t.value.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [data, filter, platform]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      const av = (a as any)[sortKey];
      const bv = (b as any)[sortKey];
      if (typeof av === "string") return sortDir === "asc" ? av.localeCompare(bv ?? "") : (bv ?? "").localeCompare(av);
      const an = (av ?? 0) as number;
      const bn = (bv ?? 0) as number;
      return sortDir === "asc" ? an - bn : bn - an;
    });
    return arr;
  }, [filtered, sortKey, sortDir]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir(key === "campaignName" ? "asc" : "desc"); }
  }

  function SortIcon({ k }: { k: SortKey }) {
    if (sortKey !== k) return <ArrowUpDown className="w-3 h-3 inline ml-1 opacity-40" />;
    return sortDir === "asc" ? <ArrowUp className="w-3 h-3 inline ml-1" /> : <ArrowDown className="w-3 h-3 inline ml-1" />;
  }

  const platforms = useMemo(() => Array.from(new Set(data.map((c) => c.platform))), [data]);

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
      <CardHeader className="pb-3 border-b border-[var(--stroke-1)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <CardTitle className="text-lg font-serif tracking-tight">Desempenho por Campanha</CardTitle>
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
            <Button variant="outline" size="sm" className="h-8" onClick={() => downloadCsv(sorted)}>
              <Download className="w-3.5 h-3.5 mr-1.5" />
              Exportar CSV
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-[var(--stroke-1)] hover:bg-transparent">
              <TableHead className="font-serif font-medium text-[var(--fg-3)] w-[300px] cursor-pointer select-none" onClick={() => toggleSort("campaignName")}>Campanha<SortIcon k="campaignName" /></TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right cursor-pointer select-none" onClick={() => toggleSort("spend")}>Invest.<SortIcon k="spend" /></TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right cursor-pointer select-none" onClick={() => toggleSort("conversions")}>Conv.<SortIcon k="conversions" /></TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right cursor-pointer select-none" onClick={() => toggleSort("cpa")}>CPA<SortIcon k="cpa" /></TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right cursor-pointer select-none" onClick={() => toggleSort("ctr")}>CTR<SortIcon k="ctr" /></TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right cursor-pointer select-none" onClick={() => toggleSort("cpc")}>CPC<SortIcon k="cpc" /></TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right cursor-pointer select-none" onClick={() => toggleSort("cpm")}>CPM<SortIcon k="cpm" /></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7} className="text-center py-8 text-[var(--fg-3)]">
                  Nenhuma campanha encontrada.
                </TableCell>
              </TableRow>
            ) : (
              sorted.map((c) => (
                <TableRow key={c.campaignId} className="border-[var(--stroke-1)] hover:bg-[var(--elevate-1)]">
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      <div className="font-medium text-sm line-clamp-1" title={c.campaignName}>{c.campaignName}</div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 border-[var(--stroke-2)] bg-[var(--bg-1)] font-normal text-[var(--fg-3)] capitalize">
                          {c.platform}
                        </Badge>
                        {c.status && <span className="text-[10px] text-[var(--fg-4)] capitalize">{c.status}</span>}
                        {(c.tags ?? []).slice(0, 3).map((t, i) => (
                          <span key={i} className="text-[10px] px-1.5 py-0 rounded bg-[var(--tg-red-wash)] text-[var(--tg-red)] whitespace-nowrap">
                            {t.value}
                          </span>
                        ))}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-sm">{formatCurrency(c.spend)}</TableCell>
                  <TableCell className="text-right tabular-nums text-sm">{formatNumber(c.conversions, 0)}</TableCell>
                  <TableCell className="text-right tabular-nums text-sm font-medium">{formatCurrency(c.cpa)}</TableCell>
                  <TableCell className="text-right tabular-nums text-sm">{formatPercent(c.ctr ?? 0, 2)}</TableCell>
                  <TableCell className="text-right tabular-nums text-sm">{formatCurrency(c.cpc)}</TableCell>
                  <TableCell className="text-right tabular-nums text-sm text-[var(--fg-3)]">{formatCurrency(c.cpm)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
