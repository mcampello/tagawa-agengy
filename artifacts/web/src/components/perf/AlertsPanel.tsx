import { useListAlerts, getListAlertsQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertCircle, AlertTriangle, Info, Loader2 } from "lucide-react";

interface AlertsPanelProps {
  productId: string;
  weekId: string;
}

export default function AlertsPanel({ productId, weekId }: AlertsPanelProps) {
  const { data: alerts, isLoading } = useListAlerts({ productId, weekId }, { query: { enabled: !!productId && !!weekId, queryKey: getListAlertsQueryKey({ productId, weekId }) } });

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none h-full">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)]">
        <CardTitle className="text-lg font-serif tracking-tight">Alertas e Anomalias</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-[var(--tg-red)]" /></div>
        ) : !alerts || alerts.length === 0 ? (
          <div className="text-center py-8 text-[var(--fg-3)] text-sm">
            Nenhuma anomalia detectada nesta semana.
          </div>
        ) : (
          <div className="divide-y divide-[var(--stroke-1)]">
            {alerts.map((alert) => {
              const isCritical = alert.level === 'critical';
              const isWarning = alert.level === 'warning';
              
              return (
                <div key={alert.id} className="p-4 flex gap-3">
                  <div className="mt-0.5 shrink-0">
                    {isCritical ? <AlertCircle className="w-4 h-4 text-[var(--tg-red)]" /> : 
                     isWarning ? <AlertTriangle className="w-4 h-4 text-[var(--tg-accent-gold)]" /> : 
                     <Info className="w-4 h-4 text-[var(--fg-3)]" />}
                  </div>
                  <div>
                    <h4 className="text-sm font-medium text-[var(--tg-ink)]">{alert.title}</h4>
                    <p className="text-sm text-[var(--fg-2)] mt-1 leading-snug">{alert.message}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
