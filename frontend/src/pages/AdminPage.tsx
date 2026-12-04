import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { Column } from "../components/AppLayout";
import { Dialog, ErrorBanner, PageHeader, SecretReveal, Spinner, ZoneBadge } from "../components/ui";
import { useLoad } from "../hooks";
import { timeAgo } from "../lib/format";
import type { Gateway, Geofence, NodeSummary, Role, User } from "../types";

type Secret = { title: string; label: string; value: string; hint: string };

export function AdminPage() {
  const [secret, setSecret] = useState<Secret | null>(null);
  return (
    <Column>
      <PageHeader title="Admin" subtitle="Collars, gateways and user accounts. Every change is recorded in the audit log." />
      <div className="space-y-10">
        <NodesSection onSecret={setSecret} />
        <GatewaysSection onSecret={setSecret} />
        <UsersSection />
      </div>
      <Dialog open={secret !== null} title={secret?.title ?? ""} onClose={() => setSecret(null)}>
        {secret && <SecretReveal label={secret.label} value={secret.value} hint={secret.hint} />}
      </Dialog>
    </Column>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 className="h-panel">{title}</h2>
        {action}
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <table className="w-full min-w-[640px]">
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col" className="th-cell">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-line/60">{children}</tbody>
    </table>
  );
}

function NodesSection({ onSecret }: { onSecret: (s: Secret) => void }) {
  const nodes = useLoad<NodeSummary[]>(() => api.nodes(), []);
  const fences = useLoad<Geofence[]>(() => api.geofences(), []);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ node_uid: "", display_name: "", species: "", color: "#e11d48", geofence_id: null as number | null });
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.createNode({ ...form, node_uid: form.node_uid.toUpperCase() });
      setOpen(false);
      nodes.reload();
      onSecret({ title: `Collar ${res.node.node_uid} registered`, label: "HMAC key (hex)", value: res.hmac_key_hex, hint: "Put it in firmware/collar/secrets.h before flashing." });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Section title="Collars" action={<button type="button" className="btn-primary" onClick={() => setOpen(true)}>Register collar</button>}>
      {nodes.error && <div className="py-3"><ErrorBanner message={nodes.error} onRetry={nodes.reload} /></div>}
      {nodes.loading && !nodes.data ? <div className="py-4"><Spinner /></div> : (
        <Table head={["Collar", "Name", "Geofence", "Zone", "Last seen", "Status"]}>
          {(nodes.data ?? []).map((n) => (
            <tr key={n.id}>
              <td className="td-cell font-mono text-[13px]"><Link to={`/app/nodes/${n.id}`} className="text-fg underline decoration-line underline-offset-4 hover:decoration-soft">{n.node_uid}</Link></td>
              <td className="td-cell">{n.display_name}</td>
              <td className="td-cell text-soft">{fences.data?.find((f) => f.id === n.geofence_id)?.name ?? "None"}</td>
              <td className="td-cell"><ZoneBadge zone={n.zone} /></td>
              <td className="td-cell text-soft">{timeAgo(n.last_seen_at)}</td>
              <td className="td-cell">{n.is_active ? "Active" : <span className="text-meta">Inactive</span>}</td>
            </tr>
          ))}
        </Table>
      )}
      <Dialog open={open} title="Register collar" onClose={() => setOpen(false)}>
        <form onSubmit={submit} className="space-y-3">
          {error && <ErrorBanner message={error} />}
          <label className="block">
            <span className="field-label">Collar ID (A–Z, 0–9, _ ; max 16)</span>
            <input className="input font-mono uppercase" required pattern="[A-Za-z0-9_]{1,16}" value={form.node_uid} onChange={(e) => setForm({ ...form, node_uid: e.target.value })} />
          </label>
          <label className="block">
            <span className="field-label">Name</span>
            <input className="input" required maxLength={80} value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
          </label>
          <label className="block">
            <span className="field-label">Species</span>
            <input className="input" maxLength={40} value={form.species} onChange={(e) => setForm({ ...form, species: e.target.value })} />
          </label>
          <label className="block">
            <span className="field-label">Geofence</span>
            <select className="input" value={form.geofence_id ?? ""} onChange={(e) => setForm({ ...form, geofence_id: e.target.value ? Number(e.target.value) : null })}>
              <option value="">None</option>
              {(fences.data ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Register</button>
          </div>
        </form>
      </Dialog>
    </Section>
  );
}

