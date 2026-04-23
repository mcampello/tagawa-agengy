import { useAuth } from "@workspace/replit-auth-web";
import { Link, useLocation, useRoute } from "wouter";
import {
  BarChart3, Users, LogOut, Upload, CalendarDays,
  ChevronRight, ChevronDown, Folder, FolderOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  useListClients, useListProducts, useListWeeks,
  getListClientsQueryKey, getListProductsQueryKey, getListWeeksQueryKey,
} from "@workspace/api-client-react";
import type { Client, Product, Week } from "@workspace/api-client-react";
import { useMemo, useState } from "react";

type WeekStatus = "publicada" | "pendente" | "atrasada" | string;

const STATUS_COLOR: Record<string, string> = {
  publicada: "var(--tg-accent-green, #2F7D5B)",
  pendente: "var(--tg-accent-gold, #C58E2A)",
  atrasada: "var(--tg-red, #B4161B)",
};
const STATUS_PRIORITY: Record<string, number> = {
  atrasada: 0,
  pendente: 1,
  publicada: 2,
};

function statusLabel(s: WeekStatus): string {
  if (s === "publicada") return "Publicada";
  if (s === "pendente") return "Pendente";
  if (s === "atrasada") return "Atrasada";
  return s;
}

function ClientNode({ client, products, activeProductId }: { client: Client; products: Product[]; activeProductId: string | null }) {
  const childProducts = products.filter((p) => p.clientId === client.id);
  const containsActive = childProducts.some((p) => p.id === activeProductId);
  const [open, setOpen] = useState<boolean>(containsActive);
  const Icon = open ? FolderOpen : Folder;

  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm hover:bg-[var(--elevate-1)] text-[var(--fg-2)]"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5 text-[var(--fg-4)]" /> : <ChevronRight className="w-3.5 h-3.5 text-[var(--fg-4)]" />}
        <Icon className="w-3.5 h-3.5 text-[var(--fg-3)]" />
        <span className="truncate flex-1 text-left">{client.name}</span>
        <span className="text-[10px] text-[var(--fg-4)] tabular-nums">{childProducts.length}</span>
      </button>
      {open && childProducts.length > 0 && (
        <ul className="ml-4 mt-1 space-y-0.5 border-l border-[var(--stroke-1)] pl-2">
          {childProducts.map((p) => (
            <ProductNode key={p.id} product={p} active={p.id === activeProductId} />
          ))}
        </ul>
      )}
    </li>
  );
}

