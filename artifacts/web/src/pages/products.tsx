import { useState } from "react";
import { useListProducts, useCreateProduct, useUpdateProduct, useDeleteProduct, getListProductsQueryKey, useListClients } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Loader2, Plus, Pencil, Trash2, LayoutDashboard } from "lucide-react";
import { formatDate } from "@/lib/format";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbSeparator, BreadcrumbPage } from "@/components/ui/breadcrumb";

export default function Products() {
  const [, params] = useRoute("/clientes/:clientId/produtos");
  const clientId = params?.clientId || "";
  
  const queryClient = useQueryClient();
  const { data: products, isLoading } = useListProducts({ clientId });
  const { data: clients } = useListClients();
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct();
  const deleteProduct = useDeleteProduct();

  const client = clients?.find(c => c.id === clientId);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");

  const handleCreate = async () => {
    if (!name.trim()) return;
    await createProduct.mutateAsync({ data: { clientId, name } });
    queryClient.invalidateQueries({ queryKey: getListProductsQueryKey({ clientId }) });
    setIsCreateOpen(false);
    setName("");
  };

  const handleEdit = async () => {
    if (!name.trim() || !editingId) return;
    await updateProduct.mutateAsync({ id: editingId, data: { clientId, name } });
    queryClient.invalidateQueries({ queryKey: getListProductsQueryKey({ clientId }) });
    setIsEditOpen(false);
    setEditingId(null);
    setName("");
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Tem certeza que deseja excluir este produto?")) return;
    await deleteProduct.mutateAsync({ id });
    queryClient.invalidateQueries({ queryKey: getListProductsQueryKey({ clientId }) });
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
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild><Link href="/clientes">Clientes</Link></BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="font-serif" />
          <BreadcrumbItem>
            <BreadcrumbPage>{client?.name || 'Carregando...'}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <header className="flex justify-between items-end">
        <div>
          <h1 className="h1">Produtos</h1>
          <p className="lead mt-2">Produtos do cliente {client?.name}.</p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)} className="gap-2">
          <Plus className="w-4 h-4" /> Novo Produto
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
            {products?.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={3} className="text-center py-8 text-[var(--fg-3)]">Nenhum produto cadastrado.</TableCell>
              </TableRow>
            ) : (
              products?.map((product) => (
                <TableRow key={product.id} className="border-[var(--stroke-1)] hover:bg-[var(--elevate-1)]">
                  <TableCell className="font-medium">{product.name}</TableCell>
                  <TableCell className="tabular-nums text-[var(--fg-3)]">{formatDate(product.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="icon" asChild className="text-[var(--fg-3)] hover:text-[var(--tg-ink)]">
                        <Link href={`/produtos/${product.id}`} title="Dashboard">
                          <LayoutDashboard className="w-4 h-4" />
                        </Link>
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => openEdit(product.id, product.name)} className="text-[var(--fg-3)] hover:text-[var(--tg-ink)]">
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => handleDelete(product.id)} className="text-[var(--fg-3)] hover:text-[var(--tg-red)]">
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
            <DialogTitle className="font-serif text-xl">Novo Produto</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Input 
              value={name} 
              onChange={(e) => setName(e.target.value)} 
              placeholder="Nome do produto" 
              className="bg-[var(--bg-1)] border-[var(--stroke-1)] focus-visible:ring-[var(--tg-red)]"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsCreateOpen(false)}>Cancelar</Button>
            <Button onClick={handleCreate} disabled={!name.trim() || createProduct.isPending}>
              {createProduct.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Criar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="bg-[var(--bg-3)] border-[var(--stroke-1)] sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">Editar Produto</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Input 
              value={name} 
              onChange={(e) => setName(e.target.value)} 
              placeholder="Nome do produto" 
              className="bg-[var(--bg-1)] border-[var(--stroke-1)] focus-visible:ring-[var(--tg-red)]"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditOpen(false)}>Cancelar</Button>
            <Button onClick={handleEdit} disabled={!name.trim() || updateProduct.isPending}>
              {updateProduct.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