function GatewaysSection({ onSecret }: { onSecret: (s: Secret) => void }) {
  const gateways = useLoad<Gateway[]>(() => api.gateways(), []);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const hint = "Put it in firmware/gateway/secrets.h. The server stores only a hash.";

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      gateways.reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Section
      title="Gateways"
      action={
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const g = await api.createGateway(name);
              setName("");
              onSecret({ title: `Gateway ${g.name} created`, label: "API key", value: g.api_key, hint });
            });
          }}
        >
          <label className="sr-only" htmlFor="gw-name">Gateway name</label>
          <input id="gw-name" className="input w-48" placeholder="ranger-post-1" required pattern="[A-Za-z0-9_\-]{1,64}" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn-primary">Add</button>
        </form>
      }
    >
      {(error ?? gateways.error) && <div className="py-3"><ErrorBanner message={(error ?? gateways.error)!} /></div>}
      {gateways.loading && !gateways.data ? <div className="py-4"><Spinner /></div> : (
        <Table head={["Name", "Key", "Last seen", "Status", ""]}>
          {(gateways.data ?? []).map((g) => (
            <tr key={g.id}>
              <td className="td-cell">{g.name}</td>
              <td className="td-cell font-mono text-[13px] text-soft">{g.api_key_prefix}…</td>
              <td className="td-cell text-soft">{timeAgo(g.last_seen_at)}</td>
              <td className="td-cell">{g.is_active ? "Active" : <span className="text-meta">Disabled</span>}</td>
              <td className="td-cell text-right whitespace-nowrap">
                <button type="button" className="btn-ghost btn-sm mr-2" onClick={() => void act(() => api.updateGateway(g.id, !g.is_active))}>
                  {g.is_active ? "Disable" : "Enable"}
                </button>
                <button
                  type="button"
                  className="btn-danger btn-sm"
                  onClick={() => {
                    if (!window.confirm(`Rotate the key for ${g.name}? The old key stops working immediately.`)) return;
                    void act(async () => {
                      const k = await api.rotateGatewayKey(g.id);
                      onSecret({ title: `New key for ${k.name}`, label: "API key", value: k.api_key, hint });
                    });
                  }}
                >
                  Rotate key
                </button>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Section>
  );
}

const ROLES: Role[] = ["viewer", "operator", "admin"];

function UsersSection() {
  const { user: me } = useAuth();
  const users = useLoad<User[]>(() => api.users(), []);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ email: "", password: "", role: "viewer" as Role });
  const [error, setError] = useState<string | null>(null);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      users.reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Section title="Users" action={<button type="button" className="btn-primary" onClick={() => setOpen(true)}>Add user</button>}>
      {(error ?? users.error) && <div className="py-3"><ErrorBanner message={(error ?? users.error)!} /></div>}
      {users.loading && !users.data ? <div className="py-4"><Spinner /></div> : (
        <Table head={["Email", "Role", "Last login", "Status", ""]}>
          {(users.data ?? []).map((u) => {
            const self = u.id === me?.id;
            return (
              <tr key={u.id}>
                <td className="td-cell">{u.email}{self && <span className="ml-2 text-[13px] text-meta">(you)</span>}</td>
                <td className="td-cell">
                  <label className="sr-only" htmlFor={`role-${u.id}`}>Role for {u.email}</label>
                  <select id={`role-${u.id}`} className="input h-8 w-auto" disabled={self} value={u.role} onChange={(e) => void act(() => api.updateUser(u.id, { role: e.target.value as Role }))}>
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </td>
                <td className="td-cell text-soft">{timeAgo(u.last_login_at)}</td>
                <td className="td-cell">{u.is_active ? "Active" : <span className="text-meta">Disabled</span>}</td>
                <td className="td-cell text-right">
                  {!self && (
                    <button type="button" className="btn-ghost btn-sm" onClick={() => void act(() => api.updateUser(u.id, { is_active: !u.is_active }))}>
                      {u.is_active ? "Disable" : "Enable"}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      )}
      <Dialog open={open} title="Add user" onClose={() => setOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await api.createUser(form);
              setForm({ email: "", password: "", role: "viewer" });
              setOpen(false);
            });
          }}
        >
          <label className="block">
            <span className="field-label">Email</span>
            <input className="input" type="email" required autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label className="block">
            <span className="field-label">Initial password (min 12 characters)</span>
            <input className="input" type="password" required minLength={12} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </label>
          <label className="block">
            <span className="field-label">Role</span>
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Create</button>
          </div>
        </form>
      </Dialog>
    </Section>
  );
}
