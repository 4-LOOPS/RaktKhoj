import { baseFor, workspace } from "./roles";
import { useData, type Results } from "./api";
import { SignIn } from "./signin-page";
import { Masthead, Blood, Icon, Loading, STATUS, plural } from "./ui";

const time = (seconds: number | null) => seconds === null ? "Not yet"
  : seconds < 90 ? plural(seconds, "second") : seconds < 5400 ? plural(Math.round(seconds / 60), "minute") : plural(Math.round(seconds / 3600), "hour");

export function ResultsPage({ run }: { run: string }) {
  const { data: r, error, status } = useData<Results>(`/runs/${run}/results`, 5000);
  if (status === 401) return <SignIn />;
  if (!r) return <Loading error={error} />;
  const { asked, saidYes, came, didNotCome } = r.totals;
  return (
    <div className="page narrow results">
      <Masthead art="results">
        <a className="link" href={`${baseFor(run)}/hospital`}><Icon name="back" />Back to the desk</a>
        <h1>{workspace(run) ? "Hospital results" : "Results of this demo"}</h1>
      </Masthead>
      <p className="lead">{workspace(run) ? "Requests and donations recorded for your hospital in this sample session." : "Counted only from what you did here, with invented people. These are not results from real patients."}</p>
      <dl>
        <div><dt>Donors asked</dt><dd>{asked}</dd></div>
        <div><dt>Said yes</dt><dd>{saidYes}</dd></div>
        <div><dt>Gave blood</dt><dd>{came}</dd></div>
        <div><dt>Said yes, then did not come</dt><dd>{didNotCome}</dd></div>
        <div><dt>Found in blood centre stock</dt><dd>{r.totals.fromStock}</dd></div>
        {r.bridges > 0 && <div><dt>Blood Bridge turns completed</dt><dd>{r.bridgeTurnsDone}</dd></div>}
      </dl>
      <h2>Each request</h2>
      {!r.requests.length && <p className="quiet">No request has been confirmed yet.</p>}
      <div className="request-list">
      {r.requests.map((q) => (
        <section className="panel" key={q.id}>
          <h3><Blood group={q.group} />, {plural(q.units, "unit")}, {q.hospital}</h3>
          <p className="quiet">{STATUS[q.status]}</p>
          <dl>
            <div><dt>First yes after</dt><dd>{time(q.firstYes)}</dd></div>
            <div><dt>Enough donors after</dt><dd>{time(q.enough)}</dd></div>
            <div><dt>Asked, said yes, gave</dt><dd>{q.asked}, {q.saidYes}, {q.came}</dd></div>
          </dl>
        </section>
      ))}
      </div>
      {!workspace(run) && <a className="btn" href={`#/d/${run}/proof`}>Compare with calling everyone, using hundreds of invented requests</a>}
      {!workspace(run) && r.waitSeconds < 300 && <p className="note">The demo waits {r.waitSeconds} seconds before asking farther away. Real use would wait about 5 minutes, and real people take longer to answer.</p>}
    </div>
  );
}
