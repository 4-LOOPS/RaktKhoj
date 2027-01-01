import { call, useAction, useData, type City, type Overview } from "./api";
import { CityPicker } from "./city-picker";
import { FAMILY } from "./family-text";
import { START } from "./start-text";
import { memo, useEffect, useRef, useState } from "react";
import { Currents, Masthead, Blood, ErrorNote, Icon, Loading, useLang } from "./ui";
import { Ruby } from "./ruby";
import { Illustration } from "./illustration";
import "./landing.css";

const Signal = memo(function Signal({ labels }: { labels: typeof START.en }) {
  const [paused, setPaused] = useState(false);
  return (
    <div className={paused ? "signal paused" : "signal"}>
      <div className="signal-art" aria-hidden="true">
        <Currents />
        <div className="orbit outer"><i/><i/></div>
        <div className="orbit inner"><i/><i/></div>
        <div className="water">
          <img src="/ruby.jpg" alt="" width="900" height="900" fetchPriority="high"/>
          <div className="reflected-light" />
          <div className="crests"><i/><i/><i/><i/></div>
        </div>
        <svg className="hovering-drop" viewBox="0 0 200 200"><Ruby /></svg>
        {["A+", "O−", "B+"].map((group,i) => (
          <span className={`beacon b${i}`} key={group}><i/>{group}</span>
        ))}
      </div>
      <button className="motion-toggle" aria-label={paused ? labels.play : labels.pause} onClick={() => setPaused(!paused)}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
          <path d={paused ? "M4 2L14 8 4 14Z" : "M4 2h3v12H4zM9 2h3v12H9z"} />
        </svg>
      </button>
    </div>
  );
});

const LAST = "rakt-radar-demo";
const remembered = () => { try { return localStorage.getItem(LAST); } catch { return null; } };

function revealAnswer({ currentTarget }: { currentTarget: HTMLDetailsElement }) {
  if (currentTarget.open && currentTarget.contains(document.activeElement)) {
    currentTarget.scrollIntoView({ block: "nearest" });
  }
}

