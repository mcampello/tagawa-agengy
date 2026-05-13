import { useEffect, useMemo, useState } from "react";
import { useRoute, Link } from "wouter";
import {
  useListClients,
  useListObjectives,
  useListVehicles,
  useCreateObjective,
  useUpdateObjective,
  useDeleteObjective,
  useReorderObjectives,
  useCreateVehicle,
  useUpdateVehicle,
  useDeleteVehicle,
  useReorderVehicles,
  getListObjectivesQueryKey,
  getListVehiclesQueryKey,
  ApiError,
  useGetSyncSettings,
  useUpdateSyncSettings,
  getGetSyncSettingsQueryKey,
  type Objective,
  type Vehicle,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList,
  BreadcrumbSeparator, BreadcrumbPage,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Loader2, Plus, Pencil, Archive, ArchiveRestore, Trash2, GripVertical, Check } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

type Item = { id: string; name: string; isArchived: boolean; sortOrder: number; color?: string | null; usageCount: number };

const COLOR_PALETTE: { value: string; label: string }[] = [
  { value: "#b4161b", label: "Vermelho Tagawa" },
  { value: "#7c0f12", label: "Vinho" },
  { value: "#ea580c", label: "Laranja" },
  { value: "#c1923a", label: "Ouro" },
  { value: "#6b8e4e", label: "Matcha" },
  { value: "#059669", label: "Esmeralda" },
  { value: "#0d9488", label: "Teal" },
  { value: "#0891b2", label: "Ciano" },
  { value: "#2563eb", label: "Azul" },
  { value: "#4f46e5", label: "Índigo" },
  { value: "#7c3aed", label: "Violeta" },
  { value: "#db2777", label: "Magenta" },
  { value: "#475569", label: "Ardósia" },
  { value: "#737373", label: "Neutro" },
];

export default function ClientConfig() {
  const [, params] = useRoute("/clientes/:clientId/configuracoes");
  const clientId = params?.clientId ?? "";
  const { data: clients } = useListClients();
  const client = clients?.find((c) => c.id === clientId);

  if (!client) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-[var(--fg-3)]">{clients ? "Cliente não encontrado." : "Carregando…"}</p>
        <Button asChild variant="outline"><Link href="/clientes">Voltar</Link></Button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem><BreadcrumbLink asChild><Link href="/clientes">Clientes</Link></BreadcrumbLink></BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem><BreadcrumbLink asChild><Link href={`/clientes/${clientId}/produtos`}>{client.name}</Link></BreadcrumbLink></BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem><BreadcrumbPage>Configurações</BreadcrumbPage></BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div>
        <h1 className="text-3xl tracking-tight text-[var(--tg-ink)]">Configurações</h1>
        <p className="text-sm text-[var(--fg-3)] mt-1">
          Objetivos e veículos da sua conta — valem para todos os seus clientes. Alterações aqui aparecem imediatamente em {client.name} e em qualquer outro cliente. Arraste para reordenar e clique no ponto colorido para definir uma cor.
        </p>
      </div>

      <MetaConnectionCard clientId={clientId} clientName={client.name} initialAdAccount={client.metaAdAccountId ?? ""} initialAuto={client.metaAutoSyncEnabled !== false} />
      <MetaTokenCard />
      <ScheduleOverrideCard clientId={clientId} clientName={client.name} client={client} />
      <ObjectivesCard />
      <VehiclesCard />
    </div>
  );
}

