// Renders the collar on the landing page's pinned first chapter and drives it from that chapter's
// scroll progress p (0..1):
//   0.00 closed on its strap, idling     0.08 the screws back out      0.16 the lid lifts off
//   0.30 the radio rises                 0.40 the GPS rises             0.50 the buzzers rise
//   0.60 every layer apart               0.82 it all goes back together 0.94 the status LED blinks
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { buildCollar, H_BASE, makeMaterials } from "./collar";

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (x: number) => x * x * (3 - 2 * x);
export const seg = (v: number, a: number, b: number) => smooth(clamp((v - a) / (b - a)));
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

interface Key {
  p: number;
  pos: THREE.Vector3;
  tgt: THREE.Vector3;
  fov: number;
}

const HOME = { pos: V(-2.6, 3.7, 5.2), tgt: V(0.1, 0.25, -1.0), fov: 31 };
const WIDE = { pos: V(-3.4, 5.6, 6.9), tgt: V(0, 1.3, -0.3), fov: 33 };
const KEYS: Key[] = [
  { p: 0.0, ...HOME },
  { p: 0.08, pos: V(-2.2, 3.9, 3.9), tgt: V(0, 0.5, 0), fov: 28 },
  { p: 0.24, pos: V(-1.6, 5.0, 3.6), tgt: V(0, 1.0, 0), fov: 30 },
  { p: 0.32, pos: V(-1.9, 3.4, 2.6), tgt: V(-0.5, 1.45, 0), fov: 25 },
  { p: 0.38, pos: V(-1.9, 3.4, 2.6), tgt: V(-0.5, 1.45, 0), fov: 25 },
  { p: 0.43, pos: V(2.7, 4.5, 2.5), tgt: V(0.3, 1.3, -0.2), fov: 28 },
  { p: 0.48, pos: V(2.7, 4.5, 2.5), tgt: V(0.3, 1.3, -0.2), fov: 28 },
  { p: 0.53, pos: V(3.5, 3.4, 3.8), tgt: V(0.45, 1.3, 0.1), fov: 28 },
  { p: 0.58, pos: V(3.5, 3.4, 3.8), tgt: V(0.45, 1.3, 0.1), fov: 28 },
  { p: 0.66, ...WIDE },
  { p: 0.8, ...WIDE },
  { p: 0.93, ...HOME },
  { p: 1.0, ...HOME },
];

function poseAt(p: number, out: { pos: THREE.Vector3; tgt: THREE.Vector3; fov: number }) {
  let i = 0;
  while (i < KEYS.length - 2 && p > KEYS[i + 1]!.p) i++;
  const a = KEYS[i]!;
  const b = KEYS[i + 1]!;
  const u = smooth(clamp((p - a.p) / (b.p - a.p)));
  out.pos.lerpVectors(a.pos, b.pos, u);
  out.tgt.lerpVectors(a.tgt, b.tgt, u);
  out.fov = a.fov + (b.fov - a.fov) * u;
  return out;
}

/**
 * Part names that ride on the scene, each with a short leader line from the part. `on` gives the
 * progress windows where the label shows; every label also shows while all the layers are apart.
 */
const APART: [number, number] = [0.64, 0.81];
const CALLOUTS: { name: string; part: keyof PartRefs; on: [number, number][]; side?: "l" | "r" }[] = [
  { name: "M3 lid screws", part: "screws", on: [[0.1, 0.17]], side: "l" },
  { name: "Sealed ABS lid", part: "lid", on: [[0.18, 0.29]], side: "r" },
  { name: "LoRa32 radio + OLED", part: "radio", on: [[0.31, 0.39]], side: "l" },
  { name: "Ceramic-patch GPS", part: "gps", on: [[0.41, 0.49]], side: "r" },
  { name: "Twin buzzers", part: "buzzers", on: [[0.51, 0.59]], side: "r" },
  { name: "Perfboard carrier", part: "perf", on: [], side: "l" },
  { name: "1-cell LiPo", part: "battery", on: [], side: "r" },
  { name: "ABS case + SMA", part: "base", on: [], side: "l" },
];
type PartRefs = { screws: THREE.Object3D; lid: THREE.Object3D; radio: THREE.Object3D; gps: THREE.Object3D; buzzers: THREE.Object3D; perf: THREE.Object3D; battery: THREE.Object3D; base: THREE.Object3D };

const fade = (p: number, [a, b]: [number, number]) => seg(p, a - 0.012, a + 0.01) * (1 - seg(p, b - 0.01, b + 0.012));

