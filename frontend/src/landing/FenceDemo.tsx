import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Zone } from "../types";

// The field is drawn at 3 px per metre. The rings mirror a real fence: a safe zone, a 20 m warning
// band around it, and the engine's rules (3 consecutive good fixes to change zone, 5 m of extra room
// before the collar calls the animal safer again). Same rules as backend/app/core/engine.py.
const PX_PER_M = 3;
const VIEW = { w: 640, h: 420 };
const INNER = { x: 170, y: 120, w: 300, h: 180, r: 54 };
const BAND_M = 20;
const OUTER = { x: INNER.x - BAND_M * PX_PER_M, y: INNER.y - BAND_M * PX_PER_M, w: INNER.w + 2 * BAND_M * PX_PER_M, h: INNER.h + 2 * BAND_M * PX_PER_M, r: INNER.r + BAND_M * PX_PER_M };
const DWELL = 3;
const RELEASE_M = 5;
const FIX_MS = 650;
const RANK: Record<Zone, number> = { SAFE: 0, WARNING: 1, BREACH: 2, UNKNOWN: 3 };

/** Signed distance in metres from a rounded rectangle (negative inside). */
function sdf(px: number, py: number, b: typeof INNER) {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const qx = Math.abs(px - cx) - (b.w / 2 - b.r);
  const qy = Math.abs(py - cy) - (b.h / 2 - b.r);
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  return (out + Math.min(Math.max(qx, qy), 0) - b.r) / PX_PER_M;
}

/** The zone a single fix points at, with the release margin applied when moving toward safety. */
function rawZone(x: number, y: number, current: Zone): Zone {
  const dIn = sdf(x, y, INNER);
  const dOut = sdf(x, y, OUTER);
  const zone: Zone = dIn <= 0 ? "SAFE" : dOut <= 0 ? "WARNING" : "BREACH";
  if (current !== "UNKNOWN" && RANK[zone] < RANK[current]) {
    // hysteresis: the animal must be RELEASE_M inside the safer ring before it counts
    const need = zone === "SAFE" ? dIn : dOut;
    if (need > -RELEASE_M) return current;
  }
  return zone;
}

const RESPONSE: Record<Zone, { collar: string; console: string }> = {
  SAFE: { collar: "Silent", console: "No alert" },
  WARNING: { collar: "One buzzer sounds", console: "Warning alert raised" },
  BREACH: { collar: "Both buzzers sound", console: "Breach alert, rangers called" },
  UNKNOWN: { collar: "Waiting for a fix", console: "No fix yet" },
};

const ZONE_NAME: Record<Zone, string> = { SAFE: "Safe zone", WARNING: "Warning band", BREACH: "Past the fence", UNKNOWN: "No fix" };

export function FenceDemo() {
  const svg = useRef<SVGSVGElement>(null);
  const [pos, setPos] = useState({ x: 320, y: 210 });
  const posRef = useRef(pos);
  posRef.current = pos;
  const [zone, setZone] = useState<Zone>("SAFE");
  const [pending, setPending] = useState<{ zone: Zone; n: number } | null>(null);
  const [trail, setTrail] = useState<{ x: number; y: number; id: number }[]>([]);
  const dragging = useRef(false);

  // one GPS fix every FIX_MS: the dwell counter decides when the zone really changes
  useEffect(() => {
    let id = 0;
    let current: Zone = "SAFE";
    let wait: { zone: Zone; n: number } | null = null;
    const t = window.setInterval(() => {
      const { x, y } = posRef.current;
      id += 1;
      setTrail((tr) => [...tr.slice(-11), { x, y, id }]);
      const z = rawZone(x, y, current);
      if (z === current) wait = null;
      else {
        const n = wait && wait.zone === z ? wait.n + 1 : 1;
        if (n >= DWELL) {
          current = z;
          wait = null;
        } else wait = { zone: z, n };
      }
      setZone(current);
      setPending(wait);
    }, FIX_MS);
    return () => window.clearInterval(t);
  }, []);

  function toField(e: PointerEvent) {
    const el = svg.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * VIEW.w;
    const y = ((e.clientY - r.top) / r.height) * VIEW.h;
    setPos({ x: Math.min(VIEW.w - 12, Math.max(12, x)), y: Math.min(VIEW.h - 12, Math.max(12, y)) });
  }

  function onKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 30 : 10;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = d[e.key];
    if (!m) return;
    e.preventDefault();
    setPos((p) => ({ x: Math.min(VIEW.w - 12, Math.max(12, p.x + m[0])), y: Math.min(VIEW.h - 12, Math.max(12, p.y + m[1])) }));
  }

  const res = RESPONSE[zone];
  return (
    <div className="fence-demo" data-zone={zone}>
      <svg
        ref={svg}
        viewBox={`0 0 ${VIEW.w} ${VIEW.h}`}
        className="fence-field"
        role="application"
        aria-label="Fence field. Drag the animal, or focus it and use the arrow keys."
        onPointerDown={(e) => {
          dragging.current = true;
          (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
          toField(e);
        }}
        onPointerMove={(e) => dragging.current && toField(e)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <rect className="f-breach" x="0" y="0" width={VIEW.w} height={VIEW.h} />
        <rect className="f-band" x={OUTER.x} y={OUTER.y} width={OUTER.w} height={OUTER.h} rx={OUTER.r} />
        <rect className="f-safe" x={INNER.x} y={INNER.y} width={INNER.w} height={INNER.h} rx={INNER.r} />
        <text className="f-label" x={INNER.x + INNER.w / 2} y={INNER.y + 30} textAnchor="middle">
          Safe zone
        </text>
        <text className="f-label" x={OUTER.x + OUTER.w / 2} y={OUTER.y + 24} textAnchor="middle">
          Warning band · 20 m
        </text>
        <text className="f-label" x={VIEW.w / 2} y={VIEW.h - 18} textAnchor="middle">
          Farms and villages
        </text>
        {trail.map((t, i) => (
          <circle key={t.id} className="f-fix" cx={t.x} cy={t.y} r={4} style={{ opacity: (i + 1) / trail.length / 1.6 }} />
        ))}
        <g transform={`translate(${pos.x} ${pos.y})`} className="f-animal" tabIndex={0} role="slider" aria-label="Animal position" aria-valuetext={ZONE_NAME[zone]} onKeyDown={onKey}>
          <circle r="22" className="f-halo" />
          <circle r="11" className="f-dot" />
        </g>
      </svg>

      <dl className="fence-readout" aria-live="polite">
        <div>
          <dt>Zone</dt>
          <dd className="zone-name">{ZONE_NAME[zone]}</dd>
        </div>
        <div>
          <dt>Collar</dt>
          <dd>{res.collar}</dd>
        </div>
        <div>
          <dt>Console</dt>
          <dd>{res.console}</dd>
        </div>
        <div>
          <dt>Fixes toward {pending ? ZONE_NAME[pending.zone].toLowerCase() : "a change"}</dt>
          <dd className="pips">
            {Array.from({ length: DWELL }, (_, i) => (
              <span key={i} data-on={pending && i < pending.n ? "1" : undefined} />
            ))}
            <b className="pips-n">
              {pending?.n ?? 0} of {DWELL}
            </b>
          </dd>
        </div>
      </dl>
    </div>
  );
}
