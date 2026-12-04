// A procedural model of the LoRaFence collar, matched to the product photographs: a sage-grey ABS case
// with a four-screw lid, one SMA bulkhead and a stub antenna on the end, a black nylon strap with a
// side-release buckle; inside, a Heltec LoRa32 (ESP32 + SX127x + OLED, spring antenna), a ceramic-patch
// GPS, two buzzers, an IMU breakout, a green perfboard carrier and a single-cell LiPo.
// Units: 1 = 50 mm. The case lies flat, opening to +Y, long axis along X, antenna end at -X.
import * as THREE from "three";

export const L = 2.4; // 120 mm
export const W = 1.2; // 60 mm
export const H_BASE = 0.56;
export const LID_T = 0.14;
const R = 0.16;
const WALL = 0.08;

// ------------------------------------------------------------------ helpers ---

function rr<T extends THREE.Path>(w: number, d: number, r: number, path: T): T {
  const x = -w / 2;
  const y = -d / 2;
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x + w, y + d - r);
  path.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false);
  path.lineTo(x + r, y + d);
  path.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(x, y + r);
  path.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

/** Extrude a shape drawn in the XZ plane upward along +Y from y = 0 (shape y maps to -Z). */
function up(shape: THREE.Shape, depth: number, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    curveSegments: 16,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
  });
  g.rotateX(-Math.PI / 2);
  if (bevel > 0) g.translate(0, bevel, 0);
  return g;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; // taste-skill-ignore: WebGL shadow
  m.receiveShadow = true; // taste-skill-ignore: WebGL shadow
  return m;
}

/** A box resting on y (its bottom at y). */
function box(w: number, h: number, d: number, mat: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0) {
  return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z);
}

/** Box faces are +x, -x, +y, -y, +z, -z: a printed top on an edge-coloured board. */
const topOnly = (edge: THREE.Material, top: THREE.Material) => [edge, edge, top, edge, edge, edge];

// ----------------------------------------------------------------- textures ---

function grain() {
  return canvasTexture(
    256,
    256,
    (g, w, h) => {
      const rand = rng(7);
      const img = g.createImageData(w, h);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = 120 + rand() * 26;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    },
    false,
  );
}

function perfboard() {
  return canvasTexture(1024, 480, (g, w, h) => {
    g.fillStyle = "#1c7a45";
    g.fillRect(0, 0, w, h);
    const step = 24;
    for (let y = step; y < h - step / 2; y += step) {
      for (let x = step; x < w - step / 2; x += step) {
        g.fillStyle = "#c9c2b0";
        g.beginPath();
        g.arc(x, y, 7, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#0f2a18";
        g.beginPath();
        g.arc(x, y, 3, 0, Math.PI * 2);
        g.fill();
      }
    }
    const rand = rng(3);
    g.fillStyle = "#e4e4e0";
    for (let i = 0; i < 46; i++) {
      const x = step * (1 + Math.floor(rand() * 40));
      const y = step * (1 + Math.floor(rand() * 18));
      g.beginPath();
      g.arc(x, y, 8, 0, Math.PI * 2);
      g.fill();
    }
  });
}

function heltecTop() {
  return canvasTexture(1024, 512, (g, w, h) => {
    g.fillStyle = "#ecebe6";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 18; i++) {
      for (const y of [34, h - 34]) {
        g.fillStyle = "#c7a24a";
        g.beginPath();
        g.arc(60 + i * 52, y, 15, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#2a2926";
        g.beginPath();
        g.arc(60 + i * 52, y, 7, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = "#2a2926";
    g.font = "600 30px Arial, sans-serif";
    g.fillText("LoRa32", 760, 300);
    g.fillRect(820, 120, 90, 60);
  });
}

function oled() {
  return canvasTexture(512, 256, (g, w, h) => {
    g.fillStyle = "#05070a";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#7fe3ff";
    g.font = "600 40px Arial, sans-serif";
    g.fillText("NODE_1", 34, 70);
    g.fillText("SAFE", 34, 130);
    g.font = "500 30px Arial, sans-serif";
    g.fillText("27.68930 85.32780", 34, 196);
  });
}

function gpsPcb() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#1e3f97";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#c8c6be";
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.arc(28 + i * 22, h - 22, 7, 0, Math.PI * 2);
      g.fill();
    }
    for (const x of [22, w - 22]) {
      g.beginPath();
      g.arc(x, 22, 12, 0, Math.PI * 2);
      g.fill();
    }
  });
}

// ---------------------------------------------------------------- materials ---

