import { useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth";
import { Mark } from "./ui";

const NAV = [
  { to: "/app/map", label: "Live map", role: "viewer" },
  { to: "/app/alerts", label: "Alerts", role: "viewer" },
  { to: "/app/geofences", label: "Geofences", role: "viewer" },
  { to: "/app/admin", label: "Admin", role: "admin" },
] as const;

export function AppLayout() {
  const { user, logout, can } = useAuth();
  const navigate = useNavigate();
  const fullBleed = useLocation().pathname === "/app/map";
  const [open, setOpen] = useState(false);

  const links = NAV.filter((n) => can(n.role)).map((n) => (
    <NavLink
      key={n.to}
      to={n.to}
      onClick={() => setOpen(false)}
      className={({ isActive }) =>
        `rounded-md px-2.5 py-1.5 text-[15px] font-semibold transition-colors ${isActive ? "text-white" : "text-soft hover:text-fg"}`
      }
    >
      {n.label}
    </NavLink>
  ));

  const signOut = () => void logout().then(() => navigate("/login", { replace: true }));

  return (
    <div className="flex h-full min-h-0 flex-col bg-ground">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[2000] focus:bg-paper focus:p-3 focus:text-ink">
        Skip to content
      </a>
      <header className="relative z-[1100] shrink-0 border-b border-line/70">
        <div className={`mx-auto flex h-12 items-center gap-6 px-4 ${fullBleed ? "" : "max-w-[1208px]"}`}>
          <NavLink to="/app/map" className="flex items-center gap-2 text-fg" aria-label="LoRaFence, live map">
            <Mark size={24} />
            <span className="font-display text-xl font-bold tracking-[0.01em]">LoRaFence</span>
          </NavLink>
          <nav id="main-nav" aria-label="Main" className="hidden items-center gap-1 md:flex">
            {links}
          </nav>
          <div className="ml-auto hidden items-center gap-3 md:flex">
            <span className="max-w-56 truncate text-sm text-soft" title={user?.email}>
              {user?.email}
              <span className="ml-2 text-meta capitalize">{user?.role}</span>
            </span>
            <button type="button" className="btn-ghost btn-sm" onClick={signOut}>
              Sign out
            </button>
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm ml-auto md:hidden"
            aria-expanded={open}
            aria-controls="mobile-nav"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "Close" : "Menu"}
          </button>
        </div>
        {open && (
          <div id="mobile-nav" className="absolute inset-x-0 top-12 border-b border-line bg-surface px-4 pt-2 pb-4 md:hidden">
            <nav aria-label="Main" className="flex flex-col">
              {links}
            </nav>
            <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
              <span className="truncate text-sm text-soft">{user?.email}</span>
              <button type="button" className="btn-ghost btn-sm" onClick={signOut}>
                Sign out
              </button>
            </div>
          </div>
        )}
      </header>
      <main id="main" className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}

/** The centred working column every console page except the live map uses. */
export function Column({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[1208px] px-4 pt-6 pb-16 md:pt-8">{children}</div>;
}
