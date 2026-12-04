import { Link } from "react-router";
import buffaloClose from "../assets/photos/buffalo-close.jpg";
import buffaloField from "../assets/photos/buffalo-field.jpg";
import collarHero from "../assets/photos/collar-hero.jpg";
import collarInHand from "../assets/photos/collar-in-hand.jpg";
import collarOpen from "../assets/photos/collar-open.jpg";
import gateway from "../assets/photos/gateway.jpg";
import prototypeDesk from "../assets/photos/prototype-1.jpg";
import prototypeBreach from "../assets/photos/prototype-2.jpg";
import { useAuth } from "../auth";
import { Mark } from "../components/ui";
import { FenceDemo } from "../landing/FenceDemo";
import { Teardown } from "../landing/Teardown";
import { useLandingMotion } from "../landing/useLandingMotion";
import "../landing/landing.css";

const VERBS = [
  {
    verb: "Fix",
    img: collarInHand,
    alt: "The collar open in a hand, its radio board, GPS patch and buzzers visible",
    text: "The collar takes a GPS fix and keeps it only if it is good: HDOP 2.5 or better, five satellites, under 30 seconds old.",
  },
  {
    verb: "Warn",
    img: buffaloField,
    alt: "A water buffalo wearing the collar, grazing in dry grass at the edge of a sal forest",
    text: "Three good fixes in the warning band and one buzzer sounds. Past the outer fence, both sound.",
  },
  {
    verb: "Relay",
    img: gateway,
    alt: "The LoRaFence gateway in a white case, its screen reading LoRa gateway, sending",
    text: "A signed LF1 frame goes out over LoRa. The gateway at the ranger post forwards it to the server over HTTPS.",
  },
  {
    verb: "Alert",
    img: prototypeBreach,
    alt: "The hackathon prototype on a desk, its screen reading Outside Geofence",
    text: "The server checks the signature and the zone again, then puts the breach on the rangers' map for an operator to acknowledge.",
  },
];

const RULES = [
  { figure: "15 m", title: "Minimum band", text: "The server refuses a fence whose outer ring comes closer than 15 m to the inner one, anywhere." },
  { figure: "3 fixes", title: "Before any alarm", text: "One stray reading never sets off a buzzer. The zone changes after three good fixes in a row." },
  { figure: "5 m", title: "To be safe again", text: "Coming back, the animal needs 5 m of extra room, so a collar on the line doesn't flicker." },
  { figure: "2 checks", title: "Collar and server", text: "Both run the same engine. When they disagree, the console raises a zone-mismatch alert." },
];