export function makeMaterials() {
  const bump = grain();
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3, 3);
  const plastic = (color: string, rough = 0.62) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, bumpMap: bump, bumpScale: 0.6 });
  return {
    caseMat: plastic("#d6cdb6", 0.58),
    caseInner: plastic("#b3aa94", 0.7),
    strap: new THREE.MeshStandardMaterial({ color: "#1b1b1a", roughness: 0.95, bumpMap: bump, bumpScale: 2.2 }),
    buckle: new THREE.MeshStandardMaterial({ color: "#121212", roughness: 0.5 }),
    steel: new THREE.MeshStandardMaterial({ color: "#c9cbcc", roughness: 0.28, metalness: 1 }),
    brass: new THREE.MeshStandardMaterial({ color: "#d2a646", roughness: 0.3, metalness: 1 }),
    rubber: new THREE.MeshStandardMaterial({ color: "#151515", roughness: 0.72 }),
    perf: new THREE.MeshStandardMaterial({ map: perfboard(), roughness: 0.55 }),
    pcbEdge: new THREE.MeshStandardMaterial({ color: "#1a6b3c", roughness: 0.6 }),
    heltec: new THREE.MeshStandardMaterial({ map: heltecTop(), roughness: 0.5 }),
    white: new THREE.MeshStandardMaterial({ color: "#ecebe6", roughness: 0.5 }),
    oled: new THREE.MeshStandardMaterial({ color: "#000000", emissive: "#ffffff", emissiveMap: oled(), emissiveIntensity: 0.9, roughness: 0.2 }),
    blueChip: new THREE.MeshStandardMaterial({ color: "#2d6fd6", roughness: 0.4 }),
    gpsPcb: new THREE.MeshStandardMaterial({ map: gpsPcb(), roughness: 0.5 }),
    ceramic: new THREE.MeshStandardMaterial({ color: "#dcc0a2", roughness: 0.75 }),
    buzzer: new THREE.MeshStandardMaterial({ color: "#161616", roughness: 0.55 }),
    imu: new THREE.MeshStandardMaterial({ color: "#26338a", roughness: 0.5 }),
    lipo: new THREE.MeshStandardMaterial({ color: "#c9c9c6", roughness: 0.32, metalness: 0.75 }),
    kapton: new THREE.MeshStandardMaterial({ color: "#d9a21b", roughness: 0.35, transparent: true, opacity: 0.92 }),
    pins: new THREE.MeshStandardMaterial({ color: "#1c1c1c", roughness: 0.6 }),
    led: new THREE.MeshStandardMaterial({ color: "#5a3a10", emissive: "#ffae3d", emissiveIntensity: 0.2, roughness: 0.3 }),
  };
}

export type Materials = ReturnType<typeof makeMaterials>;

// --------------------------------------------------------------- perfboard ---

/**
 * The carrier board, its four corners cut away in arcs around the case's screw posts (a plain
 * rectangle would run straight through them). Top and bottom get the perfboard texture, mapped
 * the way a box's top face is; the edges get the PCB edge colour.
 */
function perfboardGeometry(w: number, d: number, t: number) {
  const hx = w / 2;
  const hy = d / 2;
  const clearance = 0.13; // post radius is 0.095
  const [px, py] = corners(0.2)[3]!; // posts sit at (±px, ±py)
  const dy = Math.sqrt(clearance ** 2 - (hx - px) ** 2); // where the cut meets the short edge
  const dx = Math.sqrt(clearance ** 2 - (hy - py) ** 2); // where it meets the long edge
  const shape = new THREE.Shape();
  // counter-clockwise from the bottom edge; each corner is a clockwise (concave) arc round its post
  const corner = (sx: number, sy: number, horizontalFirst: boolean) => {
    const cx = sx * px;
    const cy = sy * py;
    const onLong: [number, number] = [cx - sx * dx, sy * hy];
    const onShort: [number, number] = [sx * hx, cy - sy * dy];
    const [a, b] = horizontalFirst ? [onLong, onShort] : [onShort, onLong];
    shape.lineTo(a[0], a[1]);
    shape.absarc(cx, cy, clearance, Math.atan2(a[1] - cy, a[0] - cx), Math.atan2(b[1] - cy, b[0] - cx), true);
  };
  shape.moveTo(0, -hy);
  corner(1, -1, true);
  corner(1, 1, false);
  corner(-1, 1, true);
  corner(-1, -1, false);
  shape.lineTo(0, -hy);
  const g = up(shape, t);
  const pos = g.getAttribute("position");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + hx) / w, (hy - pos.getZ(i)) / d);
  uv.needsUpdate = true;
  return g;
}

// ------------------------------------------------------------------- strap ---