export function Start() {
  const { busy, error, run } = useAction();
  const { lang, donor } = useLang();
  const t = START[lang];
  const last = remembered();
  const team = location.hash.startsWith("#/team/");
  const [cities, setCities] = useState<City[] | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (cities) heading.current?.focus(); }, [cities]);
  // "Hospital sign in" at the top of every page opens the city list straight away.
  useEffect(() => { if (location.hash === "#/hospital-login") choose(); }, []); // eslint-disable-line react-hooks/exhaustive-deps // the list replaces the button, so focus moves to it
  const [target, setTarget] = useState<"" | "/donors">("");
  const choose = (to: "" | "/donors" = "") => run(async () => { setTarget(to); setCities((await call<{ cities: City[] }>("/cities")).cities); });
  // The donor view shows the same sample data as the last hospital desk, so a request made there reaches these donors.
  const asDonor = () => { if (last) location.hash = `/d/${last}/donors`; else choose("/donors"); };
  const start = (city: string) => run(async () => {
    // The team opens #/team/<key> so that one real message is sent.
    const [, area, key] = location.hash.replace(/^#/, "").split("/");
    const demo = await call<{ run: string }>("/demo", area === "team" && key ? { key: decodeURIComponent(key), city } : { city });
    try { localStorage.setItem(LAST, demo.run); } catch { /* private window */ }
    location.hash = `/d/${demo.run}${target}`;
  });
  return (
    <div className="page start" lang={lang}>
      <div className="opening">
        <div className="intro">
          <p className="kicker">
            <svg width="42" height="22" viewBox="0 0 42 22" fill="none" aria-hidden="true">
              <path d="M1 12h10l4-8 6 15 5-12 3 5h12" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
            </svg>{t.network}
          </p>
          <h1>{t.title} <em>{t.nearby}</em></h1>
          <p className="lead">{t.lead}</p>
          {cities ? (
            <section className="cities" aria-labelledby="choose-city">
              <h2 id="choose-city" tabIndex={-1} ref={heading}>{t.chooseCity}</h2>
              {last && !team && <a className="btn" href={`#/d/${last}${target}`}>{t.goOn}</a>}
              <CityPicker cities={cities} lang={lang} busy={busy} onChoose={start} />
              <p className="quiet">{t.cityHelp} <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{t.credit}</a></p>
              <button className="link" onClick={() => setCities(null)} disabled={busy}>{t.back}</button>
              {busy && <p className="quiet" role="status">{t.ready}</p>}
            </section>
          ) : (
          <div className="actions">
            {!team && <button className="btn main" onClick={() => choose()} disabled={busy}>
              {lang === "hi" ? "अस्पताल लॉगिन" : "Hospital Login"}
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
            </button>}
            {!team && <a className="btn" href="#/donor">{lang === "hi" ? "रक्तदाता बनें" : "Become a Donor"}</a>}
            {team && <button className="btn main" onClick={() => choose()} disabled={busy}>{busy ? t.ready : t.tryDemo}</button>}
            {last && team && <a className="btn" href={`#/d/${last}`}>{t.goOn}</a>}
          </div>
          )}
          {!cities && !team && <nav className="quick-links" aria-label={lang === "hi" ? "और विकल्प" : "More options"}>
            <a href="#/donor">{lang === "hi" ? "डोनर लॉगिन" : "Donor Login"}</a>
            <button className="link" onClick={asDonor} disabled={busy}>{t.asDonor}</button>
            <a href="#/admin">{lang === "hi" ? "एडमिन लॉगिन" : "Admin Login"}</a>
          </nav>}
          <ErrorNote>{error && donor.error(error)}</ErrorNote>
          <p className="quiet">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6"/></svg>
            {t.invented}
          </p>
        </div>
        <Signal labels={t} />
      </div>
      <section className="guide" id="how" tabIndex={-1} aria-label={t.how}>
        <ol className="process">
          {(["hospital", "donors", "phone"] as const).map((name, i) => (
            <li key={name}>
              <details onToggle={revealAnswer}>
                <summary>
                  <span className="step-icon"><Icon name={name} size={26}/></span>
                  <span><small>0{i+1}</small>{t.process[i]}</span>
                  <Icon name="plus" size={18}/>
                </summary>
                <p>{t.walkthrough[i]}</p>
              </details>
            </li>
          ))}
        </ol>
      </section>
      <section className="faq" id="faq" tabIndex={-1} aria-labelledby="faq-heading">
        <h2 id="faq-heading">{t.faq}</h2>
        <div>
          {t.questions.map(([q,a]) => (
            <details key={q} onToggle={revealAnswer}><summary>{q}<Icon name="plus" size={22}/></summary><p>{a}</p></details>
          ))}
        </div>
      </section>
    </div>
  );
}

export function Dashboards() {
  const { lang } = useLang();
  const hi = lang === "hi";
  const roles = [
    ["hospital", "hospital", hi ? "अस्पताल" : "Hospital", hi ? "स्टाफ़ साइन इन, खून माँगें और रक्तदान दर्ज करें" : "Sign in, ask for blood and record donations"],
    ["phone", "donor", hi ? "रक्तदाता" : "Donor", hi ? "जुड़ें, संदेश और रक्तदान देखें" : "Register, answer invitations and view your donations"],
  ] as const;
  return <div className="page hub" lang={lang}>
    <Masthead>
      <h1>{hi ? "अपना डैशबोर्ड चुनें" : "Choose your dashboard"}</h1>
      <p className="lead">{hi ? "एक शहर के लोग एक ही सत्र में काम करते हैं। सत्र 24 घंटे चलता है। केवल नमूना डेटा इस्तेमाल करें।" : "Choose the same city to work together. Each city session lasts 24 hours. Use sample details only."}</p>
    </Masthead>
    <ol className="steps">{roles.map(([icon, role, label, description]) =>
      <li key={role}><a href={`#/choose/${role}`}>
        <Illustration kind={icon} />
        <span className="role-copy"><b>{label}</b>{description}</span>
      </a></li>)}</ol>
    <a className="link" href="#/">{hi ? "होम पर लौटें" : "Back to home"}</a>
  </div>;
}

