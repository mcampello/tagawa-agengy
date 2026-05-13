import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useGetSyncSettings, useUpdateSyncSettings, getGetSyncSettingsQueryKey } from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ChevronLeft, Settings as SettingsIcon, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

const WEEKDAYS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

export default function SyncSettingsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: settings, isLoading } = useGetSyncSettings();
  const updateMut = useUpdateSyncSettings();

  const [day, setDay] = useState(1);
  const [hour, setHour] = useState(8);
  const [minute, setMinute] = useState(0);
  const [window, setWindow] = useState("previous_week");
  const [csvFallback, setCsvFallback] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setDay(settings.autoSyncDayOfWeek);
    setHour(settings.autoSyncHour);
    setMinute(settings.autoSyncMinute);
    setWindow(settings.autoSyncWindow);
    setCsvFallback(settings.metaAllowCsvFallback);
  }, [settings]);

  const handleSave = () => {
    updateMut.mutate(
      { data: { autoSyncDayOfWeek: day, autoSyncHour: hour, autoSyncMinute: minute, autoSyncWindow: window as "previous_week" | "last_two_weeks" | "current_week", metaAllowCsvFallback: csvFallback } },
      {
        onSuccess: () => {
          toast({ title: "Configurações salvas" });
          qc.invalidateQueries({ queryKey: getGetSyncSettingsQueryKey() });
        },
        onError: (err) => toast({ title: "Erro ao salvar", description: (err as Error).message, variant: "destructive" }),
      },
    );
  };

  return (
    <div className="px-6 py-8 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><SettingsIcon className="w-6 h-6 text-[var(--tg-red)]" /> Configurações de sincronização</h1>
          <p className="text-sm text-[var(--fg-3)] mt-1">Defina o agendamento da execução automática para todos os clientes habilitados.</p>
        </div>
        <Link href="/sync"><Button variant="outline" size="sm"><ChevronLeft className="w-4 h-4 mr-1" />Voltar</Button></Link>
      </div>

      {isLoading || !settings ? (
        <div className="p-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>
      ) : (
        <Card className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[var(--fg-3)] mb-1">Dia da semana</label>
              <select value={day} onChange={(e) => setDay(Number(e.target.value))} className="w-full h-11 border border-[var(--stroke-strong)] rounded-xl px-4 bg-white text-sm focus:outline-none focus:border-[var(--fg-1)] focus:ring-2 focus:ring-[var(--fg-1)]/10" data-testid="select-day">
                {WEEKDAYS.map((label, idx) => <option key={idx} value={idx}>{label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-[var(--fg-3)] mb-1">Hora</label>
              <input type="number" min={0} max={23} value={hour} onChange={(e) => setHour(Number(e.target.value))} className="w-full h-11 border border-[var(--stroke-strong)] rounded-xl px-4 bg-white text-sm focus:outline-none focus:border-[var(--fg-1)] focus:ring-2 focus:ring-[var(--fg-1)]/10" data-testid="input-hour" />
            </div>
            <div>
              <label className="block text-xs text-[var(--fg-3)] mb-1">Minuto</label>
              <input type="number" min={0} max={59} value={minute} onChange={(e) => setMinute(Number(e.target.value))} className="w-full h-11 border border-[var(--stroke-strong)] rounded-xl px-4 bg-white text-sm focus:outline-none focus:border-[var(--fg-1)] focus:ring-2 focus:ring-[var(--fg-1)]/10" data-testid="input-minute" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[var(--fg-3)] mb-1">Janela de sincronização</label>
            <select value={window} onChange={(e) => setWindow(e.target.value)} className="w-full h-11 border border-[var(--stroke-strong)] rounded-xl px-4 bg-white text-sm focus:outline-none focus:border-[var(--fg-1)] focus:ring-2 focus:ring-[var(--fg-1)]/10" data-testid="select-window">
              <option value="previous_week">Semana anterior</option>
              <option value="last_two_weeks">Últimas 2 semanas</option>
              <option value="current_week">Semana atual</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <input type="checkbox" id="csvFallback" checked={csvFallback} onChange={(e) => setCsvFallback(e.target.checked)} data-testid="checkbox-csv-fallback" />
            <label htmlFor="csvFallback" className="text-sm">Permitir fallback de CSV (importação manual continua disponível)</label>
          </div>
          <div className="text-xs text-[var(--fg-4)] border-t border-[var(--stroke-1)] pt-3">
            Fuso horário: <span className="font-medium">{settings.timezone}</span>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button onClick={handleSave} disabled={updateMut.isPending} data-testid="button-save-settings">
              {updateMut.isPending && <Loader2 className="w-4 h-4 animate-spin mr-1" />}Salvar
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
