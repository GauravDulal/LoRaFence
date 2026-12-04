import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { FleetMap } from "../components/FleetMap";
import { ErrorBanner, Spinner, StatusDot, ZoneBadge } from "../components/ui";
import { useLoad } from "../hooks";
import { ALERT_LABEL, ALERT_TONE, battery, timeAgo, ZONE_STYLE } from "../lib/format";
import { applyTelemetryEvent, mergeAlerts } from "../lib/telemetry";
import { useStream } from "../stream";
import type { Alert, Geofence, NodeSummary, StreamEvent, Zone } from "../types";

const ORDER: Record<Zone, number> = { BREACH: 0, WARNING: 1, UNKNOWN: 2, SAFE: 3 };

export function MapPage() {
  const nodes = useLoad<readonly NodeSummary[]>(() => api.nodes(), []);
  const fences = useLoad<Geofence[]>(() => api.geofences(), []);
  const alerts = useLoad<readonly Alert[]>(() => api.alerts({ limit: 20 }), []);
  const [, setNow] = useState(0);

  const onEvent = useCallback(
    (ev: StreamEvent) => {
      if (ev.type === "telemetry") nodes.setData((cur) => (cur ? applyTelemetryEvent(cur, ev) : cur));
      else if (ev.type === "alert") alerts.setData((cur) => mergeAlerts(cur ?? [], ev.alert, 20));
      else if (ev.type === "ping") setNow(Date.now()); // refresh "last seen" labels
    },
    [nodes.setData, alerts.setData],
  );
  const status = useStream(onEvent);

  const sorted = useMemo(
    () => [...(nodes.data ?? [])].sort((a, b) => ORDER[a.zone] - ORDER[b.zone] || a.display_name.localeCompare(b.display_name)),
    [nodes.data],
  );
  const counts = useMemo(() => {
    const c: Record<Zone, number> = { SAFE: 0, WARNING: 0, BREACH: 0, UNKNOWN: 0 };
    for (const n of nodes.data ?? []) c[n.zone] += 1;
    return c;
  }, [nodes.data]);

  const error = nodes.error ?? fences.error;
  return (
    <div className="flex h-full min-h-[600px] flex-col lg:flex-row">
      <section className="relative min-h-[420px] flex-1" aria-label="Live map">
        {nodes.loading && !nodes.data ? (
          <Spinner label="Loading map" fullscreen />
        ) : (
          <FleetMap nodes={nodes.data ?? []} fences={fences.data ?? []} />
        )}
        <div className="pointer-events-none absolute top-3 right-3 z-[1000] rounded-lg bg-ink-950/85 px-3 py-1.5 backdrop-blur">
          <StatusDot status={status} />
        </div>
      </section>

      <aside className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-t border-white/8 bg-ink-900/60 p-4 lg:w-96 lg:border-t-0 lg:border-l">
        {error && <ErrorBanner message={error} onRetry={() => (nodes.reload(), fences.reload())} />}

        <div className="grid grid-cols-4 gap-2" aria-label="Collars by zone">
          {(["BREACH", "WARNING", "SAFE", "UNKNOWN"] as const).map((z) => (
            <div key={z} className="card px-2 py-2.5 text-center">
              <p className="text-xl font-semibold text-white tabular-nums">{counts[z]}</p>
              <p className="text-[11px] text-slate-400">{ZONE_STYLE[z].label}</p>
            </div>
          ))}
        </div>

        <div>
          <h2 className="mb-2 text-sm font-semibold text-slate-200">Collars</h2>
          {sorted.length === 0 && !nodes.loading ? (
            <p className="text-sm text-slate-400">No collars registered yet. An admin can add one on the Admin page.</p>
          ) : (
            <ul className="space-y-2">
              {sorted.map((n) => (
                <li key={n.id}>
                  <Link to={`/app/nodes/${n.id}`} className="card flex items-center gap-3 p-3 transition-colors hover:border-white/15 hover:bg-ink-850">
                    <span className="size-3 shrink-0 rounded-full ring-2 ring-white/10" style={{ background: n.color }} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-white">{n.display_name}</span>
                      <span className="block truncate text-xs text-slate-400">
                        {n.species || n.node_uid} · {timeAgo(n.last_seen_at)}
                        {n.latest ? ` · ${battery(n.latest.battery_mv).split(" ")[0]}` : ""}
                      </span>
                    </span>
                    <ZoneBadge zone={n.zone} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-200">Recent alerts</h2>
            <Link to="/app/alerts" className="text-xs text-brand-400 hover:underline">
              View all
            </Link>
          </div>
          {(alerts.data ?? []).length === 0 ? (
            <p className="text-sm text-slate-400">No alerts. All quiet.</p>
          ) : (
            <ul className="space-y-1.5">
              {(alerts.data ?? []).slice(0, 8).map((a) => (
                <li key={a.id} className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${ZONE_STYLE[ALERT_TONE[a.kind]].dot}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-slate-200">
                      <span className="font-mono text-xs text-slate-400">{a.node_uid}</span> {ALERT_LABEL[a.kind]}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {timeAgo(a.created_at)}
                      {a.acknowledged_at ? " · acknowledged" : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
