import { Link } from "react-router";
import elephant from "../assets/elephant.png";
import leopard from "../assets/leopard.svg";
import logo from "../assets/logo_main.png";
import rangeChart from "../assets/LoRa_Why_Range.png";
import rhino from "../assets/rhino.png";
import tiger from "../assets/tiger.png";
import { useAuth } from "../auth";

const STEPS = [
  {
    title: "Collar",
    body: "An ESP32 collar reads GPS, checks its own position against the fence and sounds a buzzer before the animal reaches the boundary. Every reading is signed and sent over LoRa.",
  },
  {
    title: "Gateway",
    body: "A LoRa gateway at the ranger post receives packets kilometres away, without mobile coverage, and forwards them over HTTPS with its own API key.",
  },
  {
    title: "Control room",
    body: "The server verifies each signature, drops replays, re-checks the zone and raises an alert only after several consistent fixes. Rangers watch it live on the map.",
  },
];

const ZONES = [
  { name: "Safe zone", tone: "bg-emerald-400", body: "Inside the inner fence. Quiet." },
  { name: "Warning band", tone: "bg-amber-400", body: "Between the fences. The collar's first buzzer nudges the animal back." },
  { name: "Breach", tone: "bg-rose-500", body: "Outside the outer fence. Both buzzers sound and rangers are alerted." },
];

export function LandingPage() {
  const { user } = useAuth();
  const cta = user ? { to: "/app/map", label: "Open live map" } : { to: "/login", label: "Sign in" };

  return (
    <div className="min-h-full bg-ink-950">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Link to="/" className="flex items-center gap-2.5">
          <img src={logo} alt="" className="size-9 rounded-lg" width={36} height={36} />
          <span className="font-semibold tracking-tight text-white">LoRaFence</span>
        </Link>
        <Link to={cta.to} className="btn-primary">
          {cta.label}
        </Link>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-12 pb-20 md:grid-cols-[1.1fr_1fr] md:pt-20">
          <div>
            <p className="text-sm font-medium tracking-wide text-brand-400 uppercase">Human–wildlife conflict prevention</p>
            <h1 className="mt-4 text-4xl font-semibold tracking-tight text-balance text-white md:text-5xl">
              Virtual fences for wildlife, where there's no mobile signal.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-pretty text-slate-400">
              LoRaFence tracks collared animals over long-range LoRa radio and warns them, and the rangers, before they wander
              into farms and villages.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to={cta.to} className="btn-primary px-5 py-2.5">
                {cta.label}
              </Link>
              <a href="#how" className="btn-ghost px-5 py-2.5">
                How it works
              </a>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4" aria-hidden>
            {[rhino, elephant, tiger, leopard].map((src, i) => (
              <div key={src} className={`card grid aspect-square place-items-center p-6 ${i % 2 ? "translate-y-6" : ""}`}>
                <img src={src} alt="" className="max-h-full w-auto object-contain opacity-80 invert" loading="lazy" />
              </div>
            ))}
          </div>
        </section>

        <section className="border-y border-white/8 bg-ink-900/60">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <h2 className="text-2xl font-semibold tracking-tight text-white">Two zones, one decision</h2>
            <p className="mt-2 max-w-2xl text-slate-400">
              Every fence has an inner safe zone and an outer boundary. The outer ring is checked to contain the inner one with a
              real margin, so a GPS wobble at the edge doesn't set off alarms.
            </p>
            <ul className="mt-8 grid gap-4 md:grid-cols-3">
              {ZONES.map((z) => (
                <li key={z.name} className="card p-5">
                  <p className="flex items-center gap-2 font-medium text-white">
                    <span className={`size-2.5 rounded-full ${z.tone}`} aria-hidden />
                    {z.name}
                  </p>
                  <p className="mt-2 text-sm text-slate-400">{z.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="how" className="mx-auto max-w-6xl scroll-mt-8 px-5 py-16">
          <h2 className="text-2xl font-semibold tracking-tight text-white">How it works</h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="card p-5">
                <p className="font-mono text-xs text-brand-400">0{i + 1}</p>
                <p className="mt-2 font-medium text-white">{s.title}</p>
                <p className="mt-2 text-sm text-slate-400">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-20 md:grid-cols-2">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-white">Why LoRa?</h2>
            <p className="mt-3 text-slate-400">
              Parks and buffer zones rarely have mobile coverage. LoRa trades bandwidth for range and battery life: a short
              position report every few seconds is all a collar needs to send, and one gateway can cover a wide area.
            </p>
            <p className="mt-3 text-sm text-slate-500">
              Real-world range depends on terrain, antennas and local radio regulations. Survey your site before deployment.
            </p>
          </div>
          <img src={rangeChart} alt="Chart comparing the range of LoRa with other wireless technologies" className="card w-full p-3" loading="lazy" />
        </section>
      </main>

      <footer className="border-t border-white/8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-slate-500">
          <p>LoRaFence: started at the Semi;Colon Hackathon 2025, United Technical College.</p>
          <Link to={cta.to} className="hover:text-slate-300">
            {cta.label} →
          </Link>
        </div>
      </footer>
    </div>
  );
}