export async function initStage(canvas: HTMLCanvasElement, section: HTMLElement, { reduced }: { reduced: boolean }) {
  if (document.fonts?.ready) await document.fonts.ready;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; // taste-skill-ignore: WebGL shadow map
  renderer.shadowMap.type = THREE.PCFSoftShadowMap; // taste-skill-ignore: WebGL shadow map

  const BG = new THREE.Color("#163626");
  const scene = new THREE.Scene();
  scene.background = BG;
  scene.fog = new THREE.Fog(BG, 8, 17);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 60);

  // studio light: a warm key from the front-left, a cool rim, a low fill
  const key = new THREE.DirectionalLight("#fff3e6", 2.6);
  key.position.set(-3.5, 7, 4);
  key.castShadow = true; // taste-skill-ignore: WebGL shadow
  key.shadow.mapSize.set(2048, 2048); // taste-skill-ignore: WebGL shadow map
  key.shadow.bias = -0.0003; // taste-skill-ignore: WebGL shadow
  key.shadow.normalBias = 0.015; // taste-skill-ignore: WebGL shadow
  key.shadow.radius = 5; // taste-skill-ignore: WebGL shadow
  const sc = key.shadow.camera; // taste-skill-ignore: WebGL shadow
  sc.left = -4;
  sc.right = 4;
  sc.top = 4;
  sc.bottom = -4;
  sc.near = 1;
  sc.far = 20;
  scene.add(key);
  const rim = new THREE.DirectionalLight("#cfdcff", 1.3);
  rim.position.set(4, 3, -5);
  scene.add(rim);
  scene.add(new THREE.HemisphereLight("#ffffff", "#1f3a2b", 0.35));

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: "#1a3e2c", roughness: 0.92 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true; // taste-skill-ignore: WebGL shadow
  scene.add(floor);

  const c = buildCollar(makeMaterials());
  scene.add(c.root);
  // callouts: a dot on each part, an elbow line out to a column beside the product, the part's name.
  // Lines are one SVG over the canvas; names are DOM text (never HTML strings). Placed by placeCallouts.
  const parts: PartRefs = { screws: c.screws[1] ?? c.screws[0]!, lid: c.lid, radio: c.radio, gps: c.gps, buzzers: c.buzzers, perf: c.perf, battery: c.battery, base: c.base };
  const NS = "http://www.w3.org/2000/svg";
  const layer = document.createElement("div");
  layer.className = "callouts";
  layer.setAttribute("aria-hidden", "true");
  const lines = document.createElementNS(NS, "svg");
  lines.setAttribute("class", "co-lines");
  layer.appendChild(lines);
  canvas.parentElement?.appendChild(layer);
  const tags = CALLOUTS.map((co) => {
    const g = document.createElementNS(NS, "g");
    const path = document.createElementNS(NS, "path");
    const dot = document.createElementNS(NS, "circle");
    dot.setAttribute("r", "4");
    g.append(path, dot);
    lines.appendChild(g);
    const label = document.createElement("span");
    label.className = "co-label";
    label.textContent = co.name;
    layer.appendChild(label);
    return { co, g, path, dot, label, x: 0, y: 0, o: 0, lw: 0, side: "r" as "l" | "r" };
  });
  const box = new THREE.Box3();
  const pt = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const textExtent = document.createRange();
  const toScreen = (v: THREE.Vector3) => {
    v.project(camera);
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, front: v.z < 1 };
  };
  const placeCallouts = (p: number) => {
    lines.setAttribute("viewBox", `0 0 ${w} ${h}`);
    // each column sits just beyond the labelled parts' own outline on screen (not the whole model:
    // a 3D box's projected corners reach well past the visible collar, and the strap is not labelled)
    let minX = Infinity;
    let maxX = -Infinity;
    const wide = w >= 900;
    // how far down the canvas the fixed header reaches (the canvas sits under it on desktop, below it on phones)
    const headerBottom = document.querySelector(".lp-nav")?.getBoundingClientRect().bottom ?? 0;
    const cv = canvas.getBoundingClientRect();
    const clear = Math.max(0, headerBottom - cv.top) + 12;
    // wide screens: where the words on the left really end (their boxes are much wider than the text)
    let textRight = -Infinity;
    if (wide) {
      for (const el of section.querySelectorAll(".tour-chapter .h-section, .beat[data-on] .beat-title, .beat[data-on] .beat-text")) {
        textExtent.selectNodeContents(el);
        textRight = Math.max(textRight, textExtent.getBoundingClientRect().right);
      }
      textRight -= cv.left;
    }
    for (const t of tags) {
      t.o = Math.max(fade(p, APART), ...t.co.on.map((win) => fade(p, win)));
      if (t.o < 0.01) continue;
      t.side = t.co.side ?? "r";
      box.setFromObject(parts[t.co.part]);
      if (t.co.part !== "base") {
        // the case's box includes the antenna, which sticks out past the case on the left
        for (let i = 0; i < 8; i++) {
          corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
          const s = toScreen(corner);
          if (s.front && s.y > 0 && s.y < h) {
            minX = Math.min(minX, s.x);
            maxX = Math.max(maxX, s.x);
          }
        }
      }
      box.getCenter(pt);
      pt.x += ((t.side === "r" ? box.max.x : box.min.x) - pt.x) * 0.3;
      if (t.co.part === "base") {
        // on the case's front wall, below the rim (its top would land on the battery inside)
        pt.y = box.min.y + H_BASE * 0.5;
        pt.z = box.max.z;
      } else if (t.co.part === "screws") {
        pt.y = box.getCenter(corner).y; // on the shaft: the heads can rise under the header
      } else {
        pt.y = box.max.y;
      }
      const s = toScreen(pt);
      t.x = s.x;
      t.y = s.y;
      t.lw = t.label.offsetWidth; // read before any write below, so layout is computed once
      if (!s.front || s.x < 0 || s.x > w || s.y < clear || s.y > h) t.o = 0;
    }
    // a left label that would run into the words goes to the right column instead
    for (const t of tags) {
      if (t.o >= 0.01 && t.side === "l" && minX - 36 - 6 - t.lw < textRight + 32) t.side = "r";
    }
    // stack each column top to bottom, at least 26 px apart
    for (const side of ["l", "r"] as const) {
      const col = tags.filter((t) => t.o >= 0.01 && t.side === side).sort((a, b) => a.y - b.y);
      let prev = -Infinity;
      for (const t of col) {
        const ly = Math.max(t.y - 18, prev + 26, clear);
        prev = ly;
        // beside the product, but never past the screen edge (narrow phones: the label may overlap the product)
        const lx = side === "r" ? Math.min(maxX + 36, w - 12 - t.lw) : Math.max(minX - 36, 12 + t.lw);
        const elbow = side === "r" ? lx - 14 : lx + 14;
        t.path.setAttribute("d", `M${t.x.toFixed(1)} ${t.y.toFixed(1)} L${(elbow - (side === "r" ? 1 : -1) * Math.min(20, Math.abs(ly - t.y))).toFixed(1)} ${ly.toFixed(1)} L${lx.toFixed(1)} ${ly.toFixed(1)}`);
        t.dot.setAttribute("cx", t.x.toFixed(1));
        t.dot.setAttribute("cy", t.y.toFixed(1));
        t.label.dataset.side = side;
        t.label.style.transform = `translate(${(side === "r" ? lx + 6 : lx - 6).toFixed(1)}px, ${ly.toFixed(1)}px)`;
      }
    }
    for (const t of tags) {
      const o = t.o >= 0.01 ? t.o.toFixed(3) : "0";
      t.g.style.opacity = o;
      t.label.style.opacity = o;
    }
  };

  const home = {
    lid: c.lid.position.y,
    radio: c.radio.position.y,
    gps: c.gps.position.y,
    buzzers: c.buzzers.position.y,
    perf: c.perf.position.y,
    battery: c.battery.position.y,
  };

  // ambient occlusion makes the parts sit on each other like real objects
  // the composer renders offscreen, where the canvas's own antialias does nothing: give it MSAA
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, 1, 1);
  // thickness is the depth gap that still counts as contact: kept small so a part floating in front of
  // another (a screw over the lid) doesn't print a dark halo on it
  ao.updateGtaoMaterial({ radius: 0.2, distanceExponent: 1.6, thickness: 0.12, distanceFallOff: 1, scale: 1.2, samples: 12 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
  composer.addPass(ao);
  composer.addPass(new OutputPass());

  let w = 0;
  let h = 0;
  let quality = 0; // 0 full, 1 no AO, 2 lower resolution (still above 1x, never pixelated)
  const resize = () => {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio, quality >= 2 ? 1.25 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    // AO at full resolution up to 1.5x, three quarters above that
    const aoScale = dpr > 1.5 ? 0.75 : 1;
    ao.setSize(Math.round(w * dpr * aoScale), Math.round(h * dpr * aoScale));
    camera.aspect = w / h;
    // wide screens: the words sit on the left, so the frame is shifted to put the collar on the right
    if (w >= 900) camera.setViewOffset(w, h, -w * 0.17, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  let px = 0;
  let spx = 0;
  const onPointer = (e: PointerEvent) => {
    px = (e.clientX / window.innerWidth) * 2 - 1;
  };
  if (!reduced && window.matchMedia("(pointer: fine)").matches) window.addEventListener("pointermove", onPointer, { passive: true });

  const pose = { pos: new THREE.Vector3(), tgt: new THREE.Vector3(), fov: 30 };
  const cam = { pos: new THREE.Vector3(), tgt: new THREE.Vector3(), fov: 30, init: false };
  const clock = new THREE.Clock();
  let raf = 0;
  let sp = 0;
  let last = performance.now();
  let slow = 0;
  let slowFor = 0;
  let lastKey = "";

  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const r = section.getBoundingClientRect();
    const vh = window.innerHeight;
    if (r.bottom < -50 || r.top > vh + 50) return;
    const target = clamp(-r.top / Math.max(1, r.height - vh));
    // ease toward the scroll position, frame-rate independent: wheel steps become a glide
    sp += (target - sp) * (1 - Math.exp(-dt * 6));
    if (Math.abs(target - sp) < 0.00005) sp = target;
    const p = sp;
    const t = clock.getElapsedTime();

    slow = slow * 0.95 + dt * 1000 * 0.05;
    // only step quality down for sustained slowness (under ~30 fps for 2.5 s), not a load hiccup
    slowFor = slow > 34 && document.visibilityState === "visible" ? slowFor + dt : 0;
    if (slowFor > 2.5 && quality < 2) {
      quality += 1;
      slowFor = 0;
      if (quality === 1) ao.enabled = false;
      resize();
    }

    // --- the collar -------------------------------------------------------------------
    const idle = 1 - seg(p, 0.02, 0.08);
    spx += (px - spx) * 0.05;
    c.root.rotation.y = reduced ? 0 : (Math.sin(t * 0.4) * 0.1 + spx * 0.18) * idle;

    const close = 1 - seg(p, 0.82, 0.92);
    const all = seg(p, 0.6, 0.68) * close; // every layer apart
    const screwsOut = seg(p, 0.08, 0.16) * (1 - seg(p, 0.92, 0.98));
    const lidOff = seg(p, 0.15, 0.26) * (1 - seg(p, 0.88, 0.95));
    c.lid.position.y = home.lid + lidOff * 1.5 + all * 0.9;
    c.lid.position.z = -lidOff * 0.25 * (1 - all);
    c.lid.rotation.x = -lidOff * 0.28 * (1 - all);
    c.screws.forEach((s, i) => {
      const u = clamp(screwsOut * 1.2 - i * 0.06);
      const homePos = s.userData.home as THREE.Vector3;
      s.position.copy(homePos);
      s.position.y += u * 0.55 + (c.lid.position.y - home.lid);
      s.position.z += c.lid.position.z;
      s.rotation.y = -u * Math.PI * 6;
    });
    const rise = (a: number, b: number) => seg(p, a, b) * close;
    c.radio.position.y = home.radio + rise(0.29, 0.36) * 1.0 + all * 0.7;
    c.gps.position.y = home.gps + rise(0.39, 0.46) * 1.0 + all * 0.7;
    c.buzzers.position.y = home.buzzers + rise(0.49, 0.56) * 1.0 + all * 0.7;
    c.perf.position.y = home.perf + all * 1.0;
    c.battery.position.y = home.battery + all * 0.45;
    c.strap.position.z = -all * 0.9;

    // once it is closed again, the status LED blinks: it is reporting
    const online = seg(p, 0.94, 0.99);
    c.led.emissiveIntensity = 0.2 + online * (reduced ? 3 : Math.sin(t * 5) > 0.3 ? 4 : 0.3);

    // --- camera -----------------------------------------------------------------------
    poseAt(p, pose);
    if (w < 700) pose.pos.sub(pose.tgt).multiplyScalar(1.3).add(pose.tgt);
    if (!cam.init) {
      cam.pos.copy(pose.pos);
      cam.tgt.copy(pose.tgt);
      cam.fov = pose.fov;
      cam.init = true;
    } else {
      const k = 1 - Math.exp(-dt * 8);
      cam.pos.lerp(pose.pos, k);
      cam.tgt.lerp(pose.tgt, k);
      cam.fov += (pose.fov - cam.fov) * k;
    }
    camera.position.copy(cam.pos);
    camera.lookAt(cam.tgt);
    if (Math.abs(camera.fov - cam.fov) > 0.001) {
      camera.fov = cam.fov;
      camera.updateProjectionMatrix();
    }

    // render only when something on screen changed
    const k = `${sp.toFixed(5)}|${cam.pos.x.toFixed(4)},${cam.pos.y.toFixed(4)},${cam.pos.z.toFixed(4)}|${c.root.rotation.y.toFixed(4)}|${c.led.emissiveIntensity}|${w}x${h}|${quality}`;
    if (k === lastKey) return;
    lastKey = k;
    placeCallouts(p);
    composer.render();
    if (!canvas.dataset.ready) canvas.dataset.ready = "1";
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener("pointermove", onPointer);
    composer.dispose();
    target.dispose();
    layer.remove();
    renderer.dispose();
    pmrem.dispose();
  };
}
