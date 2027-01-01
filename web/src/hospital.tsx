import { baseFor, workspace } from "./roles";
import { useRef, useState } from "react";
import { call, useAction, useData, type DonorList, type DonorRow, type Overview, type RequestDetail } from "./api";
import { SignIn } from "./signin-page";
import { Masthead, Blood, ErrorNote, Loading, STATUS, day, plain, plural, useStep, when } from "./ui";

export function Desk({ run, selected }: { run: string; selected?: string }) {
  const { data, error, reload } = useData<Overview>(`/runs/${run}`, 3000);
  if (!data) return <Loading error={error} />;
  if (!data.staffAt) return <SignIn />; // the hospital's work always needs a sign-in
  if (data.staffOnly && !data.staffAt.length) {
    return (
      <div className="page narrow">
        <Masthead hospital>
          <h1>Your account is not linked to a hospital</h1>
        </Masthead>
        <p className="lead">You are signed in, but nobody has added you to a hospital yet. Ask the person who manages staff accounts.</p>
      </div>
    );
  }
  const base = baseFor(run);
  if (!data.requests.length) {
    return (
      <div className="page narrow hospital-welcome">
        <Masthead hospital>
          <h1>No blood requests yet</h1>
        </Masthead>
        <p className="lead">When a patient needs blood, make a request here. Nearby donors are asked only after you confirm it.</p>
        {data.staffOnly && <p className="note">You are signed in for {data.staffAt?.join(" and ")}. Requests for other hospitals are not shown.</p>}
        <a className="btn main" href={`${base}/ask`}>Ask for blood</a>
        <a className="btn" href={`${base}/list`}>See the donor list</a>
        <a className="btn" href={`${base}/bridge`}>Blood Bridge for regular patients</a>
      </div>
    );
  }
  const current = data.requests.find((r) => r.id === selected) ?? data.requests.find((r) => r.status === "waiting") ?? data.requests[0];
  const waiting = data.requests.filter((r) => r.status === "waiting").length;
  return (
    <div className="page desk">
      <section>
        <Masthead hospital>
          <h1>{waiting ? `${plural(waiting, "request")} to check` : "No requests to check"}</h1>
        </Masthead>
        {data.requests.map((r) => (
          <a key={r.id} className="card" href={`${base}/hospital/${r.id}`} aria-current={r.id === current.id ? "true" : undefined}>
            <strong><Blood group={r.group} /></strong>
            <span><b>{r.hospital.name}</b><br />{plural(r.units, "unit")}. {STATUS[r.status]}</span>
          </a>
        ))}
      </section>
      <DeskRequest key={current.id} run={run} id={current.id} onChange={reload} />
      <section>
        <a className="btn main" href={`${base}/ask`}>Ask for blood</a>
        <a className="btn" href={`${base}/list/${current.id}`}>See the donor list</a>
        <a className="btn" href={`${base}/results`}>See the results</a>
        <a className="btn" href={`${base}/bridge`}>Blood Bridge for regular patients</a>
        <p className="quiet">{data.staffAt.length ? `Signed in for ${data.staffAt.join(" and ")}.` : "Signed in."} Sign out when you leave a shared computer.</p>
      </section>
    </div>
  );
}

/** What the donor chose to share. The blood centre tests everything again. */
const shared = (c: RequestDetail["coming"][number]) => [
  c.levels?.haemoglobin && `haemoglobin ${c.levels.haemoglobin} g/dL`,
  c.levels?.platelets && `platelets ${c.levels.platelets.toLocaleString("en-IN")} per µL`,
  c.levels?.wbc && `WBC ${c.levels.wbc.toLocaleString("en-IN")} per µL`,
  c.certificate && "has a donation certificate", c.groupUnsure && "not sure of blood group",
].filter(Boolean).join(", ");

const units = (u: Partial<Record<string, number>>) => Object.entries(u).map(([g, n]) => `${g.replace("-", "−")}: ${n}`).join(", ");
/** "40 minutes ago", for a figure a blood centre reported. */
function ago(at: string) {
  const minutes = Math.max(1, Math.round((Date.now() - Date.parse(at)) / 60000));
  return minutes < 60 ? `${plural(minutes, "minute")} ago` : `${plural(Math.round(minutes / 60), "hour")} ago`;
}

