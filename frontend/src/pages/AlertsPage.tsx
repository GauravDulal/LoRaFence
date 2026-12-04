import { useCallback, useState } from "react";
import { Link } from "react-router";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { Column } from "../components/AppLayout";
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
  const tabs = [
    { label: "All alerts", open: false },
    { label: "Open", open: true },
  ];
  return (
    <Column>
      <PageHeader title="Alerts" subtitle="Raised by the server only after several consistent, good-quality GPS fixes." />

      <div role="tablist" aria-label="Alert state" className="flex gap-6 border-b border-line">
        {tabs.map((t) => (
          <button
            key={t.label}
            type="button"
            role="tab"
            aria-selected={openOnly === t.open}
            onClick={() => setOpenOnly(t.open)}
            className={`-mb-px border-b-2 pb-2.5 text-[15px] font-semibold transition-colors ${openOnly === t.open ? "border-fg text-fg" : "border-transparent text-soft hover:text-fg"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-soft">
          <span className="sr-only sm:not-sr-only">Type</span>
          <select id="kind" className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value as AlertKind | "")}>
            <option value="">All types</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {ALERT_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm text-soft">
          <span className="num text-fg">{list.length}</span> {list.length === 1 ? "alert" : "alerts"}
          {list.length >= 500 ? " (latest 500)" : ""}
        </p>
      </div>

      {(error ?? alerts.error) && (
        <div className="mb-4">
          <ErrorBanner message={(error ?? alerts.error)!} onRetry={alerts.reload} />
        </div>
      )}
      {alerts.loading && !alerts.data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState title={openOnly ? "No open alerts" : "No alerts"}>{openOnly ? "Every alert has been acknowledged." : "Nothing matches these filters."}</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr>
                <th scope="col" className="th-cell">Kind</th>
                <th scope="col" className="th-cell">Collar</th>
                <th scope="col" className="th-cell">What happened</th>
                <th scope="col" className="th-cell">When</th>
                <th scope="col" className="th-cell text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {list.map((a) => (
                <tr key={a.id}>
                  <td className="td-cell">
                    <ZoneBadge zone={ALERT_TONE[a.kind]} />
                  </td>
                  <td className="td-cell">
                    <Link to={`/app/nodes/${a.node_id}`} className="font-mono text-[13px] text-fg underline decoration-line underline-offset-4 hover:decoration-soft">
                      {a.node_uid}
                    </Link>
                  </td>
                  <td className="td-cell">
                    <span className="text-fg">{ALERT_LABEL[a.kind]}</span>
                    {a.message && <span className="block text-[13px] text-meta">{a.message}</span>}
                  </td>
                  <td className="td-cell whitespace-nowrap text-soft" title={dateTime(a.created_at)}>
                    {timeAgo(a.created_at)}
                  </td>
                  <td className="td-cell text-right whitespace-nowrap">
                    {a.acknowledged_at ? (
                      <span className="text-[13px] text-meta">Acknowledged {timeAgo(a.acknowledged_at)}</span>
                    ) : can("operator") ? (
                      <button type="button" className="btn-ghost btn-sm" onClick={() => void ack(a)}>
                        Acknowledge
                      </button>
                    ) : (
                      <span className="text-[13px] text-warn">Open</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Column>
  );
}