/** A flat ribbon round part of an ellipse in the XZ plane: the strap stands on its edge, as on the table in the photo. */
function strapGeometry(a: number, b: number, cz: number, width: number, thick: number, from: number, to: number) {
  const N = 160;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = from + ((to - from) * i) / N;
    const x = a * Math.cos(t);
    const z = cz + b * Math.sin(t);
    const nx0 = Math.cos(t) / a;
    const nz0 = Math.sin(t) / b;
    const n = Math.hypot(nx0, nz0);
    const ox = (nx0 / n) * (thick / 2);
    const oz = (nz0 / n) * (thick / 2);
    // outer bottom, outer top, inner bottom, inner top
    pos.push(x + ox, 0.02, z + oz, x + ox, 0.02 + width, z + oz, x - ox, 0.02, z - oz, x - ox, 0.02 + width, z - oz);
  }
  for (let i = 0; i < N; i++) {
    const a0 = i * 4;
    const b0 = (i + 1) * 4;
    const quad = (p: number, q: number) => idx.push(a0 + p, b0 + p, a0 + q, a0 + q, b0 + p, b0 + q);
    quad(0, 1);
    quad(3, 2);
    quad(1, 3);
    quad(2, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// -------------------------------------------------------------------- build ---

export interface Collar {
  root: THREE.Group;
  base: THREE.Group;
  lid: THREE.Group;
  screws: THREE.Group[];
  radio: THREE.Group;
  gps: THREE.Group;
  buzzers: THREE.Group;
  perf: THREE.Group;
  battery: THREE.Group;
  strap: THREE.Group;
  led: THREE.MeshStandardMaterial;
}

function corners(inset: number): [number, number][] {
  const x = L / 2 - inset;
  const z = W / 2 - inset;
  return [
    [-x, -z],
    [x, -z],
    [-x, z],
    [x, z],
  ];
}

export function buildCollar(M: Materials): Collar {
  const root = new THREE.Group();

  // --- base: an open tray with rounded corners and a floor --------------------------------
  const base = new THREE.Group();
  const outer = rr(L, W, R, new THREE.Shape());
  outer.holes.push(rr(L - WALL * 2, W - WALL * 2, R - WALL * 0.6, new THREE.Path()));
  base.add(mesh(up(outer, H_BASE - 0.04, 0.02), M.caseMat));
  base.add(mesh(up(rr(L - WALL, W - WALL, R, new THREE.Shape()), 0.06), M.caseInner, 0, 0.02, 0));
  for (const [x, z] of corners(0.2)) {
    base.add(mesh(new THREE.CylinderGeometry(0.085, 0.095, H_BASE - 0.04, 20), M.caseInner, x, (H_BASE - 0.04) / 2 + 0.02, z));
  }
  // SMA bulkhead on the -X end and a stub antenna on a hinge, leaning up and out as in the photograph
  const sma = new THREE.Group();
  sma.position.set(-L / 2 - 0.01, 0.3, 0.12);
  const nut = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.07, 6), M.brass, -0.03, 0, 0);
  nut.rotation.z = Math.PI / 2;
  const barrel = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.2, 18), M.brass, -0.15, 0, 0);
  barrel.rotation.z = Math.PI / 2;
  const hinge = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 18), M.rubber, -0.29, 0, 0);
  hinge.rotation.z = Math.PI / 2;
  const whip = new THREE.Group();
  whip.position.set(-0.3, 0, 0);
  whip.rotation.z = 0.38;
  whip.rotation.x = -0.18;
  whip.add(mesh(new THREE.CylinderGeometry(0.05, 0.072, 1.7, 20), M.rubber, 0, 0.85, 0));
  whip.add(mesh(new THREE.SphereGeometry(0.05, 16, 10), M.rubber, 0, 1.7, 0));
  sma.add(nut, barrel, hinge, whip);
  base.add(sma);
  // status LED on the front face
  const ledMesh = mesh(new THREE.SphereGeometry(0.03, 16, 10), M.led, 0.5, 0.36, W / 2 + 0.005);
  ledMesh.scale.z = 0.4;
  base.add(ledMesh);
  root.add(base);

  // --- lid and its four screws ---------------------------------------------------------------
  const lid = new THREE.Group();
  const lidShape = rr(L, W, R, new THREE.Shape());
  for (const [x, z] of corners(0.2)) {
    const hole = new THREE.Path();
    hole.absarc(x, -z, 0.06, 0, Math.PI * 2, true);
    lidShape.holes.push(hole);
  }
  lid.add(mesh(up(lidShape, LID_T - 0.06, 0.03), M.caseMat));
  lid.position.y = H_BASE;
  root.add(lid);

  const screws = corners(0.2).map(([x, z]) => {
    const s = new THREE.Group();
    s.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.025, 24), M.steel, 0, 0.0125, 0));
    s.add(mesh(new THREE.SphereGeometry(0.06, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.steel, 0, 0.022, 0));
    s.add(mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.42, 12), M.steel, 0, -0.21, 0));
    s.add(box(0.08, 0.02, 0.016, M.pins, 0, 0.05, 0));
    s.position.set(x, H_BASE + LID_T, z);
    s.userData.home = s.position.clone();
    root.add(s);
    return s;
  });

  // --- inside: battery, perfboard, radio, GPS, buzzers + IMU ------------------------------
  const battery = new THREE.Group();
  battery.add(box(1.5, 0.12, 0.66, M.lipo, -0.15, 0, 0));
  battery.add(box(0.12, 0.13, 0.67, M.kapton, 0.62, 0, 0));
  battery.position.y = 0.09;
  root.add(battery);

  const perf = new THREE.Group();
  perf.add(mesh(perfboardGeometry(2.08, 0.96, 0.03), [M.perf, M.pcbEdge]));
  for (const x of [-0.75, -0.25, 0.6]) perf.add(box(0.36, 0.06, 0.05, M.pins, x, -0.06, -0.35));
  perf.position.y = 0.24;
  root.add(perf);

  const radio = new THREE.Group();
  radio.add(box(1.02, 0.03, 0.52, topOnly(M.white, M.heltec)));
  radio.add(box(0.5, 0.035, 0.27, M.oled, -0.02, 0.03, 0));
  radio.add(box(0.22, 0.04, 0.28, M.blueChip, -0.4, 0.03, 0));
  radio.add(box(0.12, 0.05, 0.08, M.steel, 0.44, 0.03, 0.05));
  const coil = new THREE.CatmullRomCurve3(
    Array.from({ length: 220 }, (_, i) => {
      const t = i / 219;
      const ang = t * Math.PI * 2 * 14;
      return new THREE.Vector3(-0.1 + t * 0.52, 0.1 + Math.sin(ang) * 0.045, -0.2 + Math.cos(ang) * 0.045);
    }),
  );
  radio.add(mesh(new THREE.TubeGeometry(coil, 600, 0.009, 6), M.brass));
  for (const z of [-0.23, 0.23]) radio.add(box(0.9, 0.09, 0.04, M.pins, 0, -0.09, z));
  radio.position.set(-0.5, 0.36, 0);
  root.add(radio);

  const gps = new THREE.Group();
  gps.add(box(0.5, 0.025, 0.5, topOnly(M.imu, M.gpsPcb)));
  gps.add(box(0.32, 0.075, 0.32, M.ceramic, 0, 0.025, 0.02));
  gps.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.012, 16), M.steel, 0.02, 0.106, 0.05));
  gps.add(box(0.2, 0.06, 0.04, M.pins, 0, -0.06, 0.22));
  gps.position.set(0.42, 0.3, -0.2);
  root.add(gps);

  const buzzers = new THREE.Group();
  for (const x of [0.32, 0.76]) {
    buzzers.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.17, 32), M.buzzer, x, 0.085, 0.27));
    buzzers.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.005, 16), M.pins, x, 0.172, 0.27));
  }
  // IMU breakout: tucked between the GPS board and the back-right screw post (it used to run into the post)
  buzzers.add(box(0.26, 0.022, 0.2, M.imu, 0.84, 0.02, -0.18));
  buzzers.add(box(0.07, 0.03, 0.07, M.pins, 0.84, 0.042, -0.18));
  buzzers.position.y = 0.28;
  root.add(buzzers);

  // --- strap: a loop behind the case with a side-release buckle --------------------------
  const strap = new THREE.Group();
  const a = 2.15;
  const b = 1.75;
  const cz = -W / 2 - 0.03 - b;
  strap.add(mesh(strapGeometry(a, b, cz, 0.5, 0.05, -1.35, 4.93), M.strap));
  const t = -0.35;
  const buckle = new THREE.Group();
  buckle.position.set(a * Math.cos(t), 0, cz + b * Math.sin(t));
  // face the buckle along the strap's tangent
  buckle.rotation.y = -Math.atan2(b * Math.cos(t), -a * Math.sin(t));
  buckle.add(box(0.62, 0.56, 0.12, M.buckle, 0, 0, 0));
  buckle.add(box(0.36, 0.4, 0.1, M.buckle, -0.36, 0.08, 0.05));
  strap.add(buckle);
  root.add(strap);

  return { root, base, lid, screws, radio, gps, buzzers, perf, battery, strap, led: M.led };
}
