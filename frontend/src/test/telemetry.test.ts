import { describe, expect, it } from "vitest";
import { applyTelemetryEvent, mergeAlerts, mergeTelemetry } from "../lib/telemetry";
import type { Alert, NodeSummary, Telemetry } from "../types";

const fix = (seq: number, lat = 27.6892): Telemetry => ({
  id: seq,
  seq,
  fix_time: new Date(1_767_225_600_000 + seq * 1000).toISOString(),
  recv_time: new Date(1_767_225_600_000 + seq * 1000).toISOString(),
  lat,
  lon: 85.3278,
  hdop: 0.9,
  sats: 9,
  battery_mv: 3900,
  rssi: -90,
  snr: 7,
  reported_zone: "SAFE",
  evaluated_zone: "SAFE",
  fix_ok: true,
});

describe("mergeTelemetry (AUDIT H3: no duplicate points per poll)", () => {
  it("dedupes by seq and keeps order", () => {
    const merged = mergeTelemetry([fix(1), fix(2)], [fix(2), fix(4), fix(3), fix(4)]);
    expect(merged.map((t) => t.seq)).toEqual([1, 2, 3, 4]);
  });

  it("returns the same array when nothing is new (no re-render, no growth)", () => {
    const track = [fix(1), fix(2)];
    expect(mergeTelemetry(track, [fix(1), fix(2)])).toBe(track);
    expect(mergeTelemetry(track, [])).toBe(track);
  });

  it("does not grow when the same snapshot is merged many times", () => {
    let track: readonly Telemetry[] = [];
    for (let i = 0; i < 100; i++) track = mergeTelemetry(track, [fix(1), fix(2), fix(3)]);
    expect(track).toHaveLength(3);
  });

  it("caps the track, keeping the newest points", () => {
    const many = Array.from({ length: 50 }, (_, i) => fix(i));
    const merged = mergeTelemetry([], many, 10);
    expect(merged).toHaveLength(10);
    expect(merged[0]!.seq).toBe(40);
  });
});

const node: NodeSummary = {
  id: 1,
  node_uid: "NODE_1",
  display_name: "Rhino 1",
  species: "Rhino",
  color: "#e11d48",
  geofence_id: 1,
  is_active: true,
  last_seen_at: null,
  zone: "SAFE",
  latest: fix(5),
};

describe("applyTelemetryEvent", () => {
  it("updates the matching node", () => {
    const next = applyTelemetryEvent([node], { node_id: 1, zone: "BREACH", telemetry: fix(6, 27.6884) });
    expect(next[0]!.zone).toBe("BREACH");
    expect(next[0]!.latest!.seq).toBe(6);
  });

  it("ignores stale or duplicate events", () => {
    const nodes = [node];
    expect(applyTelemetryEvent(nodes, { node_id: 1, zone: "BREACH", telemetry: fix(5) })).toBe(nodes);
    expect(applyTelemetryEvent(nodes, { node_id: 1, zone: "BREACH", telemetry: fix(3) })).toBe(nodes);
    expect(applyTelemetryEvent(nodes, { node_id: 9, zone: "BREACH", telemetry: fix(9) })).toBe(nodes);
  });
});

describe("mergeAlerts", () => {
  const alert = (id: number): Alert => ({
    id,
    node_id: 1,
    node_uid: "NODE_1",
    kind: "BREACH",
    zone_from: "SAFE",
    zone_to: "BREACH",
    message: "",
    created_at: new Date().toISOString(),
    acknowledged_at: null,
    acknowledged_by: null,
  });

  it("prepends new alerts once and caps the list", () => {
    let list: readonly Alert[] = [];
    for (const id of [1, 2, 2, 3, 3]) list = mergeAlerts(list, alert(id), 2);
    expect(list.map((a) => a.id)).toEqual([3, 2]);
  });
});
