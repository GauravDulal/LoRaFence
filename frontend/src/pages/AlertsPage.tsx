import { useCallback, useState } from "react";
import { Link } from "react-router";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { EmptyState, ErrorBanner, PageHeader, Spinner, ZoneBadge } from "../components/ui";
import { useLoad } from "../hooks";
import { ALERT_LABEL, ALERT_TONE, dateTime, timeAgo } from "../lib/format";
import { mergeAlerts } from "../lib/telemetry";
import { useStream } from "../stream";
import type { Alert, AlertKind, StreamEvent } from "../types";

const KINDS: AlertKind[] = ["BREACH", "WARNING", "RETURNED", "OFFLINE", "ZONE_MISMATCH"];

export function AlertsPage() {
  const { can } = useAuth();
  const [kind, setKind] = useState<AlertKind | "">("");
  const [openOnly, setOpenOnly] = useState(false);
  const alerts = useLoad<readonly Alert[]>(() => api.alerts({ kind, unacknowledged: openOnly || undefined, limit: 500 }), [kind, openOnly]);
  const [error, setError] = useState<string | null>(null);

  const onEvent = useCallback(
    (ev: StreamEvent) => {
      if (ev.type === "alert" && (!kind || ev.alert.kind === kind)) alerts.setData((cur) => mergeAlerts(cur ?? [], ev.alert, 500));
    },
    [kind, alerts.setData],
  );
  useStream(onEvent);

  async function ack(a: Alert) {
    try {
      const updated = await api.ackAlert(a.id);
      alerts.setData((cur) => (openOnly ? cur?.filter((x) => x.id !== a.id) : cur?.map((x) => (x.id === a.id ? { ...updated, node_uid: x.node_uid } : x))));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const list = alerts.data ?? [];
  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6">
      <PageHeader
        title="Alerts"
        subtitle="Raised by the server only after several consistent, good-quality GPS fixes."
        actions={
          <>
            <label className="sr-only" htmlFor="kind">
              Alert type
            </label>
            <select id="kind" className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value as AlertKind | "")}>
              <option value="">All types</option>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {ALERT_LABEL[k]}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
              Unacknowledged only
            </label>
          </>
        }
      />
      {(error ?? alerts.error) && <div className="mb-4"><ErrorBanner message={(error ?? alerts.error)!} onRetry={alerts.reload} /></div>}
      {alerts.loading && !alerts.data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState title="No alerts">Nothing matches these filters.</EmptyState>
      ) : (
        <ul className="card divide-y divide-white/5">
          {list.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <ZoneBadge zone={ALERT_TONE[a.kind]} />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-slate-100">
                  <Link to={`/app/nodes/${a.node_id}`} className="font-mono text-xs text-brand-400 hover:underline">
                    {a.node_uid}
                  </Link>{" "}
                  {ALERT_LABEL[a.kind]}
                </p>
                <p className="text-xs text-slate-500" title={dateTime(a.created_at)}>
                  {timeAgo(a.created_at)}
                  {a.message ? ` · ${a.message}` : ""}
                </p>
              </div>
              {a.acknowledged_at ? (
                <span className="text-xs text-slate-500">Acknowledged {timeAgo(a.acknowledged_at)}</span>
              ) : (
                can("operator") && (
                  <button type="button" className="btn-ghost py-1 text-xs" onClick={() => void ack(a)}>
                    Acknowledge
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
