import { call, useAction, useData, type Overview } from "./api";
import { FAMILY } from "./family-text";
import { START } from "./start-text";
import { Blood, ErrorNote, Icon, Loading, useLang } from "./ui";

const LAST = "rakt-radar-demo";
const remembered = () => { try { return localStorage.getItem(LAST); } catch { return null; } };

export function Start() {
  const { busy, error, run } = useAction();
  const { lang, donor, button } = useLang();
  const t = START[lang];
  const last = remembered();
  const start = () => run(async () => {
    // The team opens #/team/<key> so that one real message is sent.
    const [, area, key] = location.hash.replace(/^#/, "").split("/");
    const demo = await call<{ run: string }>("/demo", area === "team" && key ? { key: decodeURIComponent(key) } : {});
    try { localStorage.setItem(LAST, demo.run); } catch { /* private window */ }
    location.hash = `/d/${demo.run}`;
  });
  return (
    <div className="page start" lang={lang}>
      <div className="intro">
        {button}
        <h1>{t.title}</h1>
        <p className="lead">{t.lead}</p>
        <div className="actions">
          <button className="btn main" onClick={start} disabled={busy}>{busy ? t.ready : t.tryDemo}</button>
          {last && <a className="btn" href={`#/d/${last}`}>{t.goOn}</a>}
        </div>
        <ErrorNote>{error && donor.error(error)}</ErrorNote>
        <p className="quiet">{t.invented}</p>
      </div>
      <Radar />
    </div>
  );
}

/** A quiet picture for big screens: the hospital in the middle and donors on the rings around it. */
function Radar() {
  return (
    <svg className="radar" viewBox="0 0 400 400" aria-hidden="true" focusable="false">
      <circle className="disc" cx="200" cy="200" r="190" />
      <circle cx="200" cy="200" r="190" />
      <circle cx="200" cy="200" r="128" />
      <circle cx="200" cy="200" r="66" />
      <circle className="sweep" cx="200" cy="200" r="190" />
      <circle className="dot" cx="296" cy="116" r="9" />
      <circle className="dot near" cx="140" cy="236" r="9" />
      <circle className="dot" cx="58" cy="146" r="9" />
      <circle className="dot near" cx="262" cy="302" r="9" />
      <circle className="dot" cx="352" cy="252" r="9" />
      <circle className="centre" cx="200" cy="200" r="30" />
      <path className="cross" d="M200 186v28M186 200h28" />
    </svg>
  );
}

export function Hub({ run }: { run: string }) {
  const { data, error } = useData<Overview>(`/runs/${run}`, 4000);
  const { lang, button } = useLang();
  const t = START[lang];
  if (!data) return <Loading error={error} lang={lang} />;
  const latest = data.requests[0];
  const base = `#/d/${run}`;
  const steps = [
    { icon: "family", who: t.tabs.ask, text: t.steps.ask, href: `${base}/ask`, done: Boolean(latest) },
    { icon: "hospital", who: t.tabs.hospital, text: t.steps.hospital, href: `${base}/hospital`, done: Boolean(latest && latest.status !== "waiting" && latest.status !== "cancelled") },
    { icon: "phone", who: t.tabs.donors, text: t.steps.donors, href: `${base}/donors`, done: Boolean(latest && latest.accepted >= latest.target) },
  ] as const;
  const next = steps.findIndex((s) => !s.done);
  return (
    <div className="page hub" lang={lang}>
      {button}
      <h1>{t.youPlay}</h1>
      <p className="lead">{t.order}</p>
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s.icon}>
            <a href={s.href} className={i === next ? "next" : ""}>
              <Icon name={s.done ? "check" : s.icon} size={28} />
              <span><b>{i + 1}. {s.who}</b><br />{s.text}{s.done && <span className="sr">{t.done}</span>}</span>
            </a>
          </li>
        ))}
      </ol>
      {latest && (
        <a className="btn" href={`${base}/live/${latest.id}`}>
          <span>{t.seeBefore} <Blood group={latest.group} /> {t.see(FAMILY[lang].status[latest.status].toLowerCase(), latest.accepted, latest.target)}</span>
        </a>
      )}
      <h2>{t.moreToTry}</h2>
      <div className="more">
        <a className="card" href={`${base}/join`}><span><b>{t.join}</b><br />{t.joinMore}</span></a>
        <a className="card" href={`${base}/bridge`}><span><b>{t.bridge}</b><br />{t.bridgeMore}</span></a>
        <a className="card" href={`${base}/results`}><span><b>{t.results}</b><br />{t.resultsMore}</span></a>
      </div>
    </div>
  );
}