function MetaConnectionCard({ clientId, clientName, initialAdAccount, initialAuto }: { clientId: string; clientName: string; initialAdAccount: string; initialAuto: boolean }) {
  const [adAccount, setAdAccount] = useState(initialAdAccount);
  const [autoSync, setAutoSync] = useState(initialAuto);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; accountName: string | null; message: string | null } | null>(null);
  const { toast } = useToast();
  const qc = useQueryClient();
  // Persistent token health chip + last verification timestamp pulled from
  // the global sync_settings row (updated by the scheduler hourly token check
  // and by manual /clients/:id/meta/test calls).
  const { data: settings } = useGetSyncSettings();

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL.replace(/\/$/, "")}/api/clients/${clientId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: clientName, metaAdAccountId: adAccount.trim() || null, metaAutoSyncEnabled: autoSync }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      qc.invalidateQueries({ queryKey: ["/clients"] });
      toast({ title: "Conexão Meta salva" });
    } catch (err) {
      toast({ title: "Erro ao salvar", description: (err as Error).message, variant: "destructive" });
    } finally { setSaving(false); }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL.replace(/\/$/, "")}/api/clients/${clientId}/meta/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ metaAdAccountId: adAccount.trim() || null }),
      });
      const data = await res.json();
      setTestResult(data);
      if (data.ok) toast({ title: "Conexão OK", description: data.accountName ?? "Token válido" });
      else toast({ title: "Falha na conexão", description: data.message ?? "", variant: "destructive" });
    } catch (err) {
      toast({ title: "Erro de rede", description: (err as Error).message, variant: "destructive" });
    } finally { setTesting(false); }
  };

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)]">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)] flex-row items-center justify-between">
        <CardTitle className="text-base tracking-tight">Conexão Meta (API direta)</CardTitle>
        {settings && (() => {
          const s = settings.tokenStatus;
          const cls = s === "ok" ? "bg-emerald-100 text-emerald-700"
            : s === "expiring_soon" ? "bg-amber-100 text-amber-800"
            : s === "invalid" ? "bg-red-100 text-red-800"
            : "bg-slate-100 text-slate-700";
          const label = s === "ok" ? "Token OK"
            : s === "expiring_soon" ? "Token expirando"
            : s === "invalid" ? "Token inválido"
            : "Token não verificado";
          const ts = settings.tokenStatusCheckedAt
            ? new Date(settings.tokenStatusCheckedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
            : null;
          return (
            <div className="flex flex-col items-end gap-0.5" data-testid="chip-token-health">
              <span className={`text-xs px-2 py-0.5 rounded ${cls}`}>{label}</span>
              {ts && <span className="text-[10px] text-[var(--fg-4)]">verificado {ts}</span>}
            </div>
          );
        })()}
      </CardHeader>
      <CardContent className="p-4 space-y-3">
        <div>
          <label className="block text-xs text-[var(--fg-3)] mb-1">ID da conta de anúncios (ex.: act_123456789)</label>
          <Input value={adAccount} onChange={(e) => setAdAccount(e.target.value)} placeholder="act_..." data-testid="input-meta-ad-account" />
        </div>
        <div className="flex items-center gap-2">
          <input id="autoSync" type="checkbox" checked={autoSync} onChange={(e) => setAutoSync(e.target.checked)} data-testid="checkbox-auto-sync" />
          <label htmlFor="autoSync" className="text-sm">Sincronizar automaticamente conforme agendamento global</label>
        </div>
        {testResult && (
          <div className={`text-xs rounded p-2 ${testResult.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
            {testResult.ok ? `✓ ${testResult.accountName ?? "Token válido"}` : `✗ ${testResult.message ?? "Falha"}`}
          </div>
        )}
        <div className="flex gap-2 pt-1">
          <Button variant="outline" onClick={handleTest} disabled={testing} data-testid="button-test-meta">
            {testing && <Loader2 className="w-4 h-4 animate-spin mr-1" />}Testar conexão
          </Button>
          <Button onClick={handleSave} disabled={saving} data-testid="button-save-meta">
            {saving && <Loader2 className="w-4 h-4 animate-spin mr-1" />}Salvar
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function MetaTokenCard() {
  const { data: settings } = useGetSyncSettings();
  const updateMut = useUpdateSyncSettings();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [token, setToken] = useState("");
  const configured = settings?.metaSystemUserTokenConfigured ?? false;

  const handleSave = () => {
    const trimmed = token.trim();
    updateMut.mutate(
      { data: { metaSystemUserToken: trimmed === "" ? null : trimmed } },
      {
        onSuccess: () => {
          toast({ title: trimmed ? "Token salvo" : "Token removido" });
          setToken("");
          qc.invalidateQueries({ queryKey: getGetSyncSettingsQueryKey() });
        },
        onError: (err) => toast({ title: "Erro ao salvar", description: (err as Error).message, variant: "destructive" }),
      },
    );
  };

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)]">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)]">
        <CardTitle className="text-base tracking-tight">Token Meta (System User)</CardTitle>
      </CardHeader>
      <CardContent className="p-4 space-y-3">
        <p className="text-xs text-[var(--fg-3)]">
          Token de acesso do System User do Business Manager. Use um token <strong>sem expiração</strong> para evitar quebras na sincronização. O valor fica salvo no banco e vale para todos os seus clientes.
        </p>
        <div className="flex items-center gap-2 text-xs">
          <span className={`px-2 py-0.5 rounded ${configured ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>
            {configured ? "Token configurado" : "Sem token"}
          </span>
          {settings?.tokenStatusMessage && configured && (
            <span className="text-[var(--fg-4)] truncate">{settings.tokenStatusMessage}</span>
          )}
        </div>
        <div>
          <label className="block text-xs text-[var(--fg-3)] mb-1">Novo token</label>
          <Input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={configured ? "Cole aqui para substituir o token atual" : "Cole o System User Access Token"}
            data-testid="input-meta-token"
            autoComplete="off"
          />
        </div>
        <div className="flex gap-2 pt-1">
          <Button onClick={handleSave} disabled={updateMut.isPending || token.trim() === ""} data-testid="button-save-meta-token">
            {updateMut.isPending && <Loader2 className="w-4 h-4 animate-spin mr-1" />}Salvar token
          </Button>
          {configured && (
            <Button
              variant="outline"
              onClick={() => {
                setToken("");
                updateMut.mutate(
                  { data: { metaSystemUserToken: null } },
                  {
                    onSuccess: () => { toast({ title: "Token removido" }); qc.invalidateQueries({ queryKey: getGetSyncSettingsQueryKey() }); },
                    onError: (err) => toast({ title: "Erro ao remover", description: (err as Error).message, variant: "destructive" }),
                  },
                );
              }}
              disabled={updateMut.isPending}
              data-testid="button-clear-meta-token"
            >
              Remover token salvo
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function ScheduleOverrideCard({ clientId, clientName, client }: { clientId: string; clientName: string; client: { metaAutoSyncEnabled?: boolean; metaAdAccountId?: string | null; syncOverrideDayOfWeek?: number | null; syncOverrideHour?: number | null; syncOverrideMinute?: number | null; syncOverrideWindow?: string | null } }) {
  const [day, setDay] = useState<string>(client.syncOverrideDayOfWeek == null ? "" : String(client.syncOverrideDayOfWeek));
  const [hour, setHour] = useState<string>(client.syncOverrideHour == null ? "" : String(client.syncOverrideHour));
  const [minute, setMinute] = useState<string>(client.syncOverrideMinute == null ? "" : String(client.syncOverrideMinute));
  const [windowSel, setWindowSel] = useState<string>(client.syncOverrideWindow ?? "");
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  const handleSave = async () => {
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        name: clientName,
        metaAdAccountId: client.metaAdAccountId ?? null,
        metaAutoSyncEnabled: client.metaAutoSyncEnabled !== false,
        syncOverrideDayOfWeek: day === "" ? null : Number(day),
        syncOverrideHour: hour === "" ? null : Number(hour),
        syncOverrideMinute: minute === "" ? null : Number(minute),
        syncOverrideWindow: windowSel === "" ? null : windowSel,
      };
      const res = await fetch(`${import.meta.env.BASE_URL.replace(/\/$/, "")}/api/clients/${clientId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      qc.invalidateQueries({ queryKey: ["/clients"] });
      toast({ title: "Agendamento personalizado salvo" });
    } catch (err) {
      toast({ title: "Erro ao salvar", description: (err as Error).message, variant: "destructive" });
    } finally { setSaving(false); }
  };

  const handleClear = () => { setDay(""); setHour(""); setMinute(""); setWindowSel(""); };

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)]">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)]">
        <CardTitle className="text-base tracking-tight">Personalizar agendamento</CardTitle>
      </CardHeader>
      <CardContent className="p-4 space-y-3">
        <p className="text-xs text-[var(--fg-3)]">Sobrescreve o agendamento global para este cliente. Deixe em branco para usar os valores padrão.</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs text-[var(--fg-3)] mb-1">Dia da semana</label>
            <select value={day} onChange={(e) => setDay(e.target.value)} className="w-full border rounded-md px-2 py-1.5 bg-[var(--bg-1)]" data-testid="select-override-day">
              <option value="">— padrão —</option>
              {["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"].map((label, i) => (
                <option key={i} value={i}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[var(--fg-3)] mb-1">Hora</label>
            <Input type="number" min={0} max={23} value={hour} onChange={(e) => setHour(e.target.value)} placeholder="—" data-testid="input-override-hour" />
          </div>
          <div>
            <label className="block text-xs text-[var(--fg-3)] mb-1">Minuto</label>
            <Input type="number" min={0} max={59} value={minute} onChange={(e) => setMinute(e.target.value)} placeholder="—" data-testid="input-override-minute" />
          </div>
          <div>
            <label className="block text-xs text-[var(--fg-3)] mb-1">Janela</label>
            <select value={windowSel} onChange={(e) => setWindowSel(e.target.value)} className="w-full border rounded-md px-2 py-1.5 bg-[var(--bg-1)]" data-testid="select-override-window">
              <option value="">— padrão —</option>
              <option value="previous_week">Semana anterior</option>
              <option value="last_two_weeks">Últimas 2 semanas</option>
              <option value="current_week">Semana atual</option>
            </select>
          </div>
        </div>
        <div className="flex gap-2 pt-1">
          <Button variant="outline" onClick={handleClear} data-testid="button-clear-override">Limpar</Button>
          <Button onClick={handleSave} disabled={saving} data-testid="button-save-override">
            {saving && <Loader2 className="w-4 h-4 animate-spin mr-1" />}Salvar
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ColorSwatch({
  color,
  onChange,
  label,
}: {
  color: string | null | undefined;
  onChange: (next: string | null) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const display = color ?? "transparent";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${label}: alterar cor`}
          className="w-5 h-5 rounded-full border border-[var(--stroke-2)] shrink-0 flex items-center justify-center"
          style={{ background: display, backgroundImage: color ? undefined : "repeating-linear-gradient(45deg, var(--bg-1) 0 3px, var(--stroke-1) 3px 6px)" }}
        />
      </PopoverTrigger>
      <PopoverContent className="w-56 p-3 bg-[var(--bg-2)] border-[var(--stroke-1)]">
        <div className="text-[11px] uppercase tracking-wider text-[var(--fg-4)] mb-2">Cor</div>
        <div className="grid grid-cols-7 gap-1.5">
          {COLOR_PALETTE.map((c) => {
            const active = (color ?? "").toLowerCase() === c.value;
            return (
              <button
                key={c.value}
                type="button"
                title={c.label}
                aria-label={c.label}
                onClick={() => { onChange(c.value); setOpen(false); }}
                className="w-6 h-6 rounded-full border border-[var(--stroke-2)] flex items-center justify-center"
                style={{ background: c.value }}
              >
                {active && <Check className="w-3 h-3 text-white drop-shadow" />}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => { onChange(null); setOpen(false); }}
          className="mt-3 w-full text-xs text-[var(--fg-3)] hover:text-[var(--fg-1)] underline-offset-2 hover:underline text-left"
        >
          Limpar cor
        </button>
      </PopoverContent>
    </Popover>
  );
}

interface ManagedListProps<T extends Item> {
  title: string;
  helperText: string;
  items: T[] | undefined;
  isLoading: boolean;
  onCreate: (name: string) => Promise<void>;
  onRename: (item: T, name: string) => Promise<void>;
  onArchiveToggle: (item: T) => Promise<void>;
  onDelete: (item: T) => Promise<void>;
  onColorChange: (item: T, color: string | null) => Promise<void>;
  onReorder: (orderedIds: string[]) => Promise<void>;
  isCreating: boolean;
  isRenaming: boolean;
  newPlaceholder: string;
  emptyText: string;
}

function ManagedList<T extends Item>({
  title, helperText, items, isLoading,
  onCreate, onRename, onArchiveToggle, onDelete, onColorChange, onReorder,
  isCreating, isRenaming, newPlaceholder, emptyText,
}: ManagedListProps<T>) {
  // Local copy lets us reorder optimistically while the mutation flies.
  const [localOrder, setLocalOrder] = useState<T[] | null>(null);
  useEffect(() => { setLocalOrder(null); }, [items]);
  const display = localOrder ?? items ?? [];

  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<T | null>(null);
  const [editName, setEditName] = useState("");

  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDragId(id);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
  };
  const handleDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (overId !== id) setOverId(id);
  };
  const handleDragEnd = () => { setDragId(null); setOverId(null); };
  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    const sourceId = dragId ?? e.dataTransfer.getData("text/plain");
    setDragId(null); setOverId(null);
    if (!sourceId || sourceId === targetId) return;
    const arr = [...display];
    const from = arr.findIndex((x) => x.id === sourceId);
    const to = arr.findIndex((x) => x.id === targetId);
    if (from < 0 || to < 0) return;
    const [moved] = arr.splice(from, 1);
    arr.splice(to, 0, moved);
    setLocalOrder(arr);
    void onReorder(arr.map((x) => x.id));
  };

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)]">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)] flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base tracking-tight">{title}</CardTitle>
          <p className="text-xs text-[var(--fg-3)] mt-1">{helperText}</p>
        </div>
        <Button
          size="sm"
          onClick={() => setAdding(true)}
          className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white"
        >
          <Plus className="w-4 h-4 mr-1.5" />Novo
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="p-6 flex items-center justify-center text-[var(--fg-3)]"><Loader2 className="w-4 h-4 animate-spin" /></div>
        ) : display.length === 0 ? (
          <div className="p-6 text-center text-sm text-[var(--fg-3)]">{emptyText}</div>
        ) : (
          <ul className="divide-y divide-[var(--stroke-1)]">
            {display.map((it) => {
              const isDragging = dragId === it.id;
              const isTarget = overId === it.id && dragId !== null && dragId !== it.id;
              return (
                <li
                  key={it.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, it.id)}
                  onDragOver={(e) => handleDragOver(e, it.id)}
                  onDrop={(e) => handleDrop(e, it.id)}
                  onDragEnd={handleDragEnd}
                  className={`flex items-center gap-3 px-3 py-2.5 transition-colors ${isDragging ? "opacity-40" : ""} ${isTarget ? "bg-[var(--tg-red-wash)]" : ""}`}
                >
                  <span
                    aria-label="Arrastar para reordenar"
                    className="text-[var(--fg-4)] hover:text-[var(--fg-2)] cursor-grab active:cursor-grabbing select-none"
                  >
                    <GripVertical className="w-4 h-4" />
                  </span>
                  <ColorSwatch
                    color={it.color}
                    label={it.name}
                    onChange={(next) => { void onColorChange(it, next); }}
                  />
                  <span className={`flex-1 text-sm ${it.isArchived ? "text-[var(--fg-4)] line-through" : "text-[var(--fg-1)]"}`}>{it.name}</span>
                  <Badge variant="outline" className="text-[10px] tabular-nums" aria-label={`${it.usageCount} campanhas`}>
                    {it.usageCount} {it.usageCount === 1 ? "campanha" : "campanhas"}
                  </Badge>
                  {it.isArchived && <Badge variant="outline" className="text-[10px]">Arquivado</Badge>}
                  <Button variant="ghost" size="icon" onClick={() => { setEditing(it); setEditName(it.name); }} aria-label="Editar"><Pencil className="w-4 h-4" /></Button>
                  <Button variant="ghost" size="icon" onClick={() => { void onArchiveToggle(it); }} aria-label={it.isArchived ? "Reativar" : "Arquivar"}>
                    {it.isArchived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => { void onDelete(it); }} aria-label="Excluir">
                    <Trash2 className="w-4 h-4 text-[var(--tg-red)]" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      <Dialog open={adding} onOpenChange={(v) => { setAdding(v); if (!v) setNewName(""); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{title.slice(0, -1)} novo</DialogTitle></DialogHeader>
          <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={newPlaceholder} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAdding(false)}>Cancelar</Button>
            <Button
              onClick={async () => {
                const trimmed = newName.trim();
                if (!trimmed) return;
                await onCreate(trimmed);
                setNewName("");
                setAdding(false);
              }}
              disabled={isCreating}
              className="bg-[var(--tg-red)] text-white"
            >
              {isCreating && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Criar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Editar</DialogTitle></DialogHeader>
          <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button
              onClick={async () => {
                if (!editing) return;
                await onRename(editing, editName.trim());
                setEditing(null);
              }}
              disabled={isRenaming}
              className="bg-[var(--tg-red)] text-white"
            >
              {isRenaming && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function useToastWithFallback() {
  const { toast } = useToast();
  return toast;
}

function ObjectivesCard() {
  const { data: objectives, isLoading } = useListObjectives();
  const queryClient = useQueryClient();
  const toast = useToastWithFallback();
  const create = useCreateObjective();
  const update = useUpdateObjective();
  const remove = useDeleteObjective();
  const reorder = useReorderObjectives();
  const queryKey = useMemo(() => getListObjectivesQueryKey(), []);
  const invalidate = () => queryClient.invalidateQueries({ queryKey });

  const list: Objective[] | undefined = objectives;

  return (
    <ManagedList
      title="Objetivos"
      helperText="Listas globais da conta. Ex: Geração de leads, Awareness, Vendas. Arraste pelo punho à esquerda para reordenar."
      items={list}
      isLoading={isLoading}
      isCreating={create.isPending}
      isRenaming={update.isPending}
      newPlaceholder="Ex: Vendas online"
      emptyText="Nenhum objetivo cadastrado."
      onCreate={async (name) => {
        try {
          await create.mutateAsync({ data: { name } });
          toast({ title: "Objetivo criado" });
          invalidate();
        } catch {
          toast({ title: "Falha ao criar objetivo", variant: "destructive" });
        }
      }}
      onRename={async (item, name) => {
        if (!name) return;
        try {
          await update.mutateAsync({ id: item.id, data: { name } });
          toast({ title: "Atualizado" });
          invalidate();
        } catch {
          toast({ title: "Falha ao atualizar", variant: "destructive" });
        }
      }}
      onArchiveToggle={async (item) => {
        try {
          await update.mutateAsync({ id: item.id, data: { isArchived: !item.isArchived } });
          toast({ title: item.isArchived ? "Reativado" : "Arquivado" });
          invalidate();
        } catch {
          toast({ title: "Falha", variant: "destructive" });
        }
      }}
      onDelete={async (item) => {
        try {
          await remove.mutateAsync({ id: item.id });
          toast({ title: "Excluído" });
          invalidate();
        } catch (err) {
          const msg = err instanceof ApiError && err.status === 409
            ? "Em uso por campanhas — arquive em vez de excluir."
            : "Falha ao excluir";
          toast({ title: msg, variant: "destructive" });
        }
      }}
      onColorChange={async (item, color) => {
        try {
          await update.mutateAsync({ id: item.id, data: { color } });
          invalidate();
        } catch {
          toast({ title: "Falha ao atualizar a cor", variant: "destructive" });
        }
      }}
      onReorder={async (orderedIds) => {
        try {
          await reorder.mutateAsync({ data: { ids: orderedIds } });
          invalidate();
        } catch {
          toast({ title: "Falha ao reordenar", variant: "destructive" });
          invalidate();
        }
      }}
    />
  );
}

function VehiclesCard() {
  const { data: vehicles, isLoading } = useListVehicles();
  const queryClient = useQueryClient();
  const toast = useToastWithFallback();
  const create = useCreateVehicle();
  const update = useUpdateVehicle();
  const remove = useDeleteVehicle();
  const reorder = useReorderVehicles();
  const queryKey = useMemo(() => getListVehiclesQueryKey(), []);
  const invalidate = () => queryClient.invalidateQueries({ queryKey });

  return (
    <ManagedList
      title="Veículos"
      helperText="Listas globais da conta. Ex: Google Search, Meta, YouTube. Arraste pelo punho à esquerda para reordenar."
      items={vehicles}
      isLoading={isLoading}
      isCreating={create.isPending}
      isRenaming={update.isPending}
      newPlaceholder="Ex: TikTok"
      emptyText="Nenhum veículo cadastrado."
      onCreate={async (name) => {
        try {
          await create.mutateAsync({ data: { name } });
          toast({ title: "Veículo criado" });
          invalidate();
        } catch {
          toast({ title: "Falha ao criar veículo", variant: "destructive" });
        }
      }}
      onRename={async (item, name) => {
        if (!name) return;
        try {
          await update.mutateAsync({ id: item.id, data: { name } });
          toast({ title: "Atualizado" });
          invalidate();
        } catch {
          toast({ title: "Falha ao atualizar", variant: "destructive" });
        }
      }}
      onArchiveToggle={async (item) => {
        try {
          await update.mutateAsync({ id: item.id, data: { isArchived: !item.isArchived } });
          toast({ title: item.isArchived ? "Reativado" : "Arquivado" });
          invalidate();
        } catch {
          toast({ title: "Falha", variant: "destructive" });
        }
      }}
      onDelete={async (item) => {
        try {
          await remove.mutateAsync({ id: item.id });
          toast({ title: "Excluído" });
          invalidate();
        } catch (err) {
          const msg = err instanceof ApiError && err.status === 409
            ? "Em uso por campanhas — arquive em vez de excluir."
            : "Falha ao excluir";
          toast({ title: msg, variant: "destructive" });
        }
      }}
      onColorChange={async (item, color) => {
        try {
          await update.mutateAsync({ id: item.id, data: { color } });
          invalidate();
        } catch {
          toast({ title: "Falha ao atualizar a cor", variant: "destructive" });
        }
      }}
      onReorder={async (orderedIds) => {
        try {
          await reorder.mutateAsync({ data: { ids: orderedIds } });
          invalidate();
        } catch {
          toast({ title: "Falha ao reordenar", variant: "destructive" });
          invalidate();
        }
      }}
    />
  );
}
