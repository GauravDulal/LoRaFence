import type { Alert, NodeSummary, Telemetry, Zone } from "../types";

export const MAX_TRACK_POINTS = 2000;

/**
 * Merge incoming telemetry into a track: de-duplicated by seq, sorted ascending, capped.
 * AUDIT H3: the legacy dashboard appended the same position every poll, so tracks, lists and
 * listeners grew without bound. Returns the same array instance when nothing changed (cheap re-render).
 */
export function mergeTelemetry(
  track: readonly Telemetry[],
  incoming: readonly Telemetry[],
  cap = MAX_TRACK_POINTS,
): readonly Telemetry[] {
  if (incoming.length === 0) return track;
  const bySeq = new Map<number, Telemetry>();
  for (const t of track) bySeq.set(t.seq, t);
  let added = false;
  for (const t of incoming) {
    if (!bySeq.has(t.seq)) {
      bySeq.set(t.seq, t);
      added = true;
    }
  }
  if (!added) return track;
  const merged = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
  return merged.length > cap ? merged.slice(merged.length - cap) : merged;
}

/** Apply a live telemetry event to the node list without duplicating or regressing state. */
export function applyTelemetryEvent(
  nodes: readonly NodeSummary[],
  ev: { node_id: number; zone: Zone; telemetry: Telemetry },
): readonly NodeSummary[] {
  let changed = false;
  const next = nodes.map((n) => {
    if (n.id !== ev.node_id) return n;
    if (n.latest && n.latest.seq >= ev.telemetry.seq) return n; // stale or duplicate
    changed = true;
    return { ...n, zone: ev.zone, latest: ev.telemetry, last_seen_at: ev.telemetry.recv_time };
  });
  return changed ? next : nodes;
}

/** Prepend a live alert, de-duplicated by id, newest first, capped. */
export function mergeAlerts(alerts: readonly Alert[], incoming: Alert, cap = 200): readonly Alert[] {
  if (alerts.some((a) => a.id === incoming.id)) return alerts;
  return [incoming, ...alerts].slice(0, cap);
}
