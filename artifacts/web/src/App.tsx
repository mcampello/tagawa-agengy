import { Switch, Route, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { AuthProvider, useAuth } from "@workspace/replit-auth-web";

// Pages
import Login from "./pages/login";
import Overview from "./pages/overview";
import Clients from "./pages/clients";
import Products from "./pages/products";
import ProductDashboard from "./pages/product-dashboard";
import ClientImport from "./pages/client-import";
import ProductWeeks from "./pages/product-weeks";
import ProductCampaigns from "./pages/product-campaigns";
import ClientConfig from "./pages/client-config";
import SyncPage from "./pages/sync";
import SyncHistoryPage from "./pages/sync-history";
import SyncSettingsPage from "./pages/sync-settings";

import { DashboardShell } from "./components/shell/DashboardShell";
import { Loader2 } from "lucide-react";

const queryClient = new QueryClient();

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-[var(--tg-red)]" /></div>;
  }

  if (!isAuthenticated) {
    return <Redirect to="/login" />;
  }

  return <>{children}</>;
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      
      <Route>
        <RequireAuth>
          <DashboardShell>
            <Switch>
              <Route path="/" component={Overview} />
              <Route path="/clientes" component={Clients} />
              <Route path="/sync" component={SyncPage} />
              <Route path="/sync/historico" component={SyncHistoryPage} />
              <Route path="/sync/configuracoes" component={SyncSettingsPage} />
              <Route path="/clientes/:clientId/produtos" component={Products} />
              <Route path="/clientes/:clientId/configuracoes" component={ClientConfig} />
              <Route path="/clientes/:clientId/importar" component={ClientImport} />
              <Route path="/produtos/:productId" component={ProductDashboard} />
              <Route path="/produtos/:productId/importar">
                {() => <Redirect to="/clientes" />}
              </Route>
              <Route path="/produtos/:productId/semanas" component={ProductWeeks} />
              <Route path="/produtos/:productId/campanhas" component={ProductCampaigns} />
              <Route component={NotFound} />
            </Switch>
          </DashboardShell>
        </RequireAuth>
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
