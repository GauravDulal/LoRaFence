import { useCallback, useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { FleetMap } from "../components/FleetMap";
import { Dialog, ErrorBanner, PageHeader, SecretReveal, Spinner, ZoneBadge } from "../components/ui";
import { useLoad } from "../hooks";
import { battery, coord, dateTime, timeAgo } from "../lib/format";
import { mergeTelemetry } from "../lib/telemetry";
import { useStream } from "../stream";
import type { Geofence, NodeSummary, StreamEvent, Telemetry } from "../types";

const WINDOWS = [
  { label: "1 hour", hours: 1 },
  { label: "24 hours", hours: 24 },
  { label: "7 days", hours: 168 },
];

export function NodeDetailPage() {
  const id = Number(useParams().id);
  const { can } = useAuth();
  const [hours, setHours] = useState(24);
  const since = useMemo(() => new Date(Date.now() - hours * 3600_000).toISOString(), [hours]);

  const node = useLoad<NodeSummary>(() => api.node(id), [id]);
  const fences = useLoad<Geofence[]>(() => api.geofences(), []);
  const track = useLoad<readonly Telemetry[]>(() => api.telemetry(id, { since, limit: 2000 }), [id, since]);

  const onEvent = useCallback(
    (ev: StreamEvent) => {
      if (ev.type !== "telemetry" || ev.node_id !== id) return;
      track.setData((cur) => mergeTelemetry(cur ?? [], [ev.telemetry]));
      node.setData((cur) => (cur ? { ...cur, zone: ev.zone, latest: ev.telemetry, last_seen_at: ev.telemetry.recv_time } : cur));
    },
    [id, track.setData, node.setData],
  );
  useStream(onEvent);

  const [editing, setEditing] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (node.loading && !node.data) return <Spinner label="Loading collar" fullscreen />;
  if (node.error || !node.data) return <div className="p-6"><ErrorBanner message={node.error ?? "Collar not found"} onRetry={node.reload} /></div>;

  const n = node.data;
  const fence = fences.data?.find((f) => f.id === n.geofence_id);
  const rows = [...(track.data ?? [])].reverse().slice(0, 50);

  async function rotate() {
    if (!window.confirm(`Rotate the key for ${n.node_uid}? The collar must be re-flashed before it can report again.`)) return;
    try {
      setSecret((await api.rotateNodeKey(n.id)).hmac_key_hex);
    } catch (e) {
      setActionError(errorMessage(e));
    }
  }

  async function download(path: string, file: string) {
    try {
      await api.download(path, file);
    } catch (e) {
      setActionError(errorMessage(e));
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <Link to="/app/map" className="text-sm text-slate-400 hover:text-white">
        ← Live map
      </Link>
      <PageHeader
        title={n.display_name}
        subtitle={`${n.node_uid}${n.species ? ` · ${n.species}` : ""} · ${fence ? fence.name : "no geofence"}${n.is_active ? "" : " · inactive"}`}
        actions={
          <>
            <ZoneBadge zone={n.zone} className="mr-2" />
            <button type="button" className="btn-ghost" onClick={() => void download(`/nodes/${n.id}/telemetry.csv?since=${encodeURIComponent(since)}`, `${n.node_uid}_telemetry.csv`)}>
              Export CSV
            </button>
            {can("admin") && (
              <>
                <button type="button" className="btn-ghost" onClick={() => setEditing(true)}>
                  Edit
                </button>
                {n.geofence_id && (
                  <button type="button" className="btn-ghost" onClick={() => void download(`/nodes/${n.id}/firmware-config`, "geofence_config.h")}>
                    Firmware config
                  </button>
                )}
                <button type="button" className="btn-danger" onClick={() => void rotate()}>
                  Rotate key
                </button>
              </>
            )}
          </>
        }
      />
      {actionError && <div className="mb-4"><ErrorBanner message={actionError} /></div>}

      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/8 px-4 py-2.5">
            <h2 className="text-sm font-semibold">Track</h2>
            <div role="group" aria-label="Time window" className="flex gap-1">
              {WINDOWS.map((w) => (
                <button
                  key={w.hours}
                  type="button"
                  aria-pressed={hours === w.hours}
                  onClick={() => setHours(w.hours)}
                  className={`rounded-md px-2.5 py-1 text-xs ${hours === w.hours ? "bg-brand-500/20 text-white" : "text-slate-400 hover:text-white"}`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>
          <FleetMap nodes={[n]} fences={fence ? [fence] : []} tracks={{ [n.id]: track.data ?? [] }} className="h-[420px]" fitKey={`${n.id}-${hours}`} />
        </div>

        <dl className="card grid content-start gap-3 p-4 text-sm">
          {[
            ["Last seen", timeAgo(n.last_seen_at)],
            ["Position", n.latest ? `${coord(n.latest.lat)}, ${coord(n.latest.lon)}` : "-"],
            ["GPS", n.latest ? `${n.latest.sats} sats · HDOP ${n.latest.hdop.toFixed(1)}` : "-"],
            ["Battery", n.latest ? battery(n.latest.battery_mv) : "-"],
            ["Radio", n.latest?.rssi != null ? `${n.latest.rssi.toFixed(0)} dBm · SNR ${n.latest.snr?.toFixed(1) ?? "-"} dB` : "-"],
            ["Fixes in window", String(track.data?.length ?? 0)],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="label">{k}</dt>
              <dd className="text-slate-100">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <section className="card mt-4 overflow-x-auto">
        <h2 className="border-b border-white/8 px-4 py-2.5 text-sm font-semibold">Latest fixes</h2>
        {track.error && <div className="p-4"><ErrorBanner message={track.error} onRetry={track.reload} /></div>}
        {rows.length === 0 ? (
          <p className="p-4 text-sm text-slate-400">No fixes in this window.</p>
        ) : (
          <table className="w-full min-w-[720px]">
            <thead className="border-b border-white/8">
              <tr>
                {["Seq", "Fix time", "Position", "HDOP / sats", "Zone", "Collar said", "RSSI"].map((h) => (
                  <th key={h} scope="col" className="th-cell">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rows.map((t) => (
                <tr key={t.seq} className={t.fix_ok ? "" : "text-slate-500"}>
                  <td className="td-cell font-mono text-xs">{t.seq}</td>
                  <td className="td-cell">{dateTime(t.fix_time)}</td>
                  <td className="td-cell font-mono text-xs">
                    {coord(t.lat)}, {coord(t.lon)}
                  </td>
                  <td className="td-cell">
                    {t.hdop.toFixed(1)} / {t.sats}
                    {!t.fix_ok && <span className="ml-1 text-xs text-amber-300">ignored</span>}
                  </td>
                  <td className="td-cell"><ZoneBadge zone={t.evaluated_zone} /></td>
                  <td className="td-cell"><ZoneBadge zone={t.reported_zone} /></td>
                  <td className="td-cell">{t.rssi?.toFixed(0) ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <EditNodeDialog open={editing} node={n} fences={fences.data ?? []} onClose={() => setEditing(false)} onSaved={(u) => node.setData(u)} />
      <Dialog open={secret !== null} title="New collar key" onClose={() => setSecret(null)}>
        {secret && <SecretReveal label="HMAC key (hex)" value={secret} hint="Put it in firmware/collar/secrets.h and re-flash the collar." />}
      </Dialog>
    </div>
  );
}

function EditNodeDialog(props: { open: boolean; node: NodeSummary; fences: Geofence[]; onClose: () => void; onSaved: (n: NodeSummary) => void }) {
  const { node } = props;
  const [form, setForm] = useState({ display_name: node.display_name, species: node.species, color: node.color, geofence_id: node.geofence_id, is_active: node.is_active });
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      props.onSaved(await api.updateNode(node.id, form));
      props.onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog open={props.open} title={`Edit ${node.node_uid}`} onClose={props.onClose}>
      <form onSubmit={submit} className="space-y-3">
        {error && <ErrorBanner message={error} />}
        <label className="block">
          <span className="label">Name</span>
          <input className="input" required maxLength={80} value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
        </label>
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <label className="block">
            <span className="label">Species</span>
            <input className="input" maxLength={40} value={form.species} onChange={(e) => setForm({ ...form, species: e.target.value })} />
          </label>
          <label className="block">
            <span className="label">Colour</span>
            <input type="color" className="h-9 w-14 rounded border border-white/10 bg-ink-950" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
          </label>
        </div>
        <label className="block">
          <span className="label">Geofence</span>
          <select className="input" value={form.geofence_id ?? ""} onChange={(e) => setForm({ ...form, geofence_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">None</option>
            {props.fences.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
          Active (inactive collars are rejected at ingest)
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={props.onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
