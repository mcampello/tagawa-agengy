import { useAuth } from "@workspace/replit-auth-web";
import { useGetSyncSettings } from "@workspace/api-client-react";
import { AlertTriangle } from "lucide-react";
import { Link, useLocation, useRoute } from "wouter";
import {
  BarChart3, Users, LogOut, CalendarDays, Megaphone, Target, Settings,
  ChevronRight, ChevronDown, Folder, FolderOpen, PanelLeftClose, PanelLeftOpen, X, Home, RefreshCw,
} from "lucide-react";
import { RightPanelProvider, useRightPanel } from "./RightPanelContext";
import { Button } from "@/components/ui/button";
import {
  useListClients, useListProducts, listWeeks, listCampaigns,
  getListClientsQueryKey, getListProductsQueryKey, getListWeeksQueryKey, getListCampaignsQueryKey,
} from "@workspace/api-client-react";
import type { Client, Product, Week, Campaign } from "@workspace/api-client-react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

// Backend taxonomy: pendente | importada | sem_veiculacao
const STATUS_COLOR: Record<string, string> = {
  pendente: "var(--tg-red, #B4161B)",
  sem_veiculacao: "var(--tg-accent-gold, #C58E2A)",
  importada: "var(--tg-accent-matcha, #2F7D5B)",
};
const STATUS_PRIORITY: Record<string, number> = {
  pendente: 0,
  sem_veiculacao: 1,
  importada: 2,
};

const SIDEBAR_STORAGE_KEY = "tg.sidebar.collapsed";

function statusLabel(s: string): string {
  if (s === "importada") return "Importada";
  if (s === "pendente") return "Pendente";
  if (s === "sem_veiculacao") return "Sem Veiculação";
  return s;
}

function ClientNode({ client, products, weeksByProduct, activeProductId, activeClientId }: { client: Client; products: Product[]; weeksByProduct: Record<string, Week[]>; activeProductId: string | null; activeClientId: string | null }) {
  const childProducts = useMemo(() => {
    const list = products.filter((p) => p.clientId === client.id);
    // Sort by criticality (most pendente weeks first), tie-break by name.
    return list.slice().sort((a, b) => {
      const wa = weeksByProduct[a.id] ?? [];
      const wb = weeksByProduct[b.id] ?? [];
      const score = (ws: Week[]) =>
        ws.reduce((acc, w) => acc + (w.status === "pendente" ? 2 : w.status === "sem_veiculacao" ? 1 : 0), 0);
      const sa = score(wa);
      const sb = score(wb);
      if (sa !== sb) return sb - sa;
      return a.name.localeCompare(b.name, "pt-BR");
    });
  }, [products, client.id, weeksByProduct]);
  const containsActive = childProducts.some((p) => p.id === activeProductId) || client.id === activeClientId;
  const [open, setOpen] = useState<boolean>(containsActive);
  const Icon = open ? FolderOpen : Folder;

  const isActiveClient = client.id === activeClientId;
  return (
    <li>
      <div className={`w-full flex items-center rounded-md text-sm text-[var(--fg-2)] ${isActiveClient ? "bg-[var(--elevate-1)]" : "hover:bg-[var(--elevate-1)]"}`}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 rounded-md"
        >
          {open ? <ChevronDown className="w-3.5 h-3.5 text-[var(--fg-4)]" /> : <ChevronRight className="w-3.5 h-3.5 text-[var(--fg-4)]" />}
          <Icon className="w-3.5 h-3.5 text-[var(--fg-3)]" />
          <span className="truncate flex-1 text-left">{client.name}</span>
          <span className="text-[10px] text-[var(--fg-4)] tabular-nums">{childProducts.length}</span>
        </button>
        <Link
          href={`/clientes/${client.id}/produtos`}
          onClick={(e) => e.stopPropagation()}
          title="Abrir home do cliente"
          aria-label="Abrir home do cliente"
          className="shrink-0 mr-1 p-1 rounded-md text-[var(--fg-4)] hover:text-[var(--fg-1)] hover:bg-[var(--elevate-2)]"
        >
          <Home className="w-3.5 h-3.5" />
        </Link>
      </div>
      {open && (
        <ul className="ml-4 mt-1 space-y-0.5 border-l border-[var(--stroke-1)] pl-2">
          <li>
            <Link
              href={`/clientes/${client.id}/configuracoes`}
              className="flex items-center gap-2 px-2 py-1 rounded-md text-xs text-[var(--fg-3)] hover:bg-[var(--elevate-1)]"
            >
              <Settings className="w-3 h-3 text-[var(--fg-4)]" />
              Objetivos & Veículos
            </Link>
          </li>
          {childProducts.map((p) => (
            <ProductNode key={p.id} product={p} weeks={weeksByProduct[p.id] ?? []} active={p.id === activeProductId} />
          ))}
        </ul>
      )}
    </li>
  );
}

