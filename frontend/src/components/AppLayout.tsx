import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import logo from "../assets/logo_main.png";
import { useAuth } from "../auth";

const NAV = [
  { to: "/app/map", label: "Live map", role: "viewer" },
  { to: "/app/alerts", label: "Alerts", role: "viewer" },
  { to: "/app/geofences", label: "Geofences", role: "viewer" },
  { to: "/app/admin", label: "Admin", role: "admin" },
] as const;

export function AppLayout() {
  const { user, logout, can } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const links = NAV.filter((n) => can(n.role)).map((n) => (
    <NavLink
      key={n.to}
      to={n.to}
      onClick={() => setOpen(false)}
      className={({ isActive }) =>
        `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
          isActive ? "bg-brand-500/15 text-white" : "text-slate-400 hover:bg-white/5 hover:text-slate-100"
        }`
      }
    >
      {n.label}
    </NavLink>
  ));

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[2000] focus:p-3">
        Skip to content
      </a>
      <aside className="flex shrink-0 flex-col border-b border-white/8 bg-ink-900 md:w-60 md:border-r md:border-b-0">
        <div className="flex items-center justify-between px-4 py-3 md:py-5">
          <NavLink to="/app/map" className="flex items-center gap-2.5">
            <img src={logo} alt="" className="size-8 rounded-md" width={32} height={32} />
            <span className="font-semibold tracking-tight text-white">LoRaFence</span>
          </NavLink>
          <button
            type="button"
            className="btn-ghost px-2.5 md:hidden"
            aria-expanded={open}
            aria-controls="main-nav"
            onClick={() => setOpen((o) => !o)}
          >
            Menu
          </button>
        </div>
        <nav id="main-nav" aria-label="Main" className={`${open ? "flex" : "hidden"} flex-col gap-1 px-3 pb-3 md:flex md:flex-1`}>
          {links}
        </nav>
        <div className={`${open ? "block" : "hidden"} border-t border-white/8 px-4 py-3 md:block`}>
          <p className="truncate text-sm text-slate-200" title={user?.email}>
            {user?.email}
          </p>
          <p className="text-xs text-slate-500 capitalize">{user?.role}</p>
          <button
            type="button"
            className="mt-2 text-xs text-slate-400 hover:text-white"
            onClick={() => void logout().then(() => navigate("/login", { replace: true }))}
          >
            Sign out
          </button>
        </div>
      </aside>
      <main id="main" className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}
