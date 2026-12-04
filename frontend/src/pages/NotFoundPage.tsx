import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <div className="grid min-h-full place-items-center px-4 text-center">
      <div>
        <p className="font-mono text-sm text-brand-400">404</p>
        <h1 className="mt-2 text-2xl font-semibold text-white">Page not found</h1>
        <p className="mt-2 text-slate-400">That page doesn't exist or has moved.</p>
        <Link to="/" className="btn-primary mt-6">
          Go home
        </Link>
      </div>
    </div>
  );
}
