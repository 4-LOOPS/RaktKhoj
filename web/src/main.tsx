import "@fontsource-variable/anek-devanagari";
import "@fontsource-variable/anek-latin";
import { StrictMode, useEffect, useRef, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { BridgePage, Bridges } from "./bridge";
import { Chat } from "./chat";
import { Certificate, DonorInbox, DonorReply } from "./donor";
import { Live, NewRequest } from "./family";
import { DonorListPage, Desk } from "./hospital";
import { Join, MyPage } from "./join";
import { ResultsPage } from "./results";
import { Hub, Start } from "./start";
import { START } from "./start-text";
import { finishSignIn, signOut, useSignedIn } from "./signin";
import { ErrorNote, Icon, useLang } from "./ui";
import "./style.css";

const useHash = () => useSyncExternalStore(
  (f) => { addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); },
  () => location.hash.replace(/^#/, "") || "/",
);

function App({ problem }: { problem: string }) {
  const path = useHash();
  const signedIn = useSignedIn();
  const { lang } = useLang();
  const t = START[lang];
  const opened = useRef(path); // a sign-in problem shows only until the person moves on
  const main = useRef<HTMLElement>(null);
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
    else if (view === "donors") screen = <DonorInbox run={run} />;
    else screen = <Hub run={run} />;
  } else screen = <Start />;

  const inDemo = area === "d" && run;
  const tab = ["list", "bridge", "results"].includes(view) ? "hospital" : view === "join" ? "donors" : view === "live" ? "ask" : view;
  const tabs = [["ask", t.tabs.ask], ["hospital", t.tabs.hospital], ["donors", t.tabs.donors]];
  return (
    <>
      <header className="top" lang={lang}>
        <a className="brand" href={inDemo ? `#/d/${run}` : "#/"}><Icon name="drop" size={28} />Rakt Radar</a>
        <span className="sample">{t.sampleData}</span>
        {signedIn && <button className="signout" onClick={signOut}>{t.signOut}</button>}
        {inDemo && (
          <nav aria-label={t.viewAs}>
            {tabs.map(([key, label]) => (
              <a key={key} href={`#/d/${run}/${key}`} aria-current={tab === key ? "page" : undefined}>{label}</a>
            ))}
          </nav>
        )}
      </header>
      <main ref={main} tabIndex={-1}>
        {problem && path === opened.current && <div className="page narrow"><ErrorNote>{problem}</ErrorNote></div>}
        {screen}
      </main>
    </>
  );
}

finishSignIn().then((problem) => createRoot(document.getElementById("root")!)
  .render(<StrictMode><App problem={problem} /></StrictMode>));
