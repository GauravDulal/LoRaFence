import { Link } from "react-router";
import { battery, coord, timeAgo } from "../lib/format";
import type { NodeSummary } from "../types";
import { Dash, ZoneBadge } from "./ui";

/**
 * Map popup content. Everything is rendered as React text, never HTML strings, so a hostile
 * node name cannot inject markup (AUDIT C3: the legacy dashboard used bindPopup(string)).
 */
export function NodePopup({ node }: { node: NodeSummary }) {
  const t = node.latest;
  return (
    <div className="min-w-56 space-y-2.5 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-fg">{node.display_name}</p>
          <p className="font-mono text-[13px] text-meta">{node.node_uid}</p>
        </div>
        <ZoneBadge zone={node.zone} />
      </div>
      {t ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
          <dt className="text-meta">Position</dt>
          <dd className="num">
            {coord(t.lat)}, {coord(t.lon)}
          </dd>
          <dt className="text-meta">Fix</dt>
          <dd className="num">
            {t.sats} sats · HDOP {t.hdop.toFixed(1)}
            {!t.fix_ok && <span className="text-warn"> (poor)</span>}
          </dd>
          <dt className="text-meta">Battery</dt>
          <dd className="num">{battery(t.battery_mv)}</dd>
          <dt className="text-meta">Signal</dt>
          <dd className="num">{t.rssi !== null ? `${t.rssi.toFixed(0)} dBm` : <Dash />}</dd>
          <dt className="text-meta">Last seen</dt>
          <dd>{timeAgo(node.last_seen_at)}</dd>
        </dl>
      ) : (
        <p className="text-[13px] text-soft">No position received yet.</p>
      )}
      <Link to={`/app/nodes/${node.id}`} className="inline-block text-[13px] font-medium text-fg underline decoration-line underline-offset-4 hover:decoration-soft">
        Open history →
      </Link>
    </div>
  );
}
