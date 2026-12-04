import Lenis from "lenis";
import { useEffect } from "react";

/** Landing-page motion: smooth scroll, staggered entrances, and the header taking the ink of the section beneath it. */
export function useLandingMotion() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const root = document.documentElement;
    root.classList.add("js");

    let lenis: Lenis | null = null;
    let raf = 0;
    if (!reduced) {
      lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
      const loop = (t: number) => {
        lenis?.raf(t);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
      if (!a) return;
      const id = a.getAttribute("href") ?? "";
      const el = id.length > 1 ? document.querySelector<HTMLElement>(id) : null;
      if (!el) return;
      e.preventDefault();
      if (lenis) lenis.scrollTo(el, { duration: 1.4 });
      else el.scrollIntoView();
      history.replaceState(null, "", id);
      el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    };
    document.addEventListener("click", onClick);

    // entrances: each group's children rise in turn, once
    const groups = document.querySelectorAll<HTMLElement>("[data-reveal]");
    groups.forEach((g) => [...g.children].forEach((c, i) => (c as HTMLElement).style.setProperty("--i", String(i))));
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }),
      { rootMargin: "0px 0px -12% 0px" },
    );
    groups.forEach((g) => io.observe(g));

    // header ink follows the section under it
    const header = document.querySelector<HTMLElement>(".lp-nav");
    const sections = [...document.querySelectorAll<HTMLElement>("[data-ink]")];
    let lastInk = "";
    let ticking = false;
    const probe = () => {
      ticking = false;
      let ink: string | null = null;
      for (const s of sections) {
        const r = s.getBoundingClientRect();
        if (r.top <= 36 && r.bottom > 36) ink = s.dataset.ink ?? null;
      }
      if (header && ink && ink !== lastInk) {
        lastInk = ink;
        header.dataset.ink = ink;
      }
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(probe);
      }
    };
    probe();
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      lenis?.destroy();
      io.disconnect();
      document.removeEventListener("click", onClick);
      window.removeEventListener("scroll", onScroll);
      root.classList.remove("js");
    };
  }, []);
}
