import { useGetOverview } from "@workspace/api-client-react";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, AlertTriangle, AlertCircle } from "lucide-react";

export default function Overview() {
  const { data: overview, isLoading } = useGetOverview();

  if (isLoading) {
    return <div className="flex py-12 justify-center"><Loader2 className="w-6 h-6 animate-spin text-[var(--tg-red)]" /></div>;
  }

  const cards = overview || [];

  return (
    <div className="space-y-8">
      <header>
        <h1 className="h1">Visão Geral</h1>
        <p className="lead mt-2">Status semanal dos produtos ativos.</p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {cards.map((card) => (
          <Link key={card.productId} href={`/produtos/${card.productId}`}>
            <Card className="hover-elevate cursor-pointer h-full transition-all border-[var(--stroke-1)] hover:border-[var(--tg-red)]">
              <CardHeader className="pb-2">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="eyebrow mb-1">{card.clientName}</div>
                    <CardTitle className="text-xl font-serif tracking-tight">{card.productName}</CardTitle>
                  </div>
                  <Badge variant="outline" className={`
                    ${card.statusColor === 'green' ? 'bg-[var(--tg-accent-matcha)]/10 text-[var(--tg-accent-matcha)] border-[var(--tg-accent-matcha)]/20' : ''}
                    ${card.statusColor === 'yellow' ? 'bg-[var(--tg-accent-gold)]/10 text-[var(--tg-accent-gold)] border-[var(--tg-accent-gold)]/20' : ''}
                    ${card.statusColor === 'red' ? 'bg-[var(--tg-red)]/10 text-[var(--tg-red)] border-[var(--tg-red)]/20' : ''}
                    ${card.statusColor === 'gray' ? 'bg-[var(--bg-3)] text-[var(--fg-3)]' : ''}
                  `}>
                    {card.currentWeekStatus === 'importada' ? 'Importada' : 
                     card.currentWeekStatus === 'sem_veiculacao' ? 'Sem veiculação' : 'Pendente'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-4 mt-4">
                  <div className="flex -space-x-2">
                    {(['meta', 'google', 'tiktok'] as const).map(p => {
                      const isImported = card.importedPlatforms.includes(p);
                      const colorVar = `--platform-${p}`;
                      return (
                        <div 
                          key={p}
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold border-2 border-[var(--bg-2)] ${isImported ? 'text-white' : 'bg-[var(--bg-3)] text-[var(--fg-4)]'}`}
                          style={{ backgroundColor: isImported ? `var(${colorVar})` : undefined }}
                          title={p}
                        >
                          {p.charAt(0).toUpperCase()}
                        </div>
                      )
                    })}
                  </div>
                  
                  <div className="flex ml-auto gap-3 text-sm">
                    {card.criticalAlertCount > 0 && (
                      <div className="flex items-center gap-1 text-[var(--tg-red)]">
                        <AlertCircle className="w-4 h-4" />
                        <span className="font-medium tabular-nums">{card.criticalAlertCount}</span>
                      </div>
                    )}
                    {card.warningAlertCount > 0 && (
                      <div className="flex items-center gap-1 text-[var(--tg-accent-gold)]">
                        <AlertTriangle className="w-4 h-4" />
                        <span className="font-medium tabular-nums">{card.warningAlertCount}</span>
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
        {cards.length === 0 && (
          <div className="col-span-full py-12 text-center text-[var(--fg-3)] border border-dashed rounded-lg border-[var(--stroke-1)]">
            Nenhum produto encontrado. Adicione clientes e produtos.
          </div>
        )}
      </div>
    </div>
  );
}
