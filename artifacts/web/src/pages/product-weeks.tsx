import { useGetProduct, useListWeeks, useUpdateWeekStatus, getListWeeksQueryKey, getGetProductQueryKey, type WeekStatus } from "@workspace/api-client-react";
import { Link, useRoute } from "wouter";
import { Loader2 } from "lucide-react";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbSeparator, BreadcrumbPage } from "@/components/ui/breadcrumb";
import { formatWeek } from "@/lib/format";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export default function ProductWeeks() {
  const [, params] = useRoute("/produtos/:productId/semanas");
  const productId = params?.productId || "";
  const queryClient = useQueryClient();

  const { data: product } = useGetProduct(productId, { query: { enabled: !!productId, queryKey: getGetProductQueryKey(productId) } });
  const { data: weeks, isLoading } = useListWeeks({ productId }, { query: { enabled: !!productId, queryKey: getListWeeksQueryKey({ productId }) } });
  const updateWeekStatus = useUpdateWeekStatus();

  const [reasonOpen, setReasonOpen] = useState(false);
  const [editingWeekId, setEditingWeekId] = useState<string | null>(null);
  const [reasonText, setReasonText] = useState("");

  const sortedWeeks = [...(weeks || [])].sort((a, b) => b.year - a.year || b.isoWeek - a.isoWeek);

  const handleStatusChange = (weekId: string, newStatus: string) => {
    if (newStatus === "sem_veiculacao") {
      setEditingWeekId(weekId);
      setReasonText("");
      setReasonOpen(true);
    } else {
      const allowed = new Set<WeekStatus>(["pendente", "importada", "sem_veiculacao"]);
      if (!allowed.has(newStatus as WeekStatus)) return;
      updateWeekStatus.mutate({
        id: weekId,
        data: { status: newStatus as WeekStatus, noDataReason: null }
      }, {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: getListWeeksQueryKey({ productId }) })
      });
    }
  };

  const handleReasonSubmit = () => {
    if (!editingWeekId) return;
    updateWeekStatus.mutate({ 
      id: editingWeekId, 
      data: { status: "sem_veiculacao" as WeekStatus, noDataReason: reasonText } 
    }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListWeeksQueryKey({ productId }) });
        setReasonOpen(false);
      }
    });
  };

  return (
    <div className="space-y-8">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild><Link href={`/produtos/${productId}`}>Painel</Link></BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="font-serif" />
          <BreadcrumbItem>
            <BreadcrumbPage>Semanas</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <header>
        <h1 className="h1">Gestão de Semanas</h1>
        <p className="lead mt-2">Controle o status de importação e veiculação.</p>
      </header>

      {isLoading ? (
        <div className="flex py-12 justify-center"><Loader2 className="w-6 h-6 animate-spin text-[var(--tg-red)]" /></div>
      ) : (
        <div className="border border-[var(--stroke-1)] rounded-md bg-[var(--bg-2)] overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="border-[var(--stroke-1)] hover:bg-transparent">
                <TableHead className="font-serif font-medium text-[var(--fg-3)]">Semana</TableHead>
                <TableHead className="font-serif font-medium text-[var(--fg-3)]">Plataformas</TableHead>
                <TableHead className="font-serif font-medium text-[var(--fg-3)]">Status</TableHead>
                <TableHead className="text-right font-serif font-medium text-[var(--fg-3)]">Ação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedWeeks.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={4} className="text-center py-8 text-[var(--fg-3)]">Nenhuma semana encontrada.</TableCell>
                </TableRow>
              ) : (
                sortedWeeks.map((week) => (
                  <TableRow key={week.id} className="border-[var(--stroke-1)] hover:bg-[var(--elevate-1)]">
                    <TableCell className="font-medium">
                      {formatWeek(week.isoWeek, week.weekStart, week.weekEnd)}
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        {week.importedPlatforms.length === 0 ? <span className="text-[var(--fg-4)] text-sm">-</span> : 
                          week.importedPlatforms.map(p => (
                            <Badge key={p} variant="outline" className="text-[10px] capitalize bg-[var(--bg-1)] border-[var(--stroke-2)] font-normal text-[var(--fg-3)]">
                              {p}
                            </Badge>
                          ))
                        }
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={`
                        ${week.status === 'importada' ? 'bg-[var(--tg-accent-matcha)]/10 text-[var(--tg-accent-matcha)] border-[var(--tg-accent-matcha)]/20' : ''}
                        ${week.status === 'sem_veiculacao' ? 'bg-[var(--tg-accent-gold)]/10 text-[var(--tg-accent-gold)] border-[var(--tg-accent-gold)]/20' : ''}
                        ${week.status === 'pendente' ? 'bg-[var(--bg-3)] text-[var(--fg-3)]' : ''}
                      `}>
                        {week.status === 'importada' ? 'Importada' : week.status === 'sem_veiculacao' ? 'Sem Veiculação' : 'Pendente'}
                      </Badge>
                      {week.noDataReason && <div className="text-xs text-[var(--fg-4)] mt-1">{week.noDataReason}</div>}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end w-40 ml-auto">
                        <Select value={week.status} onValueChange={(v) => handleStatusChange(week.id, v)}>
                          <SelectTrigger className="h-8 text-xs bg-[var(--bg-1)]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pendente">Pendente</SelectItem>
                            <SelectItem value="importada" disabled>Importada</SelectItem>
                            <SelectItem value="sem_veiculacao">Sem Veiculação</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={reasonOpen} onOpenChange={setReasonOpen}>
        <DialogContent className="bg-[var(--bg-3)] border-[var(--stroke-1)] sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">Motivo Sem Veiculação</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Input 
              value={reasonText} 
              onChange={(e) => setReasonText(e.target.value)} 
              placeholder="Ex: Produto fora de estoque" 
              className="bg-[var(--bg-1)] border-[var(--stroke-1)] focus-visible:ring-[var(--tg-red)]"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReasonOpen(false)}>Cancelar</Button>
            <Button onClick={handleReasonSubmit} disabled={!reasonText.trim() || updateWeekStatus.isPending}>
              {updateWeekStatus.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