export function ChooseCity({ role }: { role: string }) {
  const { lang } = useLang();
  const t = START[lang];
  const { data, error } = useData<{ cities: City[] }>("/cities");
  const open = useAction();
  if (!data) return <Loading error={error} lang={lang} />;
  return <div className="page narrow cities" lang={lang}>
    <Masthead>
      <a className="link" href="#/dashboards">{t.back}</a>
      <h1>{t.chooseCity}</h1>
      <p className="quiet">{t.tabs[role === "donor" ? "donors" : role === "hospital" ? "hospital" : "ask"]} · {t.sampleData}</p>
    </Masthead>
    <ErrorNote>{open.error}</ErrorNote>
    <CityPicker cities={data.cities} lang={lang} busy={open.busy} onChoose={city => open.run(async () => {
      const { run } = await call<{ run: string }>("/workspace", { city });
      location.hash = `/roles/${run}/${role}`;
    })} />
    <p className="quiet"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{t.credit}</a></p>
  </div>;
}

export function Hub({ run }: { run: string }) {
  const { data, error } = useData<Overview>(`/runs/${run}`, 4000);
  const { lang } = useLang();
  const t = START[lang];
  if (!data) return <Loading error={error} lang={lang} />;
  const latest = data.requests[0];
  const base = `#/d/${run}`;
  const steps = [
    // One hospital step: make the request, then confirm it on the desk so donors are asked.
    { icon: "hospital", who: t.tabs.hospital, text: t.steps.ask,
      href: !latest || latest.status === "cancelled" ? `${base}/ask` : latest.status === "waiting" ? `${base}/hospital/${latest.id}` : `${base}/hospital`,
      done: Boolean(latest && latest.status !== "waiting" && latest.status !== "cancelled") },
  ] as const;
  const next = steps.findIndex((s) => !s.done);
  return (
    <div className="page hub" lang={lang}>
      <Masthead>
        <h1>{t.youPlay}</h1>
        <p className="lead">{t.order}</p>
      </Masthead>
      {data.city && <p className="quiet city-note">{t.setIn(lang === "hi" ? data.city.hi : data.city.name)} <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{t.credit}</a></p>}
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s.href}>
            <a href={s.href} className={i === next ? "next" : ""}>
              <span className="role-number">{s.done ? <Icon name="check" size={18} /> : `0${i + 1}`}</span>
              <Illustration kind={s.icon} />
              <span className="role-copy"><b>{s.who}</b>{s.text}{s.done && <span className="sr">{t.done}</span>}</span>
            </a>
          </li>
        ))}
      </ol>
      {latest && (
        <a className="btn" href={`${base}/hospital/${latest.id}`}>
          <span>{t.seeBefore} <Blood group={latest.group} /> {t.see(FAMILY[lang].status[latest.status].toLowerCase(), latest.accepted, latest.target)}</span>
        </a>
      )}
      <h2>{t.moreToTry}</h2>
      <div className="more">
        <a className="card" href={`${base}/bridge`}><Icon name="family"/><span><b>{t.bridge}</b><br />{t.bridgeMore}</span></a>
        <a className="card" href={`${base}/results`}><Icon name="chart"/><span><b>{t.results}</b><br />{t.resultsMore}</span></a>
        <a className="card" href={`${base}/proof`}><Icon name="chart"/><span><b>{t.proof}</b><br />{t.proofMore}</span></a>
      </div>
    </div>
  );
}
