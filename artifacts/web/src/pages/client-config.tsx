import { useState } from "react";
import { useRoute, Link } from "wouter";
import {
  useListClients,
  useListObjectives,
  useListVehicles,
  useCreateObjective,
  useUpdateObjective,
  useDeleteObjective,
  useCreateVehicle,
  useUpdateVehicle,
  useDeleteVehicle,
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
import { Loader2, Plus, Pencil, Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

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
        <p className="text-sm text-[var(--fg-3)] mt-1">Gerencie objetivos e veículos disponíveis para as campanhas de {client.name}.</p>
      </div>

      <ObjectivesCard clientId={clientId} />
      <VehiclesCard clientId={clientId} />
    </div>
  );
}

function ObjectivesCard({ clientId }: { clientId: string }) {
  const { data: objectives, isLoading } = useListObjectives({ clientId });
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const create = useCreateObjective();
  const update = useUpdateObjective();
  const remove = useDeleteObjective();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: getListObjectivesQueryKey({ clientId }) });

  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<Objective | null>(null);
  const [editName, setEditName] = useState("");

  const handleCreate = () => {
    const name = newName.trim();
    if (!name) return;
    create.mutate({ data: { clientId, name } }, {
      onSuccess: () => { toast({ title: "Objetivo criado" }); setNewName(""); setAdding(false); invalidate(); },
      onError: () => toast({ title: "Falha ao criar objetivo", variant: "destructive" }),
    });
  };
  const handleEdit = () => {
    if (!editing) return;
    update.mutate({ id: editing.id, data: { name: editName.trim() } }, {
      onSuccess: () => { toast({ title: "Atualizado" }); setEditing(null); invalidate(); },
      onError: () => toast({ title: "Falha ao atualizar", variant: "destructive" }),
    });
  };
  const handleArchiveToggle = (o: Objective) => {
    update.mutate({ id: o.id, data: { isArchived: !o.isArchived } }, {
      onSuccess: () => { toast({ title: o.isArchived ? "Reativado" : "Arquivado" }); invalidate(); },
      onError: () => toast({ title: "Falha", variant: "destructive" }),
    });
  };
  const handleDelete = (o: Objective) => {
    remove.mutate({ id: o.id }, {
      onSuccess: () => { toast({ title: "Excluído" }); invalidate(); },
      onError: (err) => {
        const msg = err instanceof ApiError && err.status === 409
          ? "Em uso por campanhas — arquive em vez de excluir."
          : "Falha ao excluir";
        toast({ title: msg, variant: "destructive" });
      },
    });
  };

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)] flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base font-serif tracking-tight">Objetivos</CardTitle>
          <p className="text-xs text-[var(--fg-3)] mt-1">Ex: Geração de leads, Awareness, Vendas.</p>
        </div>
        <Button size="sm" onClick={() => setAdding(true)} className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white">
          <Plus className="w-4 h-4 mr-1.5" />Novo
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="p-6 flex items-center justify-center text-[var(--fg-3)]"><Loader2 className="w-4 h-4 animate-spin" /></div>
        ) : !objectives || objectives.length === 0 ? (
          <div className="p-6 text-center text-sm text-[var(--fg-3)]">Nenhum objetivo cadastrado.</div>
        ) : (
          <ul className="divide-y divide-[var(--stroke-1)]">
            {objectives.map((o) => (
              <li key={o.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className={`flex-1 text-sm ${o.isArchived ? "text-[var(--fg-4)] line-through" : "text-[var(--fg-1)]"}`}>{o.name}</span>
                <Badge variant="outline" className="text-[10px] tabular-nums" aria-label={`${o.usageCount} campanhas`}>
                  {o.usageCount} {o.usageCount === 1 ? "campanha" : "campanhas"}
                </Badge>
                {o.isArchived && <Badge variant="outline" className="text-[10px]">Arquivado</Badge>}
                <Button variant="ghost" size="icon" onClick={() => { setEditing(o); setEditName(o.name); }} aria-label="Editar"><Pencil className="w-4 h-4" /></Button>
                <Button variant="ghost" size="icon" onClick={() => handleArchiveToggle(o)} aria-label={o.isArchived ? "Reativar" : "Arquivar"}>
                  {o.isArchived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                </Button>
                <Button variant="ghost" size="icon" onClick={() => handleDelete(o)} aria-label="Excluir"><Trash2 className="w-4 h-4 text-[var(--tg-red)]" /></Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader><DialogTitle>Novo objetivo</DialogTitle></DialogHeader>
          <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ex: Vendas online" />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAdding(false)}>Cancelar</Button>
            <Button onClick={handleCreate} disabled={create.isPending} className="bg-[var(--tg-red)] text-white">
              {create.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Criar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Editar objetivo</DialogTitle></DialogHeader>
          <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button onClick={handleEdit} disabled={update.isPending} className="bg-[var(--tg-red)] text-white">
              {update.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function VehiclesCard({ clientId }: { clientId: string }) {
  const { data: vehicles, isLoading } = useListVehicles({ clientId });
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const create = useCreateVehicle();
  const update = useUpdateVehicle();
  const remove = useDeleteVehicle();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: getListVehiclesQueryKey({ clientId }) });

  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [editName, setEditName] = useState("");

  const handleCreate = () => {
    const name = newName.trim();
    if (!name) return;
    create.mutate({ data: { clientId, name } }, {
      onSuccess: () => { toast({ title: "Veículo criado" }); setNewName(""); setAdding(false); invalidate(); },
      onError: () => toast({ title: "Falha ao criar veículo", variant: "destructive" }),
    });
  };
  const handleEdit = () => {
    if (!editing) return;
    update.mutate({ id: editing.id, data: { name: editName.trim() } }, {
      onSuccess: () => { toast({ title: "Atualizado" }); setEditing(null); invalidate(); },
      onError: () => toast({ title: "Falha ao atualizar", variant: "destructive" }),
    });
  };
  const handleArchiveToggle = (v: Vehicle) => {
    update.mutate({ id: v.id, data: { isArchived: !v.isArchived } }, {
      onSuccess: () => { toast({ title: v.isArchived ? "Reativado" : "Arquivado" }); invalidate(); },
      onError: () => toast({ title: "Falha", variant: "destructive" }),
    });
  };
  const handleDelete = (v: Vehicle) => {
    remove.mutate({ id: v.id }, {
      onSuccess: () => { toast({ title: "Excluído" }); invalidate(); },
      onError: (err) => {
        const msg = err instanceof ApiError && err.status === 409
          ? "Em uso por campanhas — arquive em vez de excluir."
          : "Falha ao excluir";
        toast({ title: msg, variant: "destructive" });
      },
    });
  };

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
      <CardHeader className="pb-2 border-b border-[var(--stroke-1)] flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base font-serif tracking-tight">Veículos</CardTitle>
          <p className="text-xs text-[var(--fg-3)] mt-1">Ex: Google Search, Meta, YouTube.</p>
        </div>
        <Button size="sm" onClick={() => setAdding(true)} className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white">
          <Plus className="w-4 h-4 mr-1.5" />Novo
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="p-6 flex items-center justify-center text-[var(--fg-3)]"><Loader2 className="w-4 h-4 animate-spin" /></div>
        ) : !vehicles || vehicles.length === 0 ? (
          <div className="p-6 text-center text-sm text-[var(--fg-3)]">Nenhum veículo cadastrado.</div>
        ) : (
          <ul className="divide-y divide-[var(--stroke-1)]">
            {vehicles.map((v) => (
              <li key={v.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className={`flex-1 text-sm ${v.isArchived ? "text-[var(--fg-4)] line-through" : "text-[var(--fg-1)]"}`}>{v.name}</span>
                <Badge variant="outline" className="text-[10px] tabular-nums" aria-label={`${v.usageCount} campanhas`}>
                  {v.usageCount} {v.usageCount === 1 ? "campanha" : "campanhas"}
                </Badge>
                {v.isArchived && <Badge variant="outline" className="text-[10px]">Arquivado</Badge>}
                <Button variant="ghost" size="icon" onClick={() => { setEditing(v); setEditName(v.name); }} aria-label="Editar"><Pencil className="w-4 h-4" /></Button>
                <Button variant="ghost" size="icon" onClick={() => handleArchiveToggle(v)} aria-label={v.isArchived ? "Reativar" : "Arquivar"}>
                  {v.isArchived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                </Button>
                <Button variant="ghost" size="icon" onClick={() => handleDelete(v)} aria-label="Excluir"><Trash2 className="w-4 h-4 text-[var(--tg-red)]" /></Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader><DialogTitle>Novo veículo</DialogTitle></DialogHeader>
          <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ex: TikTok" />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAdding(false)}>Cancelar</Button>
            <Button onClick={handleCreate} disabled={create.isPending} className="bg-[var(--tg-red)] text-white">
              {create.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Criar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Editar veículo</DialogTitle></DialogHeader>
          <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button onClick={handleEdit} disabled={update.isPending} className="bg-[var(--tg-red)] text-white">
              {update.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