function ProductNode({ product, active }: { product: Product; active: boolean }) {
  const { data: weeks } = useListWeeks(
    { productId: product.id },
    { query: { enabled: active, queryKey: getListWeeksQueryKey({ productId: product.id }) } },
  );

  const sortedWeeks = useMemo(() => {
    if (!weeks) return [] as Week[];
    return [...weeks].sort((a, b) => {
      const pa = STATUS_PRIORITY[a.status] ?? 9;
      const pb = STATUS_PRIORITY[b.status] ?? 9;
      if (pa !== pb) return pa - pb;
      if (a.year !== b.year) return b.year - a.year;
      return b.isoWeek - a.isoWeek;
    });
  }, [weeks]);

  return (
    <li>
      <Link
        href={`/produtos/${product.id}`}
        className={`flex items-center gap-2 px-2 py-1 rounded-md text-sm transition-colors ${active ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)] font-medium" : "hover:bg-[var(--elevate-1)] text-[var(--fg-2)]"}`}
      >
        <span className="truncate flex-1">{product.name}</span>
      </Link>
      {active && sortedWeeks.length > 0 && (
        <ul className="ml-3 mt-1 space-y-0.5">
          {sortedWeeks.slice(0, 6).map((w) => (
            <li key={w.id} className="flex items-center gap-2 px-2 py-0.5 text-xs text-[var(--fg-3)]">
              <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0" style={{ background: STATUS_COLOR[w.status] ?? "var(--fg-4)" }} title={statusLabel(w.status)} />
              <span className="tabular-nums">S{w.isoWeek}/{String(w.year).slice(-2)}</span>
              <span className="text-[var(--fg-4)] truncate">{statusLabel(w.status)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const { logout, user } = useAuth();
  const [location] = useLocation();
  const [matchProduct, productParams] = useRoute("/produtos/:productId/*?");
  const productId = matchProduct && productParams ? productParams.productId : null;

  const { data: clients } = useListClients({ query: { queryKey: getListClientsQueryKey() } });
  const { data: products } = useListProducts(undefined, { query: { queryKey: getListProductsQueryKey() } });

  const sortedClients = useMemo(() => {
    if (!clients) return [] as Client[];
    return [...clients].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [clients]);

  return (
    <div className="min-h-[100dvh] flex w-full bg-[var(--bg-1)] text-[var(--fg-1)]">
      <aside className="w-72 border-r border-[var(--stroke-1)] flex flex-col bg-[var(--bg-2)] shrink-0">
        <div className="p-6">
          <Link href="/">
            <img src="/src/assets/brand/logo-tagawa-red.svg" alt="Tagawa" className="h-8" />
          </Link>
        </div>

        <nav className="flex-1 px-4 space-y-6 overflow-y-auto">
          <div className="space-y-1">
            <div className="eyebrow px-2 mb-2 text-[var(--fg-4)]">Navegação</div>
            <Link
              href="/"
              className={`flex items-center gap-3 px-2 py-2 rounded-md transition-colors ${location === "/" ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)]" : "hover:bg-[var(--elevate-1)]"}`}
            >
              <BarChart3 className="w-4 h-4" />
              <span className="font-medium">Visão Geral</span>
            </Link>
            <Link
              href="/clientes"
              className={`flex items-center gap-3 px-2 py-2 rounded-md transition-colors ${location.startsWith("/clientes") ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)]" : "hover:bg-[var(--elevate-1)]"}`}
            >
              <Users className="w-4 h-4" />
              <span className="font-medium">Clientes</span>
            </Link>
          </div>

          <div className="space-y-1">
            <div className="eyebrow px-2 mb-2 text-[var(--fg-4)]">Clientes & Produtos</div>
            {(!clients || !products) ? (
              <div className="text-xs text-[var(--fg-4)] px-2 py-1">Carregando…</div>
            ) : sortedClients.length === 0 ? (
              <div className="text-xs text-[var(--fg-4)] px-2 py-1">Nenhum cliente cadastrado.</div>
            ) : (
              <ul className="space-y-0.5">
                {sortedClients.map((c) => (
                  <ClientNode key={c.id} client={c} products={products} activeProductId={productId} />
                ))}
              </ul>
            )}
            <div className="px-2 pt-2 flex items-center gap-3 text-[10px] text-[var(--fg-4)]">
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full" style={{ background: STATUS_COLOR.atrasada }} /> Atrasada</span>
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full" style={{ background: STATUS_COLOR.pendente }} /> Pendente</span>
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full" style={{ background: STATUS_COLOR.publicada }} /> Publicada</span>
            </div>
          </div>

          {productId && (
            <div className="space-y-1">
              <div className="eyebrow px-2 mb-2 text-[var(--fg-4)]">Produto Atual</div>
              <Link
                href={`/produtos/${productId}/importar`}
                className={`flex items-center gap-3 px-2 py-2 rounded-md transition-colors ${location === `/produtos/${productId}/importar` ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)]" : "hover:bg-[var(--elevate-1)]"}`}
              >
                <Upload className="w-4 h-4" />
                <span className="font-medium">Importar</span>
              </Link>
              <Link
                href={`/produtos/${productId}/semanas`}
                className={`flex items-center gap-3 px-2 py-2 rounded-md transition-colors ${location === `/produtos/${productId}/semanas` ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)]" : "hover:bg-[var(--elevate-1)]"}`}
              >
                <CalendarDays className="w-4 h-4" />
                <span className="font-medium">Semanas</span>
              </Link>
            </div>
          )}
        </nav>

        <div className="p-4 border-t border-[var(--stroke-1)]">
          <div className="flex items-center justify-between px-2">
            <div className="flex flex-col overflow-hidden">
              <span className="text-sm font-medium truncate">{user?.firstName} {user?.lastName}</span>
              <span className="text-xs text-[var(--fg-3)] truncate">{user?.email}</span>
            </div>
            <Button variant="ghost" size="icon" onClick={logout} className="shrink-0 text-[var(--fg-3)] hover:text-[var(--tg-red)]">
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        <div className="flex-1 p-8 md:p-12 overflow-y-auto">
          <div className="max-w-[1280px] mx-auto">{children}</div>
        </div>
      </main>
    </div>
  );
}
