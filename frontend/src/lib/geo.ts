import type { LatLon } from "../types";

export type Bounds = [LatLon, LatLon]; // [south-west, north-east]

/** Kathmandu (the original demo site) when there is nothing to frame yet. */
export const DEFAULT_CENTER: LatLon = [27.6892, 85.3278];

const valid = (p: readonly number[]): p is LatLon =>
  p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]!) <= 90 && Math.abs(p[1]!) <= 180;

/**
 * Bounds that frame every node position and fence ring (AUDIT H2: the legacy map opened at [0,0]
 * and never moved). Invalid points are ignored. A single point is padded so the map can zoom to it.
 * Returns null when there is nothing to show.
 */
export function computeBounds(points: readonly (readonly number[])[], padDeg = 0.0005): Bounds | null {
  const good = points.filter(valid);
  if (good.length === 0) return null;
  let s = 90, w = 180, n = -90, e = -180;
  for (const [lat, lon] of good) {
    s = Math.min(s, lat);
    n = Math.max(n, lat);
    w = Math.min(w, lon);
    e = Math.max(e, lon);
  }
  if (n - s < padDeg) {
    s -= padDeg;
    n += padDeg;
  }
  if (e - w < padDeg) {
    w -= padDeg;
    e += padDeg;
  }
  return [
    [s, w],
    [n, e],
  ];
}

/** Parse "lat, lon" lines (one vertex per line) for the geofence form. Throws with a readable message. */
export function parseRing(text: string): LatLon[] {
  const ring: LatLon[] = [];
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((line, i) => {
      const parts = line.split(/[\s,;]+/).filter(Boolean).map(Number);
      if (parts.length !== 2 || !valid(parts)) throw new Error(`Line ${i + 1}: expected "latitude, longitude"`);
      ring.push([parts[0]!, parts[1]!]);
    });
  if (ring.length < 3) throw new Error("A zone needs at least 3 vertices");
  if (ring.length > 64) throw new Error("A zone can have at most 64 vertices");
  return ring;
}

export function formatRing(ring: readonly LatLon[]): string {
  return ring.map(([lat, lon]) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`).join("\n");
}
