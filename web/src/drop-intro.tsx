import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import type { Lang } from "./donor-text";
import { Ruby } from "./ruby";
import { START } from "./start-text";

// Both ribbons narrow towards the point where the drop meets the water.
function IntroBackdrop() {
  return (
    <div className="intro-backdrop" aria-hidden="true">
      <div className="intro-halo">
        <i/><i/><i/>
      </div>
      <svg className="silk" viewBox="0 0 1440 500" preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id="silk-light">
            <stop stopColor="#b60c31" stopOpacity=".24" />
            <stop offset=".24" stopColor="#ed1844" stopOpacity=".4" />
            <stop offset=".47" stopColor="#f33552" stopOpacity="0" />
            <stop offset=".53" stopColor="#f33552" stopOpacity="0" />
            <stop offset=".78" stopColor="#ed1844" stopOpacity=".37" />
            <stop offset="1" stopColor="#b60c31" stopOpacity=".22" />
          </linearGradient>
        </defs>
        <g stroke="url(#silk-light)" strokeWidth=".7">
          {Array.from({length: 38}, (_, i) => (
            <path key={i} d={`M0 ${55 + 6*i}
              C270 ${375 - 7*i} 332 ${119 + 7*i} 570 ${245 + i}
              S870 270 1030 ${218 + 3*i}
              S1250 ${300 - 7*i} 1440 ${52 + 7*i}`} />
          ))}
        </g>
      </svg>
    </div>
  );
}

// Each bead has a different launch angle and a common downward acceleration.
const beads = Array.from({ length: 14 }, (_, i) => {
  const angle = i * Math.PI / 7 + .16;
  const height = 12 + (i * 17) % 39;
  const reach = 76 + (i * 43) % 64;
  return {
    "--rim": Math.cos(angle) * 40 + "px",
    "--x": Math.cos(angle) * reach + "px",
    "--y": Math.sin(angle) * reach * .2 + "px",
    "--peak": -height + "px",
    "--flight": Math.round(98 * Math.sqrt(height)) + "ms",
    "--lag": 100 + (i * 23) % 95 + "ms",
  } as CSSProperties;
});

export function DropIntro({ lang, finish }: { lang: Lang; finish: (show: boolean) => void }) {
  const transfer = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const drop = transfer.current;
    const home = document.querySelector(".signal .hovering-drop");
    if (!drop || !home) return;

    // Both SVGs share the same viewBox. The visible ruby is centred at (100, 80).
    const align = () => {
      const target = home.getBoundingClientRect();
      const origin = drop.parentElement!.getBoundingClientRect();
      if (!origin.width) return;
      drop.style.setProperty("--dx", target.left + target.width / 2 - origin.left - origin.width / 2 + "px");
      drop.style.setProperty("--dy", target.top + target.height * .4 - origin.top + "px");
      drop.style.setProperty("--zoom", String(target.width / origin.width));
    };
    // Both flight animations start together. Coalesce their geometry reads
    // with any resize events in the same frame.
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        align();
      });
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(home);
    // Font swaps can move the destination without resizing the drop itself.
    document.querySelectorAll(".top, .opening .intro").forEach(el => observer.observe(el));
    observer.observe(drop.parentElement!);
    // Measure again after the hero entrance and web fonts have settled.
    drop.addEventListener("animationstart", schedule, { once: true });
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      drop.removeEventListener("animationstart", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
  useEffect(() => {
    // Always release the page, even if animations are disabled mid-intro.
    const fallback = window.setTimeout(() => finish(false), 3300);
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") finish(false); };
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => finish(false);
    reduced.addEventListener("change", stop);
    window.addEventListener("keydown", escape);
    return () => {
      clearTimeout(fallback);
      reduced.removeEventListener("change", stop);
      window.removeEventListener("keydown", escape);
    };
  }, [finish]);

  return (
    <div className="drop-intro" lang={lang}>
      <IntroBackdrop />
      <svg className="impact" viewBox="-250 -300 500 410" aria-hidden="true">
        <defs>
          <radialGradient id="pool">
            <stop stopColor="#e60028" />
            <stop offset=".45" stopColor="#f62846" stopOpacity=".4" />
            <stop offset="1" stopColor="#ffbaba" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="liquid" x2="0" y2="1">
            <stop stopColor="#ff6777" />
            <stop offset=".32" stopColor="#bf0021" />
            <stop offset=".72" stopColor="#ee1536" />
            <stop offset="1" stopColor="#fa4355" stopOpacity=".15" />
          </linearGradient>
          <radialGradient id="wave" gradientUnits="objectBoundingBox" r=".5">
            <stop offset=".79" stopColor="#ce082c" stopOpacity="0" />
            <stop offset=".89" stopColor="#bd0524" stopOpacity=".48" />
            <stop offset=".93" stopColor="white" stopOpacity=".98" />
            <stop offset=".96" stopColor="#ec1838" stopOpacity=".32" />
            <stop offset="1" stopColor="#f46470" stopOpacity="0" />
          </radialGradient>
          <clipPath id="surface"><rect x="-250" y="-300" width="500" height="301" /></clipPath>
        </defs>
        <ellipse className="reflection" rx="108" ry="19" fill="url(#pool)" />
        <g className="waves" fill="url(#wave)">
          {[0, 1, 2, 3].map(i => <ellipse key={i} rx="246" ry="50" style={{ animationDelay: `calc(var(--impact) + ${i * 138}ms)` }}/>)}
        </g>
        <g clipPath="url(#surface)">
          <svg className="fall" x="-100" y="-146" width="200" height="146" viewBox="0 0 200 146">
            <Ruby />
          </svg>
        </g>
        <g fill="url(#liquid)">
          <path className="crown" d="M-72 -26 Q-57 -14 -45 -19 Q-38 1 -21 -4 Q0 6 21 -4 Q38 1 45 -19 Q57 -14 72 -26 Q54 17 0 15 Q-54 17 -72 -26Z"/>
          <path className="rebound" d="M-49 5 C-8 1 -10 -38 0 -38 C10 -38 8 1 49 5 Q0 16 -49 5Z"/>
          {beads.map((style, i) => (
            <g key={i} className="jet" style={style}>
              <circle r={1.1 + i % 4 * .55} />
            </g>
          ))}
        </g>
      </svg>
      <div className="launch-point" aria-hidden="true">
        <svg ref={transfer} viewBox="0 0 200 200" onAnimationEnd={event => {
          if (event.animationName === "fly-home") finish(false);
        }}>
          <Ruby />
        </svg>
      </div>
      <div className="intro-signature">
        <div className="intro-wordmark" lang="en">Rakt <em>Radar</em></div>
        <div className="intro-caption">{START[lang].network}</div>
        <svg className="intro-pulse" viewBox="0 0 240 32" fill="none" aria-hidden="true">
          <path pathLength="1" d="M1 17H85Q89 17 92 13T99 17H107L113 25L121 2L129 30L136 12L141 17H154Q158 17 161 14T168 17H239" />
        </svg>
      </div>
      <button onClick={() => finish(false)}>
        {lang === "hi" ? "आगे बढ़ें" : "Skip intro"}
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 10h14m-6-6 6 6-6 6"/>
        </svg>
      </button>
    </div>
  );
}
