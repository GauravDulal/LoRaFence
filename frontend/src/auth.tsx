import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, refreshSession, setSessionListener } from "./api";
import type { Role, User } from "./types";

interface AuthState {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  can: (role: Role) => boolean;
}

const RANK: Record<Role, number> = { viewer: 0, operator: 1, admin: 2 };
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSessionListener(setUser);
    // Restore the session from the httpOnly refresh cookie, if any.
    void refreshSession().finally(() => setReady(true));
    return () => setSessionListener(null);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      ready,
      login: (email, password) => api.login(email, password),
      logout: () => api.logout(),
      can: (role) => !!user && RANK[user.role] >= RANK[role],
    }),
    [user, ready],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
