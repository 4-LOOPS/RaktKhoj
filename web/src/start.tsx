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
    <div className="page narrow start" lang={lang}>
      {button}
      <h1>{t.title}</h1>
      <p className="lead">{t.lead}</p>
      <button className="btn main" onClick={start} disabled={busy}>{busy ? t.ready : t.tryDemo}</button>
      {last && <a className="btn" href={`#/d/${last}`}>{t.goOn}</a>}
      <ErrorNote>{error && donor.error(error)}</ErrorNote>
      <p className="quiet">{t.invented}</p>
    </div>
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
    <div className="page narrow" lang={lang}>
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
      {!data.staffOnly && <a className="card" href={`${base}/join`}><span><b>{t.join}</b><br />{t.joinMore}</span></a>}
      <a className="card" href={`${base}/bridge`}><span><b>{t.bridge}</b><br />{t.bridgeMore}</span></a>
      <a className="card" href={`${base}/results`}><span><b>{t.results}</b><br />{t.resultsMore}</span></a>
    </div>
  );
}
