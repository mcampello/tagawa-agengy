import { CampaignRow } from "@workspace/api-client-react";
import { formatCurrency, formatPercent, formatNumber } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

interface CampaignsTableProps {
  data: CampaignRow[];
}

export default function CampaignsTable({ data }: CampaignsTableProps) {
  const sortedData = [...data].sort((a, b) => b.spend - a.spend);

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)]">
        <CardTitle className="text-lg font-serif tracking-tight">Desempenho por Campanha</CardTitle>
      </CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-[var(--stroke-1)] hover:bg-transparent">
              <TableHead className="font-serif font-medium text-[var(--fg-3)] w-[300px]">Campanha</TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right">Invest.</TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right">Conv.</TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right">CPA</TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right">CTR</TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right">CPC</TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)] text-right">CPM</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedData.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7} className="text-center py-8 text-[var(--fg-3)]">
                  Nenhuma campanha encontrada.
                </TableCell>
              </TableRow>
            ) : (
              sortedData.map((c) => (
                <TableRow key={c.campaignId} className="border-[var(--stroke-1)] hover:bg-[var(--elevate-1)]">
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      <div className="font-medium text-sm line-clamp-1" title={c.campaignName}>
                        {c.campaignName}
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 border-[var(--stroke-2)] bg-[var(--bg-1)] font-normal text-[var(--fg-3)] capitalize">
                          {c.platform}
                        </Badge>
                        {c.status && (
                          <span className="text-[10px] text-[var(--fg-4)] capitalize">{c.status}</span>
                        )}
                        <div className="flex gap-1 overflow-hidden">
                          {c.tags?.slice(0, 2).map((t, i) => (
                            <span key={i} className="text-[10px] px-1.5 py-0 rounded bg-[var(--tg-red-wash)] text-[var(--tg-red)] whitespace-nowrap">
                              {t.value}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-sm">{formatCurrency(c.spend)}</TableCell>
                  <TableCell className="text-right tabular-nums text-sm">{formatNumber(c.conversions, 0)}</TableCell>
                  <TableCell className="text-right tabular-nums text-sm font-medium">{formatCurrency(c.cpa)}</TableCell>
                  <TableCell className="text-right tabular-nums text-sm">{formatPercent(c.ctr || 0, 2)}</TableCell>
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
