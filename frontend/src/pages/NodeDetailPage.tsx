import { useCallback, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { FleetMap } from "../components/FleetMap";
import { Column } from "../components/AppLayout";
import { Dash, Dialog, ErrorBanner, PageHeader, SecretReveal, Spinner, ZoneBadge } from "../components/ui";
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
  if (node.error || !node.data)
    return (
      <Column>
        <ErrorBanner message={node.error ?? "Collar not found"} onRetry={node.reload} />
      </Column>
    );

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

  const t = n.latest;
  const fixCount = `${track.data?.length ?? 0}${(track.data?.length ?? 0) >= 2000 ? "+" : ""}`;
  const facts: [string, ReactNode][] = [
    ["Last seen", timeAgo(n.last_seen_at)],
    ["Position", t ? <span className="num">{coord(t.lat)}, {coord(t.lon)}</span> : <Dash />],
    ["GPS", t ? <span className="num">{t.sats} sats · HDOP {t.hdop.toFixed(1)}</span> : <Dash />],
    ["Battery", t ? <span className="num">{battery(t.battery_mv)}</span> : <Dash />],
    ["Signal", t?.rssi != null ? <span className="num">{t.rssi.toFixed(0)} dBm · SNR {t.snr?.toFixed(1) ?? "–"} dB</span> : <Dash />],
    ["Fixes in window", <span className="num">{fixCount}</span>],
    ["Geofence", fence ? fence.name : <Dash />],
  ];

  return (
    <Column>
      <PageHeader
        back={
          <Link to="/app/map" className="hover:text-fg">
            ← Live map
          </Link>
        }
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {n.display_name}
            <ZoneBadge zone={n.zone} />
          </span>
        }
        subtitle={
          <>
            <span className="font-mono text-[13px]">{n.node_uid}</span>
            {n.species ? ` · ${n.species}` : ""}
            {n.is_active ? "" : " · inactive"}
          </>
        }
        actions={
          <>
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
      {actionError && (
        <div className="mb-4">
          <ErrorBanner message={actionError} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <section className="panel overflow-hidden" aria-labelledby="track-h">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <h2 id="track-h" className="h-panel">
              Track
            </h2>
            <div role="group" aria-label="Time window" className="flex rounded-full bg-ground p-0.5">
              {WINDOWS.map((w) => (
                <button
                  key={w.hours}
                  type="button"
                  aria-pressed={hours === w.hours}
                  onClick={() => setHours(w.hours)}
                  className={`h-7 rounded-full px-3 text-[13px] font-medium transition-colors ${hours === w.hours ? "bg-raised text-fg" : "text-soft hover:text-fg"}`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>
          <FleetMap nodes={[n]} fences={fence ? [fence] : []} tracks={{ [n.id]: track.data ?? [] }} className="h-[440px]" fitKey={`${n.id}-${hours}`} />
        </section>

        <section className="panel p-4" aria-labelledby="now-h">
          <h2 id="now-h" className="h-panel mb-3">
            Now
          </h2>
          <dl className="divide-y divide-line/60 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="text-meta">{k}</dt>
                <dd className="text-right text-fg">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <section className="mt-8" aria-labelledby="fixes-h">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 id="fixes-h" className="h-panel">
            Latest fixes
          </h2>
          <p className="text-[13px] text-meta">
            Newest {rows.length} of <span className="num">{fixCount}</span> in the window. Grey rows failed the quality gate.
          </p>
        </div>
        {track.error && <ErrorBanner message={track.error} onRetry={track.reload} />}
        {rows.length === 0 ? (
          <p className="py-6 text-sm text-soft">No fixes in this window.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px]">
              <thead>
                <tr>
                  <th scope="col" className="th-cell text-right">Seq</th>
                  <th scope="col" className="th-cell">Fix time</th>
                  <th scope="col" className="th-cell">Position</th>
                  <th scope="col" className="th-cell text-right">HDOP</th>
                  <th scope="col" className="th-cell text-right">Sats</th>
                  <th scope="col" className="th-cell">Server zone</th>
                  <th scope="col" className="th-cell">Collar said</th>
                  <th scope="col" className="th-cell text-right">RSSI dBm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {rows.map((f) => (
                  <tr key={f.seq} className={f.fix_ok ? "" : "text-meta"}>
                    <td className="td-cell num text-right">{f.seq}</td>
                    <td className="td-cell whitespace-nowrap">{dateTime(f.fix_time)}</td>
                    <td className="td-cell num whitespace-nowrap">
                      {coord(f.lat)}, {coord(f.lon)}
                    </td>
                    <td className="td-cell num text-right">{f.hdop.toFixed(1)}</td>
                    <td className="td-cell num text-right">{f.sats}</td>
                    <td className="td-cell"><ZoneBadge zone={f.evaluated_zone} /></td>
                    <td className="td-cell"><ZoneBadge zone={f.reported_zone} /></td>
                    <td className="td-cell num text-right">{f.rssi != null ? f.rssi.toFixed(0) : <Dash />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <EditNodeDialog open={editing} node={n} fences={fences.data ?? []} onClose={() => setEditing(false)} onSaved={(u) => node.setData(u)} />
      <Dialog open={secret !== null} title="New collar key" onClose={() => setSecret(null)}>
        {secret && <SecretReveal label="HMAC key (hex)" value={secret} hint="Put it in firmware/collar/secrets.h and re-flash the collar." />}
      </Dialog>
    </Column>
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
          <span className="field-label">Name</span>
          <input className="input" required maxLength={80} value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
        </label>
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <label className="block">
            <span className="field-label">Species</span>
            <input className="input" maxLength={40} value={form.species} onChange={(e) => setForm({ ...form, species: e.target.value })} />
          </label>
          <label className="block">
            <span className="field-label">Colour</span>
            <input type="color" className="h-9 w-14 rounded-lg border border-line bg-ground" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
          </label>
        </div>
        <label className="block">
          <span className="field-label">Geofence</span>
          <select className="input" value={form.geofence_id ?? ""} onChange={(e) => setForm({ ...form, geofence_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">None</option>
            {props.fences.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-soft">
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