function ProductNode({ product, weeks, active }: { product: Product; weeks: Week[]; active: boolean }) {
  const sortedWeeks = useMemo(() => {
    return [...weeks].sort((a, b) => {
      const pa = STATUS_PRIORITY[a.status] ?? 9;
      const pb = STATUS_PRIORITY[b.status] ?? 9;
      if (pa !== pb) return pa - pb;
      if (a.year !== b.year) return b.year - a.year;
      return b.isoWeek - a.isoWeek;
    });
  }, [weeks]);

  // checklist preview: most-critical first 4 weeks for any product (visible inline)
  const preview = sortedWeeks.slice(0, 4);
  const criticalCount = sortedWeeks.filter((w) => w.status === "pendente").length;

  return (
    <li>
      <Link
        href={`/produtos/${product.id}`}
        className={`flex items-center gap-2 px-2 py-1 rounded-md text-sm transition-colors ${active ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)] font-medium" : "hover:bg-[var(--elevate-1)] text-[var(--fg-2)]"}`}
      >
        <span className="truncate flex-1">{product.name}</span>
        <span className="flex items-center gap-0.5 shrink-0" aria-label="Status das semanas">
          {preview.map((w) => (
            <span
              key={w.id}
              className="inline-block w-1.5 h-1.5 rounded-full"
              style={{ background: STATUS_COLOR[w.status] ?? "var(--fg-4)" }}
              title={`S${w.isoWeek}/${w.year} — ${statusLabel(w.status)}`}
            />
          ))}
          {criticalCount > 0 && (
            <span className="ml-1 text-[10px] tabular-nums text-[var(--tg-red)]">{criticalCount}</span>
          )}
        </span>
      </Link>
      {active && (
        <>
          {sortedWeeks.length > 0 && (
            <ul className="ml-3 mt-1 space-y-0.5">
              {sortedWeeks.slice(0, 4).map((w) => (
                <li key={w.id} className="flex items-center gap-2 px-2 py-0.5 text-xs text-[var(--fg-3)]">
                  <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0" style={{ background: STATUS_COLOR[w.status] ?? "var(--fg-4)" }} title={statusLabel(w.status)} />
                  <span className="tabular-nums">S{w.isoWeek}/{String(w.year).slice(-2)}</span>
                  <span className="text-[var(--fg-4)] truncate">{statusLabel(w.status)}</span>
                </li>
              ))}
            </ul>
          )}
          <CampaignTree productId={product.id} />
        </>
      )}
    </li>
  );
}

