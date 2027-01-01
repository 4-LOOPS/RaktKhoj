import "@fontsource-variable/anek-devanagari";
import "@fontsource-variable/anek-latin";
import { StrictMode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { lastSeen } from "./api";
import { createRoot } from "react-dom/client";
import { BridgePage, Bridges } from "./bridge";
import { Chat } from "./chat";
import { Certificate, DonorInbox, DonorReply } from "./donor";
import { Live, NewRequest } from "./family";
import { DonorListPage, Desk } from "./hospital";
import { Join, MyPage } from "./join";
import { ProofPage } from "./proof";
import { ResultsPage } from "./results";
import { Hub, Start } from "./start";
import { START } from "./start-text";
import { finishSignIn, signOut, useSignedIn } from "./signin";
import { ErrorNote, Icon, clock, useLang } from "./ui";
import { DropIntro } from "./drop-intro";
import "./style.css";
import "./motion.css";
import "./workspace.css";
import { subscribeToRoute } from "./navigation";
import { observeReveals } from "./scroll-reveals";
import "./navigation.css";
import "./interactions.css";

const useHash = () => useSyncExternalStore(
  subscribeToRoute,
  () => location.hash.replace(/^#/, "") || "/",
);

function showSection(id: "how" | "faq") {
  const section = document.getElementById(id);
  if (!section) return;
  if (id === "how") section.querySelectorAll("details").forEach(item => { item.open = true; });
  section.focus({ preventScroll: true });
  section.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}

const watchOnline = (f: () => void) => {
  addEventListener("online", f); addEventListener("offline", f);
  return () => { removeEventListener("online", f); removeEventListener("offline", f); };
};

/** Says plainly when the connection is gone, how old the page is, and that nothing is being sent. */
function Connection({ text, locale }: { text: (time: string | null) => string; locale: string }) {
  const online = useSyncExternalStore(watchOnline, () => navigator.onLine);
  const seen = useSyncExternalStore(lastSeen.watch, lastSeen.get);
  return <div role="status" className="offline-note">{!online && text(seen ? clock(new Date(seen).toISOString(), locale) : null)}</div>;
}

function App({ problem }: { problem: string }) {
  const path = useHash();
  const signedIn = useSignedIn();
  const { lang, button } = useLang();
  const t = START[lang];
  const opened = useRef(path); // a sign-in problem shows only until the person moves on
  const [intro, setIntro] = useState(() => path === "/" && !problem && !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const showingIntro = intro && path === "/";
  useEffect(() => {
    if (path !== "/") setIntro(false);
  }, [path]);
  const main = useRef<HTMLElement>(null);
  useEffect(() => observeReveals(main.current!), []);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [path]);

  const [, area, run, view, id] = path.split("/");
  let screen;
  if (area === "a" && run && view === "certificate") screen = <Certificate key={run} code={run} />;
  else if (area === "a" && run && view === "chat") screen = <Chat key={run} code={run} />;
  else if (area === "me" && run) screen = <MyPage key={run} code={run} />;
  else if (area === "a" && run) screen = <DonorReply key={run} code={run} />;
  else if (area === "d" && run) {
    if (view === "ask") screen = <NewRequest run={run} />;
    else if (view === "live" && id) screen = <Live key={id} run={run} id={id} />;
    else if (view === "hospital") screen = <Desk run={run} selected={id} />;
    else if (view === "list") screen = <DonorListPage run={run} requestId={id} />;
    else if (view === "join") screen = <Join run={run} />;
    else if (view === "bridge") screen = id ? <BridgePage key={id} run={run} id={id} /> : <Bridges run={run} />;
    else if (view === "results") screen = <ResultsPage run={run} />;
    else if (view === "proof") screen = <ProofPage run={run} />;
    else if (view === "donors") screen = <DonorInbox run={run} />;
    else screen = <Hub run={run} />;
  } else screen = <Start />;

  const inDemo = area === "d" && run;
  const tab = ["list", "bridge", "results"].includes(view) ? "hospital" : view === "join" ? "donors" : view === "live" ? "ask" : view;
  const tabs = [["ask", t.tabs.ask, "family"], ["hospital", t.tabs.hospital, "hospital"], ["donors", t.tabs.donors, "donors"]] as const;
  const bilingual = [Start, Hub, NewRequest, Live, Join, MyPage, DonorInbox, DonorReply, Certificate, Chat, ProofPage].includes(screen.type);
  return (
    <>
      {showingIntro && <DropIntro lang={lang} finish={setIntro} />}
      <header className="top" lang={lang} inert={showingIntro}>
        <a className="brand" href={inDemo ? `#/d/${run}` : "#/"}>
          <svg width="34" height="40" viewBox="0 0 34 40" aria-hidden="true">
            <path fill="currentColor" d="M17 1C14 5 1 16 1 23a16 16 0 0 0 32 0C33 16 20 5 17 1Z"/>
            <path fill="none" stroke="white" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" d="M6 24h6l3-7 4 13 3-6h6"/>
          </svg>
          Rakt Radar
        </a>
        {screen.type === Start && <div className="landing-links">
          <button onClick={() => showSection("how")}>{t.how}</button>
          <button onClick={() => showSection("faq")}>{t.faq}</button>
        </div>}
        <span className="sample">{t.sampleData}</span>
        {bilingual && button}
        {signedIn && <button className="signout" onClick={signOut}>{t.signOut}</button>}
        {inDemo && (
          <nav aria-label={t.viewAs}>
            {tabs.map(([key, label, icon]) => (
              <a key={key} href={`#/d/${run}/${key}`} aria-current={tab === key ? "page" : undefined}><Icon name={icon} size={20} />{label}</a>
            ))}
          </nav>
        )}
      </header>
      <Connection text={t.offline} locale={lang === "hi" ? "hi-IN" : "en-IN"} />
      <main ref={main} tabIndex={-1} inert={showingIntro}>
        {problem && path === opened.current && <div className="page narrow"><ErrorNote>{problem}</ErrorNote></div>}
        {screen}
      </main>
    </>
  );
}

// Keep the website's own files for weak connections. Not while building on this computer, where files change all the time.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

// Keep one React root and one sign-in callback across development hot updates.
const hot = import.meta.hot;
const root: ReturnType<typeof createRoot> = hot?.data.root ?? createRoot(document.getElementById("root")!);
const signIn: ReturnType<typeof finishSignIn> = hot?.data.signIn ?? finishSignIn();
if (hot) Object.assign(hot.data, { root, signIn });
signIn.then(problem => root.render(<StrictMode><App problem={problem} /></StrictMode>));