function DeskRequest({ run, id, onChange }: { run: string; id: string; onChange: () => void }) {
  const path = `/runs/${run}/requests/${id}`;
  const { data: r, error, reload } = useData<RequestDetail>(path, 2000);
  const act = useAction();
  const panel = useRef<HTMLElement>(null);
  useStep(r && `${r.status} ${r.coming.filter((c) => c.outcome).length}`, panel);
  if (!r) return <Loading error={error} />;
  const post = (action: string, body = {}) => act.run(async () => {
    try { await call(`${path}/${action}`, body); } finally { reload(); onChange(); }
  });
  const canRecord = ["asking", "enough", "none_left"].includes(r.status);
  return (
    <section className="panel" ref={panel} tabIndex={-1} aria-label="Selected request">
      <h2>{r.status === "waiting" ? "Check before donors are asked" : STATUS[r.status]}</h2>
      <dl>
        <div><dt>Blood group</dt><dd><Blood group={r.group} /></dd></div>
        <div><dt>Component</dt><dd>Red cells</dd></div>
        <div><dt>Units</dt><dd>{r.units}</dd></div>
        <div><dt>{r.giveBy ? "Treatment on" : "Needed by"}</dt><dd>{r.giveBy ? day(r.neededBy.slice(0, 10)) : when(r.neededBy)}</dd></div>
        {r.giveBy && <div><dt>Donors give by</dt><dd>{day(r.giveBy)}</dd></div>}
        <div><dt>Hospital</dt><dd>{r.hospital.name}</dd></div>
        <div><dt>Donors to find</dt><dd>{r.target} ({r.units} plus 1 spare)</dd></div>
      </dl>
      {r.status === "waiting" ? <>
        <p className="note">Match the group and units with the doctor's blood request slip before you confirm.</p>
        <button className="btn main" disabled={act.busy} onClick={() => post("confirm")}>{act.busy ? "Starting…" : "Confirm and find blood"}</button>
        <p className="quiet">{r.giveBy ? "Donors are asked to give by the date above." : "Nearby blood centres are checked first. Donors are asked only if none reports enough stock."}</p>
        <button className="btn" disabled={act.busy} onClick={() => post("cancel")}>Cancel request</button>
        {(r.group === "O+" || r.group === "O-") && <>
          <p className="quiet">A rare Bombay (Oh) patient's report can show group O. Ordinary O blood cannot be given to them.</p>
          <button className="btn" disabled={act.busy} onClick={() => confirm("Mark this patient as Bombay (Oh)? Only do this if your lab has confirmed it. Only Bombay donors will then be asked.") && post("bombay")}>
            Lab confirmed Bombay (Oh) blood group</button>
        </>}
      </> : <a className={r.status === "stock" ? "btn" : "btn main"} href={`${baseFor(run)}/${workspace(run) ? "track" : "live"}/${r.id}`}>See the live request</a>}

      {r.rare && <p className="note strong"><b>Bombay (Oh) blood.</b> Every Bombay donor within 300 km is asked at once. Call the regional blood centre and a rare donor registry now as well.</p>}
      {r.fromStock && <p className="note"><b>Kept at {r.fromStock.name}:</b> {units(r.fromStock.units)}. Arrange collection on {r.fromStock.phone} (sample number).</p>}
      {r.stock?.length > 0 && <>
        <h3>Blood centres within 25 km</h3>
        <p className="quiet">Sample stock: real blood centres, invented figures. In real use, what each centre last reported. Call to confirm before you choose.</p>
        {r.stock.map((c) => (
          <div className="row arrival" key={c.id}>
            <span><b>{c.name}</b>, about {c.km} km<br />{units(c.units)}
              <small>{c.old ? `Old figure, from ${ago(c.updatedAt)}. Call to check` : `Updated ${ago(c.updatedAt)}`}{!c.old && !c.enough && `. Not enough for ${plural(r.units, "unit")}`}</small></span>
            {c.enough && <button className="small" disabled={act.busy} onClick={() => post("stock", { centreId: c.id })}
              aria-label={`Get the blood from ${c.name}`}>Get it here</button>}
          </div>
        ))}
        {r.status === "stock" && <button className="btn" disabled={act.busy} onClick={() => post("ask-anyway")}>Ask donors instead</button>}
      </>}

      {r.coming.length > 0 && <>
        <h3>Donor arrivals</h3>
        <p className="quiet">{r.donated} of {plural(r.units, "donation")} recorded.</p>
        {r.coming.map((c) => (
          <div className="row arrival" key={c.donorId}>
            <span className="badge"><Blood group={c.group} /></span>
            <span><b>{c.name}</b><br />{c.outcome === "donated" ? "Donated. Now resting" : c.outcome === "no-show" ? "Did not come" : c.outcome === "withdrew" ? "Can no longer come" : c.onWay ? "On the way" : `About ${c.km} km away`}
              {shared(c) && <small>Donor said, not checked: {shared(c)}</small>}</span>
            {!c.outcome && canRecord && <span className="pair">
              <button disabled={act.busy} aria-label={`${c.name} donated`} onClick={() => post("arrivals", { donorId: c.donorId, outcome: "donated" })}>Donated</button>
              <button disabled={act.busy} aria-label={`${c.name} did not come`} onClick={() => post("arrivals", { donorId: c.donorId, outcome: "no-show" })}>Did not come</button>
            </span>}
          </div>
        ))}
      </>}
      <ErrorNote>{act.error}</ErrorNote>
    </section>
  );
}