export function LandingPage() {
  const { user } = useAuth();
  useLandingMotion();
  const cta = user ? { to: "/app/map", label: "Open the live map" } : { to: "/login", label: "Open the ranger console" };

  return (
    <div className="lp">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:z-[60] focus:bg-paper focus:p-3 focus:text-ink">
        Skip to content
      </a>
      <header className="lp-nav" data-ink="light">
        <Link to="/" className="lp-brand">
          <Mark size={28} />
          LoRaFence
        </Link>
        <nav className="lp-links" aria-label="Sections">
          <a href="#how">How it works</a>
          <a href="#fence">The fence</a>
          <a href="#origin">Origin</a>
        </nav>
        <Link to={cta.to} className="lp-btn lp-btn-nav">
          {user ? "Live map" : "Sign in"}
        </Link>
      </header>

      <main id="main">
        <Teardown cta={cta} />

        <section id="how" className="verbs" data-ink="light" aria-labelledby="how-title">
          <h2 id="how-title" className="sr-only">
            How it works
          </h2>
          {VERBS.map((v) => (
            <article key={v.verb} className="verb-panel">
              <img src={v.img} alt={v.alt} className="verb-img" width={1600} height={1600} loading="lazy" />
              <div className="verb-hold">
                <h3 className="verb-word">{v.verb}</h3>
              </div>
              <p className="verb-caption">{v.text}</p>
            </article>
          ))}
        </section>

        <section id="fence" className="fence" data-ink="dark" aria-labelledby="fence-title">
          <div className="fence-head" data-reveal>
            <h2 id="fence-title" className="h-section">
              Walk it to the fence.
            </h2>
            <p className="body-l">
              Drag the animal across the rings. The collar decides from its own fixes, with the same rules the server uses, so a
              ranger's alert never depends on one bad reading.
            </p>
          </div>
          <FenceDemo />
          <h3 className="rules-head">The four rules behind every alarm</h3>
          <ul className="rules" data-reveal>
            {RULES.map((r) => (
              <li key={r.title}>
                <p className="rule-figure">{r.figure}</p>
                <h3 className="rule-title">{r.title}</h3>
                <p>{r.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="figure" data-ink="light" aria-labelledby="figure-title">
          <div className="figure-photo">
            <img src={buffaloClose} alt="A collared water buffalo grazing in tall golden grass" width={1600} height={893} loading="lazy" />
            <h2 id="figure-title" className="figure-head">
              Every fifteen seconds
            </h2>
            <p className="figure-num" aria-hidden="true">
              15<span>s</span>
            </p>
            <p className="figure-text">Each collar reports every 15 seconds, and straight away when its zone changes.</p>
          </div>
          <dl className="figure-more" data-reveal>
            <div>
              <dt>0 SIM cards</dt>
              <dd>LoRa needs no carrier and no mobile coverage, just a gateway within range.</dd>
            </div>
            <div>
              <dt>1 key per collar</dt>
              <dd>Every report carries an HMAC-SHA256 tag and a sequence number; forged and replayed frames are dropped.</dd>
            </div>
          </dl>
        </section>

        <section id="origin" className="origin" data-ink="dark" aria-labelledby="origin-title">
          <figure className="origin-photo" data-reveal>
            <img src={prototypeDesk} alt="The first receiver board on a desk, its screen showing NODE_1 and its coordinates" width={1280} height={960} loading="lazy" />
            <figcaption>The first receiver, January 2025: NODE_1 and its coordinates on a 0.96-inch screen.</figcaption>
          </figure>
          <div className="origin-text" data-reveal>
            <h2 id="origin-title" className="h-section">
              Started at a hackathon.
            </h2>
            <p className="body-l">
              LoRaFence began at United Technical College during the Semi;Colon Hackathon in January 2025, as an answer to
              human–wildlife conflict in Nepal's buffer zones.
            </p>
            <p>
              Version 2 rebuilt it: signed radio frames with replay protection, a server that checks every fix again, alerts that
              operators acknowledge, and the ranger console behind this page.
            </p>
            <p className="origin-note">
              Where it stands: the server and console are tested end to end. The v2 collar firmware has not yet been flashed on
              hardware.
            </p>
            <figure className="origin-inset">
              <img src={collarOpen} alt="The v2 collar layout, open, with its radio, GPS and battery" width={1600} height={1600} loading="lazy" />
              <figcaption>The v2 collar layout.</figcaption>
            </figure>
          </div>
        </section>

        <Link to={cta.to} className="cta-band" data-ink="dark">
          <span className="cta-note">Sign in to the ranger console. Accounts are made by an admin.</span>
          <svg className="cta-arrow" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
            <path d="M12 36L36 12M16 12h20v20" fill="none" stroke="currentColor" strokeWidth="3.5" />
          </svg>
          <span className="cta-word">Track</span>
        </Link>
      </main>

      <footer className="lp-foot" data-ink="light">
        <div className="foot-photo">
          <img src={collarHero} alt="The LoRaFence collar on its strap, its status light glowing" width={1600} height={1600} loading="lazy" />
        </div>
        <div className="foot-menu">
          <p className="foot-brand">
            <Mark size={22} />
            LoRaFence
          </p>
          <nav aria-label="Footer">
            <a href="#top">The collar</a>
            <a href="#how">How it works</a>
            <a href="#fence">The fence</a>
            <a href="#origin">Origin</a>
            <Link to={cta.to}>{user ? "Live map" : "Sign in"}</Link>
          </nav>
          <div className="foot-blocks">
            <p>
              Semi;Colon Hackathon 2025
              <br />
              United Technical College, Nepal
            </p>
            <p>
              Collar and gateway: ESP32 + SX127x
              <br />
              Server: FastAPI · Console: React
            </p>
          </div>
          <p className="foot-legal">LoRaFence v2. Product and field images are renders; the prototype photographs are from January 2025.</p>
        </div>
      </footer>
    </div>
  );
}
