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
        <h1 className="font-serif text-3xl tracking-tight text-[var(--tg-ink)]">Configurações</h1>
        <p className="text-sm text-[var(--fg-3)] mt-1">
          Gerencie objetivos e veículos de {client.name}. Arraste para reordenar e clique no ponto colorido para definir uma cor — usados nas badges das campanhas e na árvore lateral.
        </p>
      </div>

      <ObjectivesCard clientId={clientId} />
      <VehiclesCard clientId={clientId} />
    </div>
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
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)] flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base font-serif tracking-tight">{title}</CardTitle>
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

function ObjectivesCard({ clientId }: { clientId: string }) {
  const { data: objectives, isLoading } = useListObjectives({ clientId });
  const queryClient = useQueryClient();
  const toast = useToastWithFallback();
  const create = useCreateObjective();
  const update = useUpdateObjective();
  const remove = useDeleteObjective();
  const reorder = useReorderObjectives();
  const queryKey = useMemo(() => getListObjectivesQueryKey({ clientId }), [clientId]);
  const invalidate = () => queryClient.invalidateQueries({ queryKey });

  const list: Objective[] | undefined = objectives;

  return (
    <ManagedList
      title="Objetivos"
      helperText="Ex: Geração de leads, Awareness, Vendas. Arraste pelo punho à esquerda para reordenar."
      items={list}
      isLoading={isLoading}
      isCreating={create.isPending}
      isRenaming={update.isPending}
      newPlaceholder="Ex: Vendas online"
      emptyText="Nenhum objetivo cadastrado."
      onCreate={async (name) => {
        try {
          await create.mutateAsync({ data: { clientId, name } });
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
          await reorder.mutateAsync({ data: { clientId, ids: orderedIds } });
          invalidate();
        } catch {
          toast({ title: "Falha ao reordenar", variant: "destructive" });
          invalidate();
        }
      }}
    />
  );
}

function VehiclesCard({ clientId }: { clientId: string }) {
  const { data: vehicles, isLoading } = useListVehicles({ clientId });
  const queryClient = useQueryClient();
  const toast = useToastWithFallback();
  const create = useCreateVehicle();
  const update = useUpdateVehicle();
  const remove = useDeleteVehicle();
  const reorder = useReorderVehicles();
  const queryKey = useMemo(() => getListVehiclesQueryKey({ clientId }), [clientId]);
  const invalidate = () => queryClient.invalidateQueries({ queryKey });

  return (
    <ManagedList
      title="Veículos"
      helperText="Ex: Google Search, Meta, YouTube. Arraste pelo punho à esquerda para reordenar."
      items={vehicles}
      isLoading={isLoading}
      isCreating={create.isPending}
      isRenaming={update.isPending}
      newPlaceholder="Ex: TikTok"
      emptyText="Nenhum veículo cadastrado."
      onCreate={async (name) => {
        try {
          await create.mutateAsync({ data: { clientId, name } });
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
          await reorder.mutateAsync({ data: { clientId, ids: orderedIds } });
          invalidate();
        } catch {
          toast({ title: "Falha ao reordenar", variant: "destructive" });
          invalidate();
        }
      }}
    />
  );
}
