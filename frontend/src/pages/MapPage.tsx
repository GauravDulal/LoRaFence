import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api";
import { FleetMap } from "../components/FleetMap";
import { Dash, ErrorBanner, Spinner, StatusDot, ZoneBadge } from "../components/ui";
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
  const openAlerts = (alerts.data ?? []).filter((a) => !a.acknowledged_at).length;

  const error = nodes.error ?? fences.error;
  return (
    <div className="flex h-full min-h-[640px] flex-col lg:flex-row">
      <section className="relative min-h-[440px] flex-1" aria-label="Live map">
        {nodes.loading && !nodes.data ? <Spinner label="Loading map" fullscreen /> : <FleetMap nodes={nodes.data ?? []} fences={fences.data ?? []} />}
        <div className="pointer-events-none absolute top-3 right-3 z-[1000] rounded-full bg-ground/90 px-3 py-1.5">
          <StatusDot status={status} />
        </div>
      </section>

      <aside className="flex w-full shrink-0 flex-col gap-7 overflow-y-auto bg-ground px-5 py-6 lg:w-[400px]">
        <div>
          <h1 className="h-app">Live map</h1>
          <p className="mt-1 text-sm text-soft">
            <span className="num">{sorted.length}</span> {sorted.length === 1 ? "collar" : "collars"} ·{" "}
            {openAlerts > 0 ? (
              <Link to="/app/alerts" className="text-fg underline decoration-line underline-offset-4 hover:decoration-soft">
                {openAlerts}
                {openAlerts >= 20 ? "+" : ""} open {openAlerts === 1 ? "alert" : "alerts"}
              </Link>
            ) : (
              "no open alerts"
            )}
          </p>
        </div>

        {error && <ErrorBanner message={error} onRetry={() => (nodes.reload(), fences.reload())} />}

        <ZoneRings nodes={sorted} counts={counts} />

        <section aria-labelledby="collars-h">
          <h2 id="collars-h" className="h-panel mb-2">
            Collars
          </h2>
          {sorted.length === 0 && !nodes.loading ? (
            <p className="text-sm text-soft">No collars registered yet. An admin can add one on the Admin page.</p>
          ) : (
            <ul className="-mx-2">
              {sorted.map((n) => (
                <li key={n.id}>
                  <Link to={`/app/nodes/${n.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-surface">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-fg">{n.display_name}</span>
                      <span className="block truncate text-[13px] text-meta">
                        {n.species || n.node_uid} · {timeAgo(n.last_seen_at)}
                      </span>
                    </span>
                    <span className="num w-12 text-right text-sm text-soft">{n.latest ? battery(n.latest.battery_mv).split(" ")[0] : <Dash />}</span>
                    <ZoneBadge zone={n.zone} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="alerts-h">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 id="alerts-h" className="h-panel">
              Recent alerts
            </h2>
            <Link to="/app/alerts" className="text-sm text-soft hover:text-fg">
              All alerts
            </Link>
          </div>
          {(alerts.data ?? []).length === 0 ? (
            <p className="text-sm text-soft">No alerts. All quiet.</p>
          ) : (
            <ul className="space-y-0.5">
              {(alerts.data ?? []).slice(0, 8).map((a) => (
                <li key={a.id} className="flex items-start gap-3 py-1.5 text-sm">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${ZONE_STYLE[ALERT_TONE[a.kind]].dot}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-fg">
                      <span className="font-mono text-[13px] text-soft">{a.node_uid}</span> {ALERT_LABEL[a.kind]}
                    </span>
                    <span className="block text-[13px] text-meta">
                      {timeAgo(a.created_at)}
                      {a.acknowledged_at ? " · acknowledged" : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

/** Stable pseudo-random 0..1 from a collar id, so a dot keeps its place inside its zone between renders. */
function spread(id: number, salt: number) {
  const x = Math.sin(id * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * The console's signature: the two fence rings, with every collar as a dot in the zone it is in now.
 * Safe dots sit in the inner ring, warning dots in the band, breaches outside, collars with no fix on the shelf below.
 */
function ZoneRings({ nodes, counts }: { nodes: readonly NodeSummary[]; counts: Record<Zone, number> }) {
  const navigate = useNavigate();
  const W = 360;
  const H = 176;
  const place = (n: NodeSummary): [number, number] => {
    const u = spread(n.id, 1);
    const v = spread(n.id, 2);
    switch (n.zone) {
      case "SAFE":
        return [130 + u * 100, 70 + v * 36];
      case "WARNING": {
        // along the band: top or bottom strip
        const top = v < 0.5;
        return [80 + u * 200, top ? 38 : 136];
      }
      case "BREACH":
        return [u < 0.5 ? 18 + v * 22 : 320 + v * 22, 40 + spread(n.id, 3) * 96];
      default:
        return [70 + u * 220, 166];
    }
  };
  const legend: Zone[] = ["BREACH", "WARNING", "SAFE", "UNKNOWN"];
  return (
    <section aria-labelledby="zones-h" className="w-full max-w-[400px]">
      <h2 id="zones-h" className="sr-only">
        Collars by zone
      </h2>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={legend.map((z) => `${counts[z]} ${ZONE_STYLE[z].label}`).join(", ")}>
        <rect x="56" y="22" width="248" height="130" rx="40" fill="none" stroke="#ec8a3a" strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="5 5" />
        <rect x="104" y="54" width="152" height="66" rx="22" fill="#c4b62a" fillOpacity="0.08" stroke="#c4b62a" strokeOpacity="0.7" strokeWidth="1.5" />
        {nodes.map((n) => {
          const [x, y] = place(n);
          return (
            <circle
              key={n.id}
              cx={x}
              cy={y}
              r={6}
              fill={ZONE_STYLE[n.zone].hex}
              stroke="#141311"
              strokeWidth="2"
              className="cursor-pointer"
              onClick={() => navigate(`/app/nodes/${n.id}`)}
            >
              <title>{`${n.display_name}: ${ZONE_STYLE[n.zone].label}`}</title>
            </circle>
          );
        })}
      </svg>
      <dl className="mt-3 grid grid-cols-4 gap-2">
        {legend.map((z) => (
          <div key={z}>
            <dt className="flex items-center gap-1.5 text-[13px] text-meta">
              <span className={`size-1.5 rounded-full ${ZONE_STYLE[z].dot}`} aria-hidden />
              {ZONE_STYLE[z].label}
            </dt>
            <dd className={`num font-display text-2xl font-semibold ${counts[z] > 0 && z !== "SAFE" && z !== "UNKNOWN" ? ZONE_STYLE[z].badge.split(" ")[1] : "text-fg"}`}>
              {counts[z]}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
