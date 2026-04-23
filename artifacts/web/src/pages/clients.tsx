import { useState } from "react";
import { useListClients, useCreateClient, useUpdateClient, useDeleteClient, getListClientsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Loader2, Plus, Pencil, Trash2, FolderTree, Upload } from "lucide-react";
import { formatDate } from "@/lib/format";

export default function Clients() {
  const queryClient = useQueryClient();
  const { data: clients, isLoading } = useListClients();
  const createClient = useCreateClient();
  const updateClient = useUpdateClient();
  const deleteClient = useDeleteClient();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");

  const handleCreate = async () => {
    if (!name.trim()) return;
    await createClient.mutateAsync({ data: { name } });
    queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
    setIsCreateOpen(false);
    setName("");
  };

  const handleEdit = async () => {
    if (!name.trim() || !editingId) return;
    await updateClient.mutateAsync({ id: editingId, data: { name } });
    queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
    setIsEditOpen(false);
    setEditingId(null);
    setName("");
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Tem certeza que deseja excluir este cliente?")) return;
    await deleteClient.mutateAsync({ id });
    queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
  };

  const openEdit = (id: string, currentName: string) => {
    setEditingId(id);
    setName(currentName);
    setIsEditOpen(true);
  };

  if (isLoading) {
    return <div className="flex py-12 justify-center"><Loader2 className="w-6 h-6 animate-spin text-[var(--tg-red)]" /></div>;
  }

  return (
    <div className="space-y-8">
      <header className="flex justify-between items-end">
        <div>
          <h1 className="h1">Clientes</h1>
          <p className="lead mt-2">Gerencie os clientes da agência.</p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)} className="gap-2">
          <Plus className="w-4 h-4" /> Novo Cliente
        </Button>
      </header>

      <div className="border border-[var(--stroke-1)] rounded-md bg-[var(--bg-2)] overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-[var(--stroke-1)] hover:bg-transparent">
              <TableHead className="font-serif font-medium text-[var(--fg-3)]">Nome</TableHead>
              <TableHead className="font-serif font-medium text-[var(--fg-3)]">Criado em</TableHead>
              <TableHead className="text-right font-serif font-medium text-[var(--fg-3)]">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {clients?.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={3} className="text-center py-8 text-[var(--fg-3)]">Nenhum cliente cadastrado.</TableCell>
              </TableRow>
            ) : (
              clients?.map((client) => (
                <TableRow key={client.id} className="border-[var(--stroke-1)] hover:bg-[var(--elevate-1)]">
                  <TableCell className="font-medium">{client.name}</TableCell>
                  <TableCell className="tabular-nums text-[var(--fg-3)]">{formatDate(client.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="icon" asChild className="text-[var(--fg-3)] hover:text-[var(--tg-ink)]">
                        <Link href={`/clientes/${client.id}/produtos`} title="Produtos">
                          <FolderTree className="w-4 h-4" />
                        </Link>
                      </Button>
                      <Button variant="ghost" size="icon" asChild className="text-[var(--fg-3)] hover:text-[var(--tg-ink)]">
                        <Link href={`/clientes/${client.id}/importar`} title="Importar relatório de mídia">
                          <Upload className="w-4 h-4" />
                        </Link>
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => openEdit(client.id, client.name)} className="text-[var(--fg-3)] hover:text-[var(--tg-ink)]">
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => handleDelete(client.id)} className="text-[var(--fg-3)] hover:text-[var(--tg-red)]">
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="bg-[var(--bg-3)] border-[var(--stroke-1)] sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">Novo Cliente</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Input 
              value={name} 
              onChange={(e) => setName(e.target.value)} 
              placeholder="Nome do cliente" 
              className="bg-[var(--bg-1)] border-[var(--stroke-1)] focus-visible:ring-[var(--tg-red)]"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsCreateOpen(false)}>Cancelar</Button>
            <Button onClick={handleCreate} disabled={!name.trim() || createClient.isPending}>
              {createClient.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Criar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="bg-[var(--bg-3)] border-[var(--stroke-1)] sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">Editar Cliente</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Input 
              value={name} 
              onChange={(e) => setName(e.target.value)} 
              placeholder="Nome do cliente" 
              className="bg-[var(--bg-1)] border-[var(--stroke-1)] focus-visible:ring-[var(--tg-red)]"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditOpen(false)}>Cancelar</Button>
            <Button onClick={handleEdit} disabled={!name.trim() || updateClient.isPending}>
              {updateClient.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
