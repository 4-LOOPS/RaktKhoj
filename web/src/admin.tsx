// The Rakt Radar team's page: check who asked to join a hospital or blood bank, then give or refuse access.
// Only staff accounts in the "admins" group can open it; the backend checks this on every call.
import { useState } from "react";
import { call, useAction, useData } from "./api";
import { staff } from "./signin";
import { ErrorNote, Loading } from "./ui";

interface Application {
  id: string; name: string; role: string; phone: string; email: string | null; registration: string | null; note: string | null;
  placeId: string; placeName: string; kind: string; city: string | null; status: "waiting" | "approved" | "rejected";
  reason: string | null; at: string; decidedAt: string | null;
}

const when = (at: string) => new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
/** A web search for the place's own published number, so the check never relies on the number the person typed. */
const lookUp = (a: Application) => `https://www.google.com/search?q=${encodeURIComponent(`${a.placeName} ${a.city ?? ""} phone number`)}`;

export function AdminPage() {
  const signedIn = staff.useSignedIn();
  if (!signedIn) {
    return (
      <div className="page narrow">
        <h1>Admin login</h1>
        <p>For the Rakt Radar team only. Sign in with your staff account to check who asked to join a hospital or blood bank.</p>
        {staff.canSignIn ? <button className="btn big" onClick={() => staff.signIn("#/admin")}>Sign in</button>
          : <p className="note">Staff sign-in is not set up on this website.</p>}
        <p className="quiet">Hospital staff should use <a href="#/hospital-desk">Hospital Login</a> instead.</p>
      </div>
    );
  }
  return <Requests />;
}

function Requests() {
  const { data, error, status, reload } = useData<{ applications: Application[] }>("/staff/live/admin/applications", 30000);
  if (status === 403) {
    return (
      <div className="page narrow">
        <h1>This account is not an admin</h1>
        <p>You are signed in, but this account is not on the Rakt Radar team. Hospital staff should use <a href="#/hospital-desk">Hospital Login</a>.</p>
      </div>
    );
  }
  if (!data) return <div className="page narrow"><Loading error={error} /></div>;
  const waiting = data.applications.filter((a) => a.status === "waiting");
  const decided = data.applications.filter((a) => a.status !== "waiting");
  return (
    <div className="page desk-live">
      <header className="step-head">
        <p className="quiet">Admin</p>
        <h1>Staff who asked to join ({waiting.length} waiting)</h1>
        <p className="note">Before approving, find the hospital's <b>own</b> phone number (not the one the person typed) and call to check that this person works there in this role.</p>
      </header>
      <section aria-labelledby="w">
        <h2 id="w">Waiting</h2>
        {!waiting.length && <p className="quiet">No one is waiting.</p>}
        <ul className="place-list">{waiting.map((a) => <li key={a.id}><Waiting a={a} onDone={reload} /></li>)}</ul>
      </section>
      <section aria-labelledby="d">
        <h2 id="d">Decided</h2>
        {!decided.length && <p className="quiet">Nothing decided yet.</p>}
        <ul className="place-list">{decided.map((a) => (
          <li key={a.id} className="place-card"><div>
            <b>{a.name}</b> ({a.role}) for {a.placeName}
            <p className="quiet"><span className={`pill ${a.status === "approved" ? "good" : "bad"}`}>{a.status === "approved" ? "Approved" : "Refused"}</span>
              {a.decidedAt && ` · ${when(a.decidedAt)}`}{a.reason && ` · ${a.reason}`}</p>
          </div></li>))}</ul>
      </section>
    </div>
  );
}

function Waiting({ a, onDone }: { a: Application; onDone: () => void }) {
  const act = useAction();
  const [reason, setReason] = useState("");
  const decide = (action: "approve" | "reject") => act.run(async () => {
    await call("/staff/live/admin/applications/decide", { id: a.id, action, reason });
    onDone();
  });
  return (
    <div className="place-card stack">
      <div>
        <b>{a.name}</b> · {a.role}
        <p>{a.placeName}{a.city && `, ${a.city}`} <span className="quiet">({a.kind === "bank" ? "blood bank" : a.kind === "demo" ? "sample-desk hospital" : "hospital"})</span></p>
        <dl className="facts">
          <dt>Work phone they gave</dt><dd><a href={`tel:${a.phone}`}>{a.phone}</a></dd>
          <dt>Email</dt><dd>{a.email ?? "—"}</dd>
          {a.registration && <><dt>Registration</dt><dd>{a.registration}</dd></>}
          {a.note && <><dt>Note</dt><dd>{a.note}</dd></>}
          <dt>Asked</dt><dd>{when(a.at)}</dd>
        </dl>
        {a.kind !== "demo" && <a className="link" href={lookUp(a)} target="_blank" rel="noreferrer">Find {a.placeName}'s own phone number</a>}
        {a.kind === "demo" && <p className="quiet">A sample-desk hospital: there is nobody to call. Approve only someone you know.</p>}
      </div>
      <div className="choices-row">
        <button className="btn" disabled={act.busy}
          onClick={() => confirm(`Approve ${a.name} for ${a.placeName}? Only do this after checking with the hospital.`) && decide("approve")}>Approve</button>
      </div>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); decide("reject"); }}>
        <label>Refuse, with the reason they will see<input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></label>
        <button className="btn ghost small danger" disabled={act.busy || !reason.trim()}>Refuse</button>
      </form>
      <ErrorNote>{act.error}</ErrorNote>
    </div>
  );
}
