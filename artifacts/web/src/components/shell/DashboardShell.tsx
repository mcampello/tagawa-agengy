import { useAuth } from "@workspace/replit-auth-web";
import { Link, useLocation, useRoute } from "wouter";
import { 
  BarChart3, 
  Users, 
  FolderTree, 
  LogOut, 
  Upload, 
  CalendarDays,
  ChevronRight
} from "lucide-react";
import { Button } from "@/components/ui/button";

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const { logout, user } = useAuth();
  const [location] = useLocation();
  const [matchProduct, productParams] = useRoute("/produtos/:productId/*?");
  
  const productId = matchProduct && productParams ? productParams.productId : null;

  return (
    <div className="min-h-[100dvh] flex w-full bg-[var(--bg-1)] text-[var(--fg-1)]">
      {/* Sidebar */}
      <aside className="w-64 border-r border-[var(--stroke-1)] flex flex-col bg-[var(--bg-2)] shrink-0">
        <div className="p-6">
          <Link href="/">
            <img src="/src/assets/brand/logo-tagawa-red.svg" alt="Tagawa" className="h-8" />
          </Link>
        </div>

        <nav className="flex-1 px-4 space-y-8">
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

          {productId && (
            <div className="space-y-1">
              <div className="eyebrow px-2 mb-2 text-[var(--fg-4)]">Produto Atual</div>
              <Link 
                href={`/produtos/${productId}`} 
                className={`flex items-center gap-3 px-2 py-2 rounded-md transition-colors ${location === `/produtos/${productId}` ? "bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)]" : "hover:bg-[var(--elevate-1)]"}`}
              >
                <FolderTree className="w-4 h-4" />
                <span className="font-medium">Painel</span>
              </Link>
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

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0">
        <div className="flex-1 p-8 md:p-12 overflow-y-auto">
          <div className="max-w-[1280px] mx-auto">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
