// Typed API client. The access token lives only in memory; the refresh token is an httpOnly cookie
// scoped to /api/v1/auth, so page scripts can never read it (AUDIT: no tokens in localStorage).
import type {
  Alert,
  AlertKind,
  Gateway,
  GatewayWithKey,
  Geofence,
  GeofenceInput,
  GeofenceValidation,
  NodeSummary,
  NodeWithKey,
  Role,
  Telemetry,
  TokenResponse,
  User,
} from "./types";

const BASE = "/api/v1";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let accessToken: string | null = null;
let refreshing: Promise<TokenResponse | null> | null = null;
let onSessionChange: ((user: User | null) => void) | null = null;

export function setSessionListener(fn: ((user: User | null) => void) | null): void {
  onSessionChange = fn;
}

export function getAccessToken(): string | null {
  return accessToken;
}

function applySession(t: TokenResponse | null): TokenResponse | null {
  accessToken = t?.access_token ?? null;
  onSessionChange?.(t?.user ?? null);
  return t;
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string } };
    return new ApiError(res.status, body.error?.code ?? "error", body.error?.message ?? res.statusText);
  } catch {
    return new ApiError(res.status, "error", res.statusText || "Request failed");
  }
}

/** Single-flight refresh: concurrent 401s share one /auth/refresh call. */
export function refreshSession(): Promise<TokenResponse | null> {
  refreshing ??= fetch(`${BASE}/auth/refresh`, { method: "POST", credentials: "same-origin" })
    .then(async (res) => applySession(res.ok ? ((await res.json()) as TokenResponse) : null))
    .catch(() => applySession(null))
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

type Query = Record<string, string | number | boolean | null | undefined>;

function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

async function request<T>(method: string, path: string, opts: { body?: unknown; query?: Query; raw?: boolean } = {}) {
  const url = withQuery(`${BASE}${path}`, opts.query);
  const send = () =>
    fetch(url, {
      method,
      credentials: "same-origin",
      headers: {
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : null,
    });
  let res = await send();
  if (res.status === 401 && !path.startsWith("/auth/")) {
    if (await refreshSession()) res = await send();
  }
  if (!res.ok) throw await parseError(res);
  if (opts.raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  // auth
  async login(email: string, password: string): Promise<User> {
    const t = await request<TokenResponse>("POST", "/auth/login", { body: { email, password } });
    return applySession(t)!.user;
  },
  async logout(): Promise<void> {
    try {
      await request<void>("POST", "/auth/logout");
    } finally {
      applySession(null);
    }
  },
  // nodes
  nodes: () => request<NodeSummary[]>("GET", "/nodes"),
  node: (id: number) => request<NodeSummary>("GET", `/nodes/${id}`),
  telemetry: (id: number, query: { since?: string; until?: string; limit?: number } = {}) =>
    request<Telemetry[]>("GET", `/nodes/${id}/telemetry`, { query }),
  createNode: (body: { node_uid: string; display_name: string; species: string; color: string; geofence_id: number | null }) =>
    request<NodeWithKey>("POST", "/nodes", { body }),
  updateNode: (id: number, body: Partial<Pick<NodeSummary, "display_name" | "species" | "color" | "geofence_id" | "is_active">>) =>
    request<NodeSummary>("PATCH", `/nodes/${id}`, { body }),
  rotateNodeKey: (id: number) => request<NodeWithKey>("POST", `/nodes/${id}/rotate-key`),
  async download(path: string, filename: string): Promise<void> {
    const res = await request<Response>("GET", path, { raw: true });
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    a.click();
    URL.revokeObjectURL(url);
  },
  // geofences
  geofences: () => request<Geofence[]>("GET", "/geofences"),
  validateGeofence: (body: GeofenceInput) => request<GeofenceValidation>("POST", "/geofences/validate", { body }),
  createGeofence: (body: GeofenceInput) => request<Geofence>("POST", "/geofences", { body }),
  updateGeofence: (id: number, body: GeofenceInput) => request<Geofence>("PUT", `/geofences/${id}`, { body }),
  deleteGeofence: (id: number) => request<void>("DELETE", `/geofences/${id}`),
  // alerts
  alerts: (query: { node_id?: number; kind?: AlertKind | ""; unacknowledged?: boolean; limit?: number } = {}) =>
    request<Alert[]>("GET", "/alerts", { query }),
  ackAlert: (id: number) => request<Alert>("POST", `/alerts/${id}/ack`),
  // admin
  users: () => request<User[]>("GET", "/users"),
  createUser: (body: { email: string; password: string; role: Role }) => request<User>("POST", "/users", { body }),
  updateUser: (id: number, body: { role?: Role; is_active?: boolean; password?: string }) =>
    request<User>("PATCH", `/users/${id}`, { body }),
  gateways: () => request<Gateway[]>("GET", "/gateways"),
  createGateway: (name: string) => request<GatewayWithKey>("POST", "/gateways", { body: { name } }),
  rotateGatewayKey: (id: number) => request<GatewayWithKey>("POST", `/gateways/${id}/rotate-key`),
  updateGateway: (id: number, is_active: boolean) => request<Gateway>("PATCH", `/gateways/${id}`, { body: { is_active } }),
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong";
}
