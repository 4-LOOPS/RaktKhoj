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
import { Hub, Start, Dashboards, ChooseCity } from "./start";
import { baseFor, profile, workspace } from "./roles";
import { START } from "./start-text";
import { canSignIn, donorAccount, finishSignIn, signOut, useSignedIn } from "./signin";
import { ErrorNote, Icon, clock, useLang } from "./ui";
import { DropIntro } from "./drop-intro";
import { DonorCertificate, DonorHome, DonorRequest } from "./donor-live";
import { LiveDesk, StockPage } from "./desk-live";
import { AdminPage } from "./admin";
import "./live.css";
import "./style.css";
import "./motion.css";
import "./workspace.css";
import { subscribeToRoute } from "./navigation";
import { observeReveals } from "./scroll-reveals";
import "./navigation.css";
import "./interactions.css";

const useHash = () => useSyncExternalStore(
  subscribeToRoute,
  () => location.hash.replace(/^#/, "").split("?")[0] || "/",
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
  const donorSignedIn = donorAccount.useSignedIn();
  const { lang, button } = useLang();
  const t = START[lang];
  const opened = useRef(path); // a sign-in problem shows only until the person moves on
  // The drop animation plays once, on the first visit to the home page. Never on a link to a request, a search or an alert.
  const [intro, setIntro] = useState(() => {
    let seen = true;
    try { seen = localStorage.getItem("rakt-intro-seen") === "1"; localStorage.setItem("rakt-intro-seen", "1"); } catch { /* storage is off */ }
    return !seen && path === "/" && !problem && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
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
  const inDemo = area === "d" && run && !workspace(run);
  const inRoles = area === "roles" && run && workspace(run);
  const personal = (area === "a" || area === "me") && run && workspace(run.split("~")[0]);
  const dashboard = inRoles || personal || area === "dashboards" || area === "choose";
  const donorCode = inRoles && view === "donor" ? profile(run) : null;
  let screen;
  if (area === "donor" && run === "request" && view) screen = <DonorRequest key={view} id={view} />;
  else if (area === "donor" && run === "certificate" && view) screen = <DonorCertificate index={Number(view)} />;
  else if (area === "donor") screen = <DonorHome view={run} />;
  else if (area === "admin") screen = <AdminPage />;
  else if (area === "hospital-desk") screen = <LiveDesk key={run ?? "queue"} id={run} />;
  else if (area === "stock") screen = <StockPage bankId={run} />;
  else if (area === "a" && run && view === "certificate") screen = <Certificate key={run} code={run} />;
  else if (area === "a" && run && view === "chat") screen = <Chat key={run} code={run} />;
  else if (area === "me" && run) screen = <MyPage key={run} code={run} />;
  else if (area === "a" && run) screen = <DonorReply key={run} code={run} />;
  else if (area === "dashboards") screen = <Dashboards />;
  else if (area === "choose" && ["hospital", "donor"].includes(run)) screen = <ChooseCity key={run} role={run} />;
  else if (inDemo || inRoles) {
    if (view === "ask") screen = <NewRequest key={run} run={run} />;
    else if (inRoles && view === "donor") screen = donorCode ? <MyPage key={donorCode} code={donorCode} /> : <Join key={run} run={run} />;
    else if (inRoles && view === "track" && id) screen = <Live key={path} run={run} id={id} staff />;
    else if (view === "live" && id) screen = <Live key={id} run={run} id={id} />; // the live radar, opened from the desk
    else if (view === "hospital") screen = <Desk run={run} selected={id} />;
    else if (view === "list") screen = <DonorListPage run={run} requestId={id} />;
    else if (inDemo && view === "join") screen = <Join key={run} run={run} />;
    else if (view === "bridge") screen = id ? <BridgePage key={id} run={run} id={id} /> : <Bridges run={run} />;
    else if (view === "results") screen = <ResultsPage run={run} />;
    else if (inDemo && view === "proof") screen = <ProofPage run={run} />;
    else if (inDemo && view === "donors") screen = <DonorInbox run={run} />;
    else screen = inDemo ? <Hub run={run} /> : <Dashboards />;
  } else screen = <Start />;

  // Two separate views of the same sample data: hospital staff see only hospital pages; the donor view
  // (the donors' phones) opens on its own, from the homepage.
  const donorSide = Boolean(inDemo && (view === "donors" || view === "join"));
  const donorPage = area === "donor" || area === "a" || area === "me" || donorSide ||
    (inRoles && view === "donor") || (area === "choose" && run === "donor");
  const tab = ["list", "bridge", "results", "live", "proof"].includes(view) ? "hospital" : view;
  const tabs = donorSide
    ? [["donors", t.tabs.donorPhones, "donors"], ["join", t.tabs.join, "donors"]] as const
    : [["ask", t.tabs.ask, "family"], ["hospital", t.tabs.hospital, "hospital"]] as const;
  const bilingual = [Start, Dashboards, ChooseCity, Hub, NewRequest, Live, Join, MyPage, DonorInbox, DonorReply, Certificate, Chat, ProofPage].includes(screen.type);
  return (
    <>
      {showingIntro && <DropIntro lang={lang} finish={setIntro} />}
      <header className="top" lang={lang} inert={showingIntro}>
        <a className="brand" href={inDemo ? `#/d/${run}${donorSide ? "/donors" : ""}` : "#/"}>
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
        {(inDemo || dashboard) && <span className="sample">{donorSide ? (lang === "hi" ? "रक्तदाता दृश्य · नमूना डेटा" : "Donor view · Sample data") : lang === "hi" ? "नमूना डेटा" : "Sample data"}</span>}
        {bilingual && button}
        {donorPage
          ? donorSignedIn && <button type="button" className="signout donor-signout" onClick={donorAccount.signOut}>{t.signOut}</button>
          : signedIn
          ? <button className="signout" onClick={signOut}>{t.signOut}</button>
          : !dashboard && !donorSide && canSignIn && <a className="signout staff-signin" href="#/hospital-login">{t.staffSignIn}</a>}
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
        {(inRoles || personal) && <div className="role-back">
          <a className="link" href="#/dashboards">{lang === "hi" ? "डैशबोर्ड" : "Dashboards"}</a>
          {inRoles && view === "track" && <a className="link" href={`${baseFor(run)}/hospital/${id}`}>Back to the desk</a>}
          {area === "a" && profile(run.split("~")[0]) && <a className="link" href={`${baseFor(run.split("~")[0])}/donor`}>{lang === "hi" ? "मेरी प्रोफ़ाइल" : "My profile"}</a>}
        </div>}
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
