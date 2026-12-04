// Mirrors backend/app/schemas.py. Keep in sync when the API changes.

export type Role = "viewer" | "operator" | "admin";
export type Zone = "SAFE" | "WARNING" | "BREACH" | "UNKNOWN";
export type AlertKind = "BREACH" | "WARNING" | "RETURNED" | "OFFLINE" | "ZONE_MISMATCH";
export type LatLon = [number, number];

export interface User {
  id: number;
  email: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  user: User;
}

export interface Telemetry {
  id: number;
  seq: number;
  fix_time: string;
  recv_time: string;
  lat: number;
  lon: number;
  hdop: number;
  sats: number;
  battery_mv: number;
  rssi: number | null;
  snr: number | null;
  reported_zone: Zone;
  evaluated_zone: Zone;
  fix_ok: boolean;
}

export interface NodeSummary {
  id: number;
  node_uid: string;
  display_name: string;
  species: string;
  color: string;
  geofence_id: number | null;
  is_active: boolean;
  last_seen_at: string | null;
  zone: Zone;
  latest: Telemetry | null;
}

export interface NodeWithKey {
  node: NodeSummary;
  hmac_key_hex: string;
}

export interface Geofence {
  id: number;
  name: string;
  description: string;
  inner_ring: LatLon[];
  outer_ring: LatLon[];
  margin_m: number;
  version: number;
  updated_at: string;
  clearance_m: number;
}

export interface GeofenceInput {
  name: string;
  description: string;
  inner_ring: LatLon[];
  outer_ring?: LatLon[] | null;
  margin_m: number;
}

export interface GeofenceValidation {
  valid: boolean;
  errors: string[];
  outer_ring: LatLon[] | null;
  clearance_m: number | null;
}

export interface Alert {
  id: number;
  node_id: number;
  node_uid: string;
  kind: AlertKind;
  zone_from: Zone | null;
  zone_to: Zone | null;
  message: string;
  created_at: string;
  acknowledged_at: string | null;
  acknowledged_by: number | null;
}

export interface Gateway {
  id: number;
  name: string;
  api_key_prefix: string;
  is_active: boolean;
  created_at: string;
  last_seen_at: string | null;
}

export interface GatewayWithKey extends Gateway {
  api_key: string;
}

export type StreamEvent =
  | { type: "ready" }
  | { type: "ping" }
  | { type: "telemetry"; node_id: number; node_uid: string; zone: Zone; telemetry: Telemetry }
  | { type: "alert"; alert: Alert };
