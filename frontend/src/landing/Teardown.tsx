import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import exploded from "../assets/photos/collar-exploded.jpg";

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (x: number) => x * x * (3 - 2 * x);
const seg = (v: number, a: number, b: number) => smooth(clamp((v - a) / (b - a)));

/** One caption per step of the teardown; `at` is the scroll progress where it takes over (see stage.ts). */
const BEATS = [
  { at: 0, title: "The case", text: "A sealed ABS case on a nylon strap with a side-release buckle. Four screws hold the lid; one SMA antenna sits on the end." },
  { at: 0.27, title: "The radio", text: "A LoRa32 board: an ESP32, an SX127x radio and a small OLED. It signs every report with the collar's own key." },
  { at: 0.38, title: "The GPS", text: "A ceramic-patch GPS. A fix only counts with HDOP 2.5 or better, five satellites, and less than 30 seconds of age." },
  { at: 0.48, title: "The buzzers", text: "Two of them. One sounds in the warning band. Both sound once the animal is past the outer fence." },
  { at: 0.6, title: "The power", text: "A single-cell LiPo under a perfboard carrier. Its voltage rides along in every report, so rangers see a flat collar coming." },
  { at: 0.84, title: "Closed again", text: "Back on the animal, it reports every 15 seconds, and straight away when its zone changes." },
];

/**
 * The first screen and the opening chapter as one pinned scene. The collar on the right is driven by
 * scroll (screws out, lid off, the radio, GPS and buzzers lift, every layer apart, then it closes
 * again); the words on the left hand over from the headline to a caption per step.
 */
export function Teardown({ cta }: { cta: { to: string; label: string } }) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const intro = useRef<HTMLDivElement>(null);
  const chapter = useRef<HTMLDivElement>(null);
  const [beat, setBeat] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let dispose: (() => void) | null = null;
    let cancelled = false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // reduced motion: no scroll-driven scene; the static layout shows the exploded photograph and every caption
    if (reduced || !canvas.current || !section.current || !("WebGLRenderingContext" in window)) {
      setFailed(true);
      return;
    }
    const cv = canvas.current;
    const sec = section.current;
    import("./stage")
      .then(({ initStage }) => initStage(cv, sec, { reduced }))
      .then((d) => {
        if (cancelled) d();
        else dispose = d;
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let last = -1;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const el = section.current;
      const a = intro.current;
      const b = chapter.current;
      if (!el || !a || !b) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      if (r.bottom < 0 || r.top > vh) return;
      const p = clamp(-r.top / Math.max(1, r.height - vh));
      let i = 0;
      BEATS.forEach((x, k) => {
        if (p >= x.at) i = k;
      });
      if (i !== last) {
        last = i;
        setBeat(i);
      }
      const k = seg(p, 0.03, 0.09);
      a.style.opacity = String(1 - k);
      a.style.transform = `translateY(${(-40 * k).toFixed(1)}px)`;
      a.style.visibility = k > 0.99 ? "hidden" : "visible";
      b.style.opacity = String(k);
      b.style.transform = `translateY(${(30 * (1 - k)).toFixed(1)}px)`;
      b.style.visibility = k > 0.01 ? "visible" : "hidden";
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <section className="tour" id="top" ref={section} data-ink="light" aria-labelledby="hero-title">
      <div className="tour-pin">
        <div className="tour-stage" data-failed={failed ? "1" : undefined}>
          <canvas ref={canvas} aria-hidden="true" />
          <img className="tour-fallback" src={exploded} alt="The LoRaFence collar taken apart, every layer floating above the case" width={1289} height={1600} />
        </div>

        <div className="tour-text">
          <div className="tour-intro" ref={intro}>
            <h1 id="hero-title" className="display">
              Fences without posts.
            </h1>
            <p className="lead">
              LoRaFence is a GPS collar and a LoRa gateway that keep animals inside a two-zone virtual fence, far from any mobile signal.
            </p>
            <div className="intro-actions">
              <Link to={cta.to} className="lp-btn lp-btn-accent">
                {cta.label}
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
                  <path d="M4 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" />
                </svg>
              </Link>
              <span className="scroll-cue">Scroll to open the collar</span>
            </div>
          </div>

          <div className="tour-chapter" ref={chapter}>
            <h2 className="h-section">Open the collar.</h2>
            <ol className="beat-list">
              {BEATS.map((x, i) => (
                <li key={x.title} className="beat" data-on={i === beat ? "1" : undefined} aria-current={i === beat ? "step" : undefined}>
                  <h3 className="beat-title">{x.title}</h3>
                  <p className="beat-text">{x.text}</p>
                </li>
              ))}
            </ol>
            <div className="beat-track" aria-hidden="true">
              {BEATS.map((x, i) => (
                <span key={x.title} data-on={i <= beat ? "1" : undefined} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
