import { useState } from "react";
import { useRoute, Link } from "wouter";
import {
  useGetProduct,
  useListCampaigns,
  useCreateCampaign,
  useUpdateCampaign,
  useDeleteCampaign,
  getListCampaignsQueryKey,
  type Campaign,
  type Platform,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList,
  BreadcrumbSeparator, BreadcrumbPage,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

const PLATFORMS: Platform[] = ["meta", "google", "tiktok"];

const PLATFORM_LABEL: Record<Platform, string> = {
  meta: "Meta",
  google: "Google",
  tiktok: "TikTok",
};

export default function ProductCampaigns() {
  const [, params] = useRoute("/produtos/:productId/campanhas");
  const productId = params?.productId ?? "";
  const { data: product } = useGetProduct(productId);
  const { data: campaigns, isLoading } = useListCampaigns({ productId });
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const create = useCreateCampaign();
  const update = useUpdateCampaign();
  const remove = useDeleteCampaign();

  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createPlatform, setCreatePlatform] = useState<Platform>("meta");

  const [editing, setEditing] = useState<Campaign | null>(null);
  const [editName, setEditName] = useState("");
  const [editPlatform, setEditPlatform] = useState<Platform>("meta");

  const [deleting, setDeleting] = useState<Campaign | null>(null);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: getListCampaignsQueryKey({ productId }) });

  const handleCreate = () => {
    const name = createName.trim();
    if (!name) {
      toast({ title: "Nome obrigatório", variant: "destructive" });
      return;
    }
    create.mutate(
      { data: { productId, name, platform: createPlatform } },
      {
        onSuccess: () => {
          toast({ title: "Campanha criada" });
          setCreateOpen(false);
          setCreateName("");
          setCreatePlatform("meta");
          invalidate();
        },
        onError: () => toast({ title: "Falha ao criar campanha", variant: "destructive" }),
      },
    );
  };

  const handleEditOpen = (c: Campaign) => {
    setEditing(c);
    setEditName(c.name);
    setEditPlatform(c.platform);
  };

  const handleEditSave = () => {
    if (!editing) return;
    const name = editName.trim();
    if (!name) {
      toast({ title: "Nome obrigatório", variant: "destructive" });
      return;
    }
    update.mutate(
      { id: editing.id, data: { name, platform: editPlatform } },
      {
        onSuccess: () => {
          toast({ title: "Campanha atualizada" });
          setEditing(null);
          invalidate();
        },
        onError: () => toast({ title: "Falha ao atualizar", variant: "destructive" }),
      },
    );
  };

  const handleDelete = () => {
    if (!deleting) return;
    remove.mutate(
      { id: deleting.id },
      {
        onSuccess: () => {
          toast({ title: "Campanha removida" });
          setDeleting(null);
          invalidate();
        },
        onError: () => toast({ title: "Falha ao remover", variant: "destructive" }),
      },
    );
  };

  return (
    <div className="space-y-6">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild><Link href="/">Visão Geral</Link></BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href={`/produtos/${productId}`}>{product?.name ?? "Produto"}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem><BreadcrumbPage>Campanhas</BreadcrumbPage></BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-serif text-3xl tracking-tight text-[var(--tg-ink)]">Campanhas</h1>
          <p className="text-sm text-[var(--fg-3)] mt-1">
            Cadastre, edite e remova campanhas deste produto.
          </p>
        </div>
        <Button
          onClick={() => setCreateOpen(true)}
          className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white"
        >
          <Plus className="w-4 h-4 mr-2" />
          Nova campanha
        </Button>
      </div>

      <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
        <CardHeader className="pb-2 border-b border-[var(--stroke-1)]">
          <CardTitle className="text-base font-serif tracking-tight">
            {campaigns ? `${campaigns.length} campanhas` : "Campanhas"}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 flex items-center justify-center text-[var(--fg-3)]">
              <Loader2 className="w-4 h-4 animate-spin mr-2" /> Carregando…
            </div>
          ) : !campaigns || campaigns.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--fg-3)]">
              Nenhuma campanha cadastrada.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Plataforma</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{PLATFORM_LABEL[c.platform]}</Badge>
                    </TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button variant="ghost" size="icon" onClick={() => handleEditOpen(c)} aria-label="Editar">
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => setDeleting(c)} aria-label="Remover">
                        <Trash2 className="w-4 h-4 text-[var(--tg-red)]" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Nova campanha</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Nome</label>
              <Input value={createName} onChange={(e) => setCreateName(e.target.value)} placeholder="Ex: [rede:meta][produto:foo] Campanha A" />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Plataforma</label>
              <Select value={createPlatform} onValueChange={(v) => setCreatePlatform(v as Platform)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PLATFORMS.map((p) => (
                    <SelectItem key={p} value={p}>{PLATFORM_LABEL[p]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button
              onClick={handleCreate}
              disabled={create.isPending}
              className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white"
            >
              {create.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Criar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Editar campanha</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Nome</label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Plataforma</label>
              <Select value={editPlatform} onValueChange={(v) => setEditPlatform(v as Platform)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PLATFORMS.map((p) => (
                    <SelectItem key={p} value={p}>{PLATFORM_LABEL[p]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button
              onClick={handleEditSave}
              disabled={update.isPending}
              className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white"
            >
              {update.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover campanha?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. O cadastro da campanha será removido, mas os registros históricos já importados permanecem armazenados (apenas desvinculados) e continuam aparecendo nos relatórios como campanhas órfãs.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={remove.isPending}
              className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white"
            >
              {remove.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
