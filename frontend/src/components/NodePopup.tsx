import { Link } from "react-router";
import { battery, coord, timeAgo } from "../lib/format";
import type { NodeSummary } from "../types";
import { ZoneBadge } from "./ui";

/**
 * Map popup content. Everything is rendered as React text, never HTML strings, so a hostile
 * node name cannot inject markup (AUDIT C3: the legacy dashboard used bindPopup(string)).
 */
export function NodePopup({ node }: { node: NodeSummary }) {
  const t = node.latest;
  return (
    <div className="min-w-52 space-y-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-semibold text-white">{node.display_name}</p>
          <p className="font-mono text-xs text-slate-400">{node.node_uid}</p>
        </div>
        <ZoneBadge zone={node.zone} />
      </div>
      {t ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-slate-400">Position</dt>
          <dd className="font-mono">
            {coord(t.lat)}, {coord(t.lon)}
          </dd>
          <dt className="text-slate-400">Fix</dt>
          <dd>
            {t.sats} sats · HDOP {t.hdop.toFixed(1)}
            {!t.fix_ok && <span className="text-amber-300"> (poor)</span>}
          </dd>
          <dt className="text-slate-400">Battery</dt>
          <dd>{battery(t.battery_mv)}</dd>
          <dt className="text-slate-400">Signal</dt>
          <dd>{t.rssi !== null ? `${t.rssi.toFixed(0)} dBm` : "-"}</dd>
          <dt className="text-slate-400">Last seen</dt>
          <dd>{timeAgo(node.last_seen_at)}</dd>
        </dl>
      ) : (
        <p className="text-xs text-slate-400">No position received yet.</p>
      )}
      <Link to={`/app/nodes/${node.id}`} className="inline-block text-xs font-medium text-brand-400 hover:underline">
        Open history →
      </Link>
    </div>
  );
}
