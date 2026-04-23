import { useAuth } from "@workspace/replit-auth-web";
import { Button } from "@/components/ui/button";

export default function Login() {
  const { login } = useAuth();

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-1)]">
      <div className="max-w-md w-full p-8 text-center flex flex-col items-center">
        <img src={`${import.meta.env.BASE_URL}logo-tagawa-red.svg`} alt="Tagawa" className="h-12 mb-8" />
        <h1 className="h2 mb-2">Tagawa Performance</h1>
        <p className="lead mb-8">Console analítico editorial.</p>
        <Button onClick={login} className="w-full h-12 text-base font-medium">
          Entrar
        </Button>
      </div>
    </div>
  );
}
