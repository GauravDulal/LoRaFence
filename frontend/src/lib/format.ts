import type { AlertKind, Zone } from "../types";

export const ZONE_STYLE: Record<Zone, { label: string; badge: string; dot: string; hex: string }> = {
  SAFE: { label: "Safe", badge: "bg-safe/14 text-safe", dot: "bg-safe", hex: "#c4b62a" },
  WARNING: { label: "Warning", badge: "bg-warn/14 text-warn", dot: "bg-warn", hex: "#ec8a3a" },
  BREACH: { label: "Breach", badge: "bg-breach/15 text-breach", dot: "bg-breach", hex: "#ef5350" },
  UNKNOWN: { label: "No fix", badge: "bg-nofix/16 text-soft", dot: "bg-nofix", hex: "#8d8c85" },
};

export const ALERT_LABEL: Record<AlertKind, string> = {
  BREACH: "Left the outer zone",
  WARNING: "Entered the warning band",
  RETURNED: "Back inside the safe zone",
  OFFLINE: "Collar went silent",
  ZONE_MISMATCH: "Collar and server disagree",
};

export const ALERT_TONE: Record<AlertKind, Zone> = {
  BREACH: "BREACH",
  WARNING: "WARNING",
  RETURNED: "SAFE",
  OFFLINE: "UNKNOWN",
  ZONE_MISMATCH: "WARNING",
};

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const secs = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(secs);
  if (abs < 45) return "just now";
  if (abs < 3600) return rtf.format(Math.round(secs / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(secs / 3600), "hour");
  return rtf.format(Math.round(secs / 86400), "day");
}

export function dateTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" }) : "–";
}

export function battery(mv: number): string {
  // Single-cell Li-ion: ~3.3 V empty, ~4.2 V full.
  const pct = Math.round(Math.min(100, Math.max(0, ((mv - 3300) / 900) * 100)));
  return `${pct}% (${(mv / 1000).toFixed(2)} V)`;
}

export function coord(n: number): string {
  return n.toFixed(6);
}
