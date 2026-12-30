import { call, useAction, useData, type Overview } from "./api";
import { Blood, ErrorNote, Icon, Loading, STATUS } from "./ui";

const LAST = "rakt-radar-demo";
const remembered = () => { try { return localStorage.getItem(LAST); } catch { return null; } };

export function Start() {
  const { busy, error, run } = useAction();
  const last = remembered();
  const start = () => run(async () => {
    // The team opens #/team/<key> so that one real message is sent.
    const [, area, key] = location.hash.replace(/^#/, "").split("/");
    const demo = await call<{ run: string }>("/demo", area === "team" && key ? { key: decodeURIComponent(key) } : {});
    try { localStorage.setItem(LAST, demo.run); } catch { /* private window */ }
    location.hash = `/d/${demo.run}`;
  });
  return (
    <div className="page narrow start">
      <h1>Find a blood donor nearby, without calling everyone</h1>
      <p className="lead">A hospital confirms the need. We ask a few suitable donors at a time, and stop as soon as enough say yes.</p>
      <button className="btn main" onClick={start} disabled={busy}>{busy ? "Getting ready…" : "Try the demo"}</button>
      {last && <a className="btn" href={`#/d/${last}`}>Continue my last demo</a>}
      <ErrorNote>{error}</ErrorNote>
      <p className="quiet">No sign-up. Every person and hospital here is invented, and no message is sent to anyone.</p>
    </div>
  );
}

export function Hub({ run }: { run: string }) {
  const { data, error } = useData<Overview>(`/runs/${run}`, 4000);
  if (!data) return <Loading error={error} />;
  const latest = data.requests[0];
  const base = `#/d/${run}`;
  const steps = [
    { icon: "family", who: "Family", text: "Ask for blood", href: `${base}/ask`, done: Boolean(latest) },
    { icon: "hospital", who: "Hospital", text: "Confirm the request is real", href: `${base}/hospital`, done: Boolean(latest && latest.status !== "waiting" && latest.status !== "cancelled") },
    { icon: "phone", who: "Donors", text: "Answer as the donors", href: `${base}/donors`, done: Boolean(latest && latest.accepted >= latest.target) },
  ] as const;
  const next = steps.findIndex((s) => !s.done);
  return (
    <div className="page narrow">
      <h1>You play all three people</h1>
      <p className="lead">Follow the steps in order. Switch person at any time with the buttons at the top.</p>
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s.who}>
            <a href={s.href} className={i === next ? "next" : ""}>
              <Icon name={s.done ? "check" : s.icon} size={28} />
              <span><b>{i + 1}. {s.who}</b><br />{s.text}{s.done && <span className="sr"> (done)</span>}</span>
            </a>
          </li>
        ))}
      </ol>
      {latest && (
        <a className="btn" href={`${base}/live/${latest.id}`}>
          <span>See the <Blood group={latest.group} /> request: {STATUS[latest.status].toLowerCase()}, {latest.accepted} of {latest.target} said yes</span>
        </a>
      )}
      <h2>More to try</h2>
      {!data.staffOnly && <a className="card" href={`${base}/join`}><span><b>Become a donor</b><br />Join, pause or delete yourself</span></a>}
      <a className="card" href={`${base}/bridge`}><span><b>Blood Bridge</b><br />Donors take turns for a regular patient</span></a>
      <a className="card" href={`${base}/results`}><span><b>Results</b><br />See what happened in this demo</span></a>
    </div>
  );
}