function CampaignTree({ productId }: { productId: string }) {
  const { data: campaigns } = useQuery<Campaign[]>({
    queryKey: getListCampaignsQueryKey({ productId }),
    queryFn: () => listCampaigns({ productId }),
    staleTime: 30_000,
  });
  const grouped = useMemo(() => {
    type V = { id: string; name: string; color: string | null; sortOrder: number; campaigns: Campaign[] };
    type O = { id: string; name: string; color: string | null; sortOrder: number; vehicles: Map<string, V> };
    const map = new Map<string, O>();
    for (const c of campaigns ?? []) {
      const oKey = c.objectiveId;
      let g = map.get(oKey);
      if (!g) {
        g = {
          id: oKey,
          name: c.objectiveName ?? "Sem objetivo",
          color: c.objectiveColor ?? null,
          sortOrder: c.objectiveSortOrder ?? Number.MAX_SAFE_INTEGER,
          vehicles: new Map(),
        };
        map.set(oKey, g);
      }
      const vKey = c.vehicleId;
      let vg = g.vehicles.get(vKey);
      if (!vg) {
        vg = {
          id: vKey,
          name: c.vehicleName ?? "Sem veículo",
          color: c.vehicleColor ?? null,
          sortOrder: c.vehicleSortOrder ?? Number.MAX_SAFE_INTEGER,
          campaigns: [],
        };
        g.vehicles.set(vKey, vg);
      }
      vg.campaigns.push(c);
    }
    return Array.from(map.values())
      .map((g) => ({
        id: g.id,
        name: g.name,
        color: g.color,
        sortOrder: g.sortOrder,
        vehicles: Array.from(g.vehicles.values())
          .map((vg) => ({
            id: vg.id,
            name: vg.name,
            color: vg.color,
            sortOrder: vg.sortOrder,
            campaigns: vg.campaigns.slice().sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
          }))
          .sort((a, b) => (a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.name.localeCompare(b.name, "pt-BR"))),
      }))
      .sort((a, b) => (a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.name.localeCompare(b.name, "pt-BR")));
  }, [campaigns]);
  if (!campaigns || campaigns.length === 0) return null;
  return (
    <div className="ml-3 mt-1 border-l border-[var(--stroke-1)] pl-2 text-[11px] text-[var(--fg-3)] space-y-0.5">
      <Link
        href={`/produtos/${productId}/campanhas`}
        className="flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[var(--elevate-1)] text-[var(--fg-4)] uppercase tracking-wider text-[10px]"
      >
        <Megaphone className="w-3 h-3" /> Hierarquia ({campaigns.length})
      </Link>
      {grouped.map((o) => (
        <ObjectiveBranch key={o.id} objective={o} />
      ))}
    </div>
  );
}

function ObjectiveBranch({ objective }: { objective: { id: string; name: string; color: string | null; vehicles: { id: string; name: string; color: string | null; campaigns: Campaign[] }[] } }) {
  const [open, setOpen] = useState(false);
  const total = objective.vehicles.reduce((acc, v) => acc + v.campaigns.length, 0);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[var(--elevate-1)] text-left"
        style={objective.color ? { borderLeft: `2px solid ${objective.color}`, paddingLeft: 6 } : undefined}
      >
        {open ? <ChevronDown className="w-3 h-3 text-[var(--fg-4)]" /> : <ChevronRight className="w-3 h-3 text-[var(--fg-4)]" />}
        <Target className="w-3 h-3" style={{ color: objective.color ?? "var(--fg-3)" }} />
        <span className="truncate flex-1" style={objective.color ? { color: objective.color } : undefined}>{objective.name}</span>
        <span className="text-[10px] tabular-nums text-[var(--fg-4)]">{total}</span>
      </button>
      {open && (
        <ul className="ml-3 space-y-0.5">
          {objective.vehicles.map((v) => (
            <VehicleBranch key={v.id} vehicle={v} />
          ))}
        </ul>
      )}
    </div>
  );
}