export function DonorListPage({ run, requestId }: { run: string; requestId?: string }) {
  const { data, error, status, reload } = useData<DonorList>(`/runs/${run}/donors${requestId ? `?request=${requestId}` : ""}`, 5000);
  const [show, setShow] = useState<"ready" | "skipped">("skipped");
  const act = useAction();
  if (status === 401) return <SignIn />;
  if (!data) return <Loading error={error} />;
  const ready = data.donors.filter((d) => !d.reason);
  const skipped = data.donors.filter((d) => d.reason);
  const list = show === "ready" ? ready : skipped;
  const reason = (d: DonorRow) => d.reason
    ? d.reason.until ? `Resting until ${day(d.reason.until)}` : d.reason.text
    : d.missed >= 2 ? "Ready. Asked later, as recent messages were missed" : "Ready to be asked";
  const fixable = (d: DonorRow) => d.reason?.code === "bad-number" || d.reason?.code === "unconfirmed";
  return (
    <div className="page narrow donor-list">
      <Masthead hospital>
        <a className="link" href={`${baseFor(run)}/hospital${requestId ? `/${requestId}` : ""}`}>Back to the desk</a>
        <h1>{data.group ? `Donors for ${plain(data.group)}` : "All donors"}</h1>
      </Masthead>
      <p className="lead">The list checks itself, so nobody is asked when they cannot give.</p>
      <div className="choices two" role="group" aria-label="Show">
        <button aria-pressed={show === "skipped"} onClick={() => setShow("skipped")}>Not asked now ({skipped.length})</button>
        <button aria-pressed={show === "ready"} onClick={() => setShow("ready")}>Ready ({ready.length})</button>
      </div>
      <ErrorNote>{act.error}</ErrorNote>
      {list.map((d) => (
        <div className="row" key={d.id}>
          <span className="badge"><Blood group={d.group} /></span>
          <span><b>{d.name}</b>, about {d.km} km{d.joined && " (just joined)"}<br />{reason(d)}</span>
          {fixable(d) && <button className="small" disabled={act.busy} aria-label={`${d.name}'s number works`}
            onClick={() => act.run(async () => { await call(`/runs/${run}/donors/${d.id}/confirm`, {}); reload(); })}>Number works</button>}
        </div>
      ))}
      {!list.length && <p className="quiet">Nobody here right now.</p>}
    </div>
  );
}
