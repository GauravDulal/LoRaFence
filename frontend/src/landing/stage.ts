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
import { buildCollar, makeMaterials } from "./collar";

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

export async function initStage(canvas: HTMLCanvasElement, section: HTMLElement, { reduced }: { reduced: boolean }) {
  if (document.fonts?.ready) await document.fonts.ready;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; // taste-skill-ignore: WebGL shadow map
  renderer.shadowMap.type = THREE.PCFSoftShadowMap; // taste-skill-ignore: WebGL shadow map

  const BG = new THREE.Color("#181715");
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
  scene.add(new THREE.HemisphereLight("#ffffff", "#2a2a28", 0.35));

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: "#23211e", roughness: 0.92 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true; // taste-skill-ignore: WebGL shadow
  scene.add(floor);

  const c = buildCollar(makeMaterials());
  scene.add(c.root);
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
    renderer.dispose();
    pmrem.dispose();
  };
}