function VehicleBranch({ vehicle }: { vehicle: { id: string; name: string; color: string | null; campaigns: Campaign[] } }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-[var(--elevate-1)] text-left"
      >
        {open ? <ChevronDown className="w-3 h-3 text-[var(--fg-4)]" /> : <ChevronRight className="w-3 h-3 text-[var(--fg-4)]" />}
        {vehicle.color && <span aria-hidden className="inline-block w-1.5 h-1.5 rounded-full shrink-0" style={{ background: vehicle.color }} />}
        <span className="truncate flex-1" style={vehicle.color ? { color: vehicle.color } : undefined}>{vehicle.name}</span>
        <span className="text-[10px] tabular-nums text-[var(--fg-4)]">{vehicle.campaigns.length}</span>
      </button>
      {open && (
        <ul className="ml-4 space-y-0.5">
          {vehicle.campaigns.map((c) => (
            <li key={c.id} className="px-2 py-0.5 text-[var(--fg-3)] truncate" title={c.name}>· {c.name}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <RightPanelProvider>
      <DashboardShellInner>{children}</DashboardShellInner>
    </RightPanelProvider>
  );
}

function TokenStatusBanner() {
  const { data: s } = useGetSyncSettings();
  if (!s) return null;
  const status = s.tokenStatus;
  if (status !== "invalid" && status !== "expiring_soon") return null;
  const isInvalid = status === "invalid";
  return (
    <div
      data-testid="banner-token-status"
      className={`px-4 py-2 text-sm flex items-center justify-between gap-3 border-b ${isInvalid ? "bg-red-50 border-red-200 text-red-900" : "bg-amber-50 border-amber-200 text-amber-900"}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span className="truncate">
          {isInvalid ? "Token Meta inválido — sincronização automática parada." : "Token Meta expirando em breve."}
          {s.tokenStatusMessage ? ` ${s.tokenStatusMessage}` : ""}
        </span>
      </div>
      <Link href="/sync/configuracoes" className="underline shrink-0 font-medium">Atualizar</Link>
    </div>
  );
}

function DashboardShellInner({ children }: { children: React.ReactNode }) {
  const { logout, user } = useAuth();
  const [location] = useLocation();
  const [matchProduct, productParams] = useRoute("/produtos/:productId/*?");
  const productId = matchProduct && productParams ? productParams.productId : null;
  const [matchClient, clientParams] = useRoute("/clientes/:clientId/*?");
  const clientIdActive = matchClient && clientParams ? clientParams.clientId : null;

  const { entry: rightEntry, close: closeRight, isOpen: rightOpen } = useRightPanel();

  const [userCollapsed, setUserCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (stored === "1") return true;
    if (stored === "0") return false;
    return window.matchMedia?.("(max-width: 1024px)").matches ?? false;
  });

  // Force-collapse the left sidebar whenever the right panel is open so the
  // analyst gets the most reading width for AI insights without losing the
  // navigation rail entirely.
  const collapsed = rightOpen ? true : userCollapsed;
  const setCollapsed: typeof setUserCollapsed = (v) => setUserCollapsed(v);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, userCollapsed ? "1" : "0");
  }, [userCollapsed]);

  const { data: clients } = useListClients({ query: { queryKey: getListClientsQueryKey() } });
  const { data: products } = useListProducts(undefined, { query: { queryKey: getListProductsQueryKey() } });

  const productList = useMemo(() => products ?? [], [products]);

  const weekQueries = useQueries({
    queries: productList.map((p) => ({
      queryKey: getListWeeksQueryKey({ productId: p.id }),
      queryFn: () => listWeeks({ productId: p.id }),
      staleTime: 30_000,
    })),
  });

  const weeksByProduct = useMemo(() => {
    const map: Record<string, Week[]> = {};
    productList.forEach((p, i) => {
      const data = weekQueries[i]?.data;
      if (Array.isArray(data)) map[p.id] = data;
    });
    return map;
  }, [productList, weekQueries]);

  const sortedClients = useMemo(() => {
    if (!clients) return [] as Client[];
    // Sort clients by aggregate criticality across their products, then name.
    const score = (clientId: string) =>
      productList
        .filter((p) => p.clientId === clientId)
        .reduce((acc, p) => {
          const ws = weeksByProduct[p.id] ?? [];
          return acc + ws.reduce((a, w) => a + (w.status === "pendente" ? 2 : w.status === "sem_veiculacao" ? 1 : 0), 0);
        }, 0);
    return [...clients].sort((a, b) => {
      const sa = score(a.id);
      const sb = score(b.id);
      if (sa !== sb) return sb - sa;
      return a.name.localeCompare(b.name, "pt-BR");
    });
  }, [clients, productList, weeksByProduct]);

  return (
    <div className="min-h-[100dvh] flex w-full bg-[var(--bg-1)] text-[var(--fg-1)]">
      <aside
        className={`${collapsed ? "w-16" : "w-72"} border-r border-[var(--stroke-1)] flex flex-col bg-white shrink-0 transition-[width] duration-200 ease-out overflow-hidden`}
      >
        <div className={`${collapsed ? "px-3 py-4 flex justify-center" : "p-6 flex items-center justify-between gap-2"}`}>
          {!collapsed && (
            <Link href="/">
              <img src={`${import.meta.env.BASE_URL}logo-tagawa.svg`} alt="Tagawa" className="h-8" />
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
            title={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
            className="p-1.5 rounded-md text-[var(--fg-3)] hover:bg-[var(--elevate-1)] hover:text-[var(--fg-1)] transition-colors"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className={`flex-1 ${collapsed ? "px-2" : "px-4"} space-y-6 overflow-y-auto`}>
          <div className="space-y-1">
            {!collapsed && <div className="eyebrow px-2 mb-2 text-[var(--fg-4)]">Navegação</div>}
            <Link
              href="/"
              title="Visão Geral"
              className={`flex items-center ${collapsed ? "justify-center px-0 py-2.5" : "gap-3 px-3 py-2.5"} rounded-full transition-colors ${location === "/" ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)] font-semibold" : "text-[var(--fg-1)] hover:bg-[var(--bg-hover)]"}`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              {!collapsed && <span>Visão Geral</span>}
            </Link>
            <Link
              href="/clientes"
              title="Clientes"
              className={`flex items-center ${collapsed ? "justify-center px-0 py-2.5" : "gap-3 px-3 py-2.5"} rounded-full transition-colors ${location.startsWith("/clientes") ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)] font-semibold" : "text-[var(--fg-1)] hover:bg-[var(--bg-hover)]"}`}
            >
              <Users className="w-4 h-4 shrink-0" />
              {!collapsed && <span>Clientes</span>}
            </Link>
            <Link
              href="/sync"
              title="Sincronização"
              className={`flex items-center ${collapsed ? "justify-center px-0 py-2.5" : "gap-3 px-3 py-2.5"} rounded-full transition-colors ${location.startsWith("/sync") ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)] font-semibold" : "text-[var(--fg-1)] hover:bg-[var(--bg-hover)]"}`}
            >
              <RefreshCw className="w-4 h-4 shrink-0" />
              {!collapsed && <span>Sincronização</span>}
            </Link>
          </div>

          {!collapsed && (
            <div className="space-y-1">
              <div className="eyebrow px-2 mb-2 text-[var(--fg-4)]">Clientes & Produtos</div>
              {(!clients || !products) ? (
                <div className="text-xs text-[var(--fg-4)] px-2 py-1">Carregando…</div>
              ) : sortedClients.length === 0 ? (
                <div className="text-xs text-[var(--fg-4)] px-2 py-1">Nenhum cliente cadastrado.</div>
              ) : (
                <ul className="space-y-0.5">
                  {sortedClients.map((c) => (
                    <ClientNode key={c.id} client={c} products={products} weeksByProduct={weeksByProduct} activeProductId={productId} activeClientId={clientIdActive} />
                  ))}
                </ul>
              )}
              <div className="px-2 pt-2 flex items-center gap-3 text-[10px] text-[var(--fg-4)] flex-wrap">
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full" style={{ background: STATUS_COLOR.pendente }} /> Pendente</span>
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full" style={{ background: STATUS_COLOR.sem_veiculacao }} /> Sem veiculação</span>
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full" style={{ background: STATUS_COLOR.importada }} /> Importada</span>
              </div>
            </div>
          )}

          {productId && (
            <div className="space-y-1">
              {!collapsed && <div className="eyebrow px-2 mb-2 text-[var(--fg-4)]">Produto Atual</div>}
              <Link
                href={`/produtos/${productId}/semanas`}
                title="Semanas"
                className={`flex items-center ${collapsed ? "justify-center px-0 py-2.5" : "gap-3 px-3 py-2.5"} rounded-full transition-colors ${location === `/produtos/${productId}/semanas` ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)] font-semibold" : "text-[var(--fg-1)] hover:bg-[var(--bg-hover)]"}`}
              >
                <CalendarDays className="w-4 h-4 shrink-0" />
                {!collapsed && <span>Semanas</span>}
              </Link>
              <Link
                href={`/produtos/${productId}/campanhas`}
                title="Campanhas"
                className={`flex items-center ${collapsed ? "justify-center px-0 py-2.5" : "gap-3 px-3 py-2.5"} rounded-full transition-colors ${location === `/produtos/${productId}/campanhas` ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)] font-semibold" : "text-[var(--fg-1)] hover:bg-[var(--bg-hover)]"}`}
              >
                <Megaphone className="w-4 h-4 shrink-0" />
                {!collapsed && <span>Campanhas</span>}
              </Link>
            </div>
          )}
        </nav>

        <div className={`${collapsed ? "p-2" : "p-4"} border-t border-[var(--stroke-1)] space-y-3`}>
          {!collapsed && (
            <div className="px-2">
              <div className="text-xs text-[var(--fg-3)] truncate">{user?.email}</div>
            </div>
          )}
          <Button
            variant="ghost"
            onClick={() => { void logout(); }}
            title="Sair"
            aria-label="Sair"
            className={`w-full ${collapsed ? "justify-center px-0" : "justify-start"} text-[var(--fg-2)] hover:text-[var(--tg-red)]`}
          >
            <LogOut className={`w-4 h-4 ${collapsed ? "" : "mr-2"}`} />
            {!collapsed && "Sair"}
          </Button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 bg-white">
        <header className="h-16 border-b border-[var(--stroke-1)] bg-white flex items-center justify-end gap-3 px-6 md:px-10 shrink-0">
          {user?.email && (
            <>
              <span className="text-sm text-[var(--fg-2)] hidden sm:inline">{user.email}</span>
              <div
                className="w-9 h-9 rounded-full bg-[var(--tg-red)] text-white flex items-center justify-center text-sm font-semibold shadow-sm"
                aria-label={`Avatar de ${user.email}`}
                title={user.email}
              >
                {user.email.charAt(0).toUpperCase()}
              </div>
            </>
          )}
        </header>
        <TokenStatusBanner />
        <div className="flex-1 p-6 md:p-10 overflow-y-auto">
          <div className="max-w-[1280px] mx-auto">{children}</div>
        </div>
      </main>

      {/* Right-side panel — AI insights & other contextual content. */}
      <aside
        className={`${rightOpen ? "w-[340px]" : "w-0"} border-l border-[var(--stroke-1)] bg-white shrink-0 transition-[width] duration-200 ease-out overflow-hidden flex flex-col`}
        aria-hidden={!rightOpen}
      >
        {rightEntry && (
          <>
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-[var(--stroke-1)]">
              <h2 className="text-sm font-medium uppercase tracking-[0.12em] text-[var(--fg-2)] truncate">{rightEntry.title}</h2>
              <button
                type="button"
                onClick={closeRight}
                aria-label="Fechar painel"
                title="Fechar"
                className="p-1.5 rounded-md text-[var(--fg-3)] hover:bg-[var(--elevate-1)] hover:text-[var(--fg-1)] transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">{rightEntry.content}</div>
          </>
        )}
      </aside>
    </div>
  );
}
