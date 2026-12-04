import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { errorMessage } from "../api";
import collar from "../assets/photos/collar-hero.jpg";
import { ErrorBanner, Mark } from "../components/ui";
import { useAuth } from "../auth";

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/app/map";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={from} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-full bg-ground lg:grid-cols-2">
      <div className="relative hidden overflow-hidden lg:block">
        <img src={collar} alt="The LoRaFence collar on its strap" className="absolute inset-0 h-full w-full object-cover" width={1600} height={1600} />
      </div>
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Link to="/" className="flex items-center gap-2 self-start text-fg">
          <Mark size={26} />
          <span className="font-display text-xl font-bold tracking-[0.01em]">LoRaFence</span>
        </Link>
        <form onSubmit={submit} className="my-auto w-full max-w-sm space-y-5 py-12" noValidate>
          <div>
            <h1 className="h-app">Sign in to the console</h1>
            <p className="mt-1 text-sm text-soft">Rangers and operators only. Accounts are created by an admin.</p>
          </div>
          {error && <ErrorBanner message={error} />}
          <div>
            <label htmlFor="email" className="field-label">
              Email
            </label>
            <input id="email" type="email" autoComplete="username" required className="input h-10" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label htmlFor="password" className="field-label">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              className="input h-10"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <button type="submit" className="btn-primary h-10 w-full" disabled={busy || !email || !password}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <Link to="/" className="self-start text-sm text-soft hover:text-fg">
          ← About LoRaFence
        </Link>
      </div>
    </div>
  );
}
