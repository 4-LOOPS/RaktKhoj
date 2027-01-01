import { baseFor, workspace } from "./roles";
import { useEffect, useState } from "react";
import { call, newKey, useAction, useData, type Bridge, type Group, type Overview, type Turn } from "./api";
import { HospitalChoice } from "./hospital-choice";
import { SignIn } from "./signin-page";
import { Masthead, Blood, ErrorNote, Icon, Loading, STATUS, dateIn, day, plain, plural } from "./ui";

const GROUPS: Group[] = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];

export function Bridges({ run }: { run: string }) {
  const { data, error } = useData<Overview>(`/runs/${run}`);
  const [group, setGroup] = useState<Group>("B+");
  const [everyDays, setEvery] = useState(20);
  const [firstDate, setFirst] = useState(dateIn(7));
  const [hospital, setHospital] = useState("");
  const [key] = useState(newKey);
  const send = useAction();
  if (!data) return <Loading error={error} />;
  if (!data.staffAt) return <SignIn />; // the hospital's work always needs a sign-in
  const hospitals = data.staffOnly ? data.hospitals.filter((h) => data.staffAt?.includes(h.name)) : data.hospitals;
  const hospitalId = hospital || hospitals[0]?.id;
  const submit = () => send.run(async () => {
    const { id } = await call<{ id: string }>(`/runs/${run}/bridges`, { group, everyDays, firstDate, hospitalId, key });
    location.hash = `${baseFor(run)}/bridge/${id}`;
  });
  return (
    <div className="page narrow bridges">
      <Masthead>
        <a className="link" href={`${baseFor(run)}/hospital`}><Icon name="back" />Back to the desk</a>
        <h1>Blood Bridge</h1>
      </Masthead>
      <p className="lead">Some patients, such as many people with thalassemia, need blood every few weeks. A group of 8 to 10 donors takes turns, so the family does not have to search each time.</p>
      {data.bridges.map((b) => (
        <a key={b.id} className="card" href={`${baseFor(run)}/bridge/${b.id}`}>
          <strong><Blood group={b.group} /></strong><span><b>{b.hospital}</b><br />See the turns</span></a>
      ))}
      <h2>{data.bridges.length ? "Start another group" : "Start a group"}</h2>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <fieldset>
          <legend>Patient's blood group</legend>
          <div className="choices four">
            {GROUPS.map((g) => <label key={g}><input type="radio" name="group" checked={group === g} onChange={() => setGroup(g)} /><span><Blood group={g} /></span></label>)}
          </div>
          {!workspace(run) && <p className="quiet">To try it, choose B+. It has enough invented donors.</p>}
        </fieldset>
        <fieldset>
          <legend>How often is blood needed?</legend>
          <div className="choices three">
            {[15, 20, 30].map((n) => <label key={n}><input type="radio" name="every" checked={everyDays === n} onChange={() => setEvery(n)} /><span>Every {n} days</span></label>)}
          </div>
        </fieldset>
        <label className="field">Next treatment date
          <input type="date" required min={dateIn(3)} max={dateIn(30)} value={firstDate} onChange={(e) => setFirst(e.target.value)} /></label>
        <HospitalChoice hospitals={hospitals} chosen={hospitalId} onChoose={setHospital} legend="Which hospital?" />
        <ErrorNote>{send.error}</ErrorNote>
        <button className="btn main" disabled={send.busy}>{send.busy ? "Finding donors…" : "Find the group"}</button>
      </form>
      <p className="note">{workspace(run) ? "Only donors who signed up for regular donations in this city can take turns."
        : "Here, the invented donors agree at once. In real use, each donor is asked first, and a doctor decides who is a good match for this patient."}</p>
    </div>
  );
}

