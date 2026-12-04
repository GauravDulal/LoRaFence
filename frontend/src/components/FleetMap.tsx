import { useEffect, useMemo, useRef } from "react";
import { CircleMarker, MapContainer, Polygon, Polyline, Popup, TileLayer, Tooltip, useMap } from "react-leaflet";
import { computeBounds, DEFAULT_CENTER, type Bounds } from "../lib/geo";
import { ZONE_STYLE } from "../lib/format";
import type { Geofence, LatLon, NodeSummary, Telemetry } from "../types";
import { NodePopup } from "./NodePopup";

function FitBounds({ bounds, fitKey }: { bounds: Bounds | null; fitKey: string }) {
  const map = useMap();
  const fitted = useRef<string | null>(null);
  useEffect(() => {
    // Fit once per data set (AUDIT H2), then leave the user's pan/zoom alone.
    if (!bounds || fitted.current === fitKey) return;
    map.fitBounds(bounds, { padding: [32, 32], maxZoom: 18 });
    fitted.current = fitKey;
  }, [map, bounds, fitKey]);
  return null;
}

export interface FleetMapProps {
  nodes: readonly NodeSummary[];
  fences: readonly Geofence[];
  tracks?: Readonly<Record<number, readonly Telemetry[]>>;
  className?: string;
  /** Change to force a re-fit (e.g. when a different node is opened). */
  fitKey?: string;
}

export function FleetMap({ nodes, fences, tracks = {}, className = "h-full", fitKey = "fleet" }: FleetMapProps) {
  const bounds = useMemo(() => {
    const pts: LatLon[] = [];
    for (const n of nodes) if (n.latest) pts.push([n.latest.lat, n.latest.lon]);
    for (const f of fences) pts.push(...f.outer_ring);
    for (const track of Object.values(tracks)) for (const t of track) pts.push([t.lat, t.lon]);
    return computeBounds(pts);
  }, [nodes, fences, tracks]);
  const readyKey = bounds ? fitKey : "empty";

  return (
    <MapContainer center={DEFAULT_CENTER} zoom={16} className={className} scrollWheelZoom aria-label="Map of collars and geofences">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        className="dark-tiles"
        maxZoom={19}
      />
      <FitBounds bounds={bounds} fitKey={readyKey} />
      {fences.map((f) => (
        <Polygon key={`o${f.id}`} positions={f.outer_ring} pathOptions={{ color: "#ff6b2c", weight: 2, dashArray: "6 6", fillColor: "#ff6b2c", fillOpacity: 0.05 }}>
          <Tooltip sticky>{`${f.name}: warning band`}</Tooltip>
        </Polygon>
      ))}
      {fences.map((f) => (
        <Polygon key={`i${f.id}`} positions={f.inner_ring} pathOptions={{ color: "#7ddc8f", weight: 2, fillColor: "#7ddc8f", fillOpacity: 0.1 }}>
          <Tooltip sticky>{`${f.name}: safe zone`}</Tooltip>
        </Polygon>
      ))}
      {Object.entries(tracks).map(([id, track]) => {
        const node = nodes.find((n) => n.id === Number(id));
        return track.length > 1 ? (
          <Polyline key={`t${id}`} positions={track.map((t) => [t.lat, t.lon] as LatLon)} pathOptions={{ color: node?.color ?? "#ebe5d5", weight: 3, opacity: 0.8 }} />
        ) : null;
      })}
      {nodes.map((n) =>
        n.latest ? (
          <CircleMarker
            key={n.id}
            center={[n.latest.lat, n.latest.lon]}
            radius={9}
            pathOptions={{ color: "#102a1d", weight: 3, fillColor: ZONE_STYLE[n.zone].hex, fillOpacity: 1 }}
          >
            <Tooltip direction="top" offset={[0, -8]}>
              {n.display_name}
            </Tooltip>
            <Popup>
              <NodePopup node={n} />
            </Popup>
          </CircleMarker>
        ) : null,
      )}
    </MapContainer>
  );
}
