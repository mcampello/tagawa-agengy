import { useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";

export default function Login() {
  const { login, devLogin, isAuthenticated } = useAuth();
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated) {
    setLocation("/");
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      setLocation("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível entrar.");
    } finally {
      setSubmitting(false);
    }
  }

  async function onDevLogin() {
    setError(null);
    setSubmitting(true);
    try {
      await devLogin();
      setLocation("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login automático indisponível.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-1)] px-4">
      <div className="max-w-md w-full p-8 flex flex-col items-center">
        <img src={`${import.meta.env.BASE_URL}logo-tagawa-red.svg`} alt="Tagawa" className="h-12 mb-8" />
        <h1 className="h2 mb-2 text-center">Tagawa Performance</h1>
        <p className="lead mb-8 text-center">Console analítico editorial.</p>

        <form onSubmit={onSubmit} className="w-full space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="email">E-mail</Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={submitting}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password">Senha</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={submitting}
            />
          </div>

          {error && (
            <div
              role="alert"
              className="text-sm text-[var(--tg-red)] bg-[var(--tg-red-wash)] border border-[var(--tg-red)]/20 rounded-md px-3 py-2"
            >
              {error}
            </div>
          )}

          <Button
            type="submit"
            disabled={submitting}
            className="w-full h-12 text-base font-medium"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Entrando…
              </>
            ) : (
              "Entrar"
            )}
          </Button>

          {import.meta.env.DEV && (
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => { void onDevLogin(); }}
              className="w-full h-10 text-sm"
            >
              Entrar automaticamente (dev)
            </Button>
          )}
        </form>
      </div>
    </div>
  );
}