export function BridgePage({ run, id }: { run: string; id: string }) {
  const path = `/runs/${run}/bridges/${id}`;
  const { data, error, status, reload } = useData<Bridge>(path, 4000);
  const [latest, setLatest] = useState<Bridge>(); // show a change at once, without waiting for the next update
  useEffect(() => { setLatest(data); }, [data]);
  const b = latest ?? data;
  const [news, setNews] = useState("");
  const act = useAction();
  if (status === 401) return <SignIn />;
  if (!b) return <Loading error={error} />;
  const change = (turn: Turn, action: "skip" | "donated" | "ask") => act.run(async () => {
    setNews("");
    try {
      const now = await call<Bridge>(`${path}/turns`, { date: turn.date, action, donorId: turn.donor?.id });
      setLatest(now);
      const same = now.turns.find((t) => t.date === turn.date);
      if (action === "ask" && same?.request) { location.hash = `${baseFor(run)}/hospital/${same.request.id}`; return; }
      setNews(action === "donated" ? `Recorded. ${turn.donor?.name} is now resting.`
        : same?.donor ? `${same.donor.name} now takes the turn on ${day(turn.date)}.` : `Nobody left in the group can take the turn on ${day(turn.date)}.`);
    } finally { reload(); }
  });
  const active = b.members.filter((m) => !m.away).length;
  const empty = b.turns.filter((t) => !t.done && !t.donor && !t.request).length;
  return (
    <div className="page narrow bridge-page">
      <Masthead>
        <a className="link" href={`${baseFor(run)}/bridge`}><Icon name="back" />All Blood Bridge groups</a>
        <h1>{plain(b.group)} group at {b.hospital}</h1>
      </Masthead>
      <p className="lead">1 unit every {b.everyDays} days. {plural(active, "donor")} taking turns.</p>
      {active < b.atLeast && <p className="note"><b>This group is small.</b> Aim for {b.atLeast} to 10 donors, so that illness or travel does not leave a gap.</p>}
      {empty > 0 && <p className="error">{plural(empty, "turn")} without a donor.</p>}
      <p className={news ? "note" : "sr"} role="status">{news}</p>
      <ErrorNote>{act.error}</ErrorNote>

      <section className="bridge-turns" aria-labelledby="bridge-turns">
      <h2 id="bridge-turns">Turns</h2>
      <p className="quiet">Each donor gives blood 2 days before the treatment, to leave time for testing. Nobody gives before their rest time ends.</p>
      <ol className="turns">
        {b.turns.map((t) => (
          <li key={t.date} className={t.done ? "done" : t.next ? "next" : ""}>
            <b>{day(t.date)}{t.next && " (next)"}</b>
            {t.done ? <p><Icon name="check" size={18} /> {t.donor ? `${t.donor.name} gave blood` : "A donor from outside the group gave blood"}</p>
              : t.request ? <p>Asking donors outside the group: {STATUS[t.request.status].toLowerCase()}. <a href={`${baseFor(run)}/hospital/${t.request.id}`}>See the request</a></p>
              : t.donor ? <p>{t.donor.name} gives by {day(t.giveBy)}.{t.backup ? ` Backup: ${t.backup.name}.` : " No backup."}</p>
              : <p><b>Nobody in the group can give in time.</b>{!t.canAsk && " You can ask others from 30 days before."}</p>}
            {!t.done && <div className="pair">
              {t.next && t.donor && <button disabled={act.busy} onClick={() => change(t, "donated")}>{t.donor.name} gave blood</button>}
              {t.donor && <button disabled={act.busy} aria-label={`${t.donor.name} cannot come on ${day(t.date)}`} onClick={() => change(t, "skip")}>Cannot come</button>}
              {t.canAsk && <button disabled={act.busy} onClick={() => change(t, "ask")}>Ask donors outside the group</button>}
            </div>}
          </li>
        ))}
      </ol>
      <p className="quiet">With sample data, recording a turn pretends that its day has come.</p>
      </section>

      <section className="bridge-group" aria-labelledby="bridge-group">
      <h2 id="bridge-group">The group</h2>
      {b.members.map((m) => (
        <div className="row" key={m.id}>
          <span className="badge"><Blood group={b.group} /></span>
          <span><b>{m.name}</b>, about {m.km} km{m.joined && " (just joined)"}<br />
            {m.away ?? [m.restUntil && `Resting until ${day(m.restUntil)}`, m.turnOn ? `Next gives by ${day(m.turnOn)}` : "No turn yet"].filter(Boolean).join(". ")}</span>
        </div>
      ))}
      {b.canAdd.map((d) => (
        <button key={d.id} className="btn" disabled={act.busy} onClick={() => act.run(async () => { setLatest(await call<Bridge>(`${path}/members`, { donorId: d.id })); setNews(`${d.name} joined the group.`); reload(); })}>
          Add {d.name} to the group</button>
      ))}
      </section>
      <p className="note">Never pay a donor. A doctor decides who is a good match for a patient who needs blood regularly.</p>
    </div>
  );
}
