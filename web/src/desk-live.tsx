// Live mode, staff side: the hospital asks for blood and follows its requests; a blood bank keeps its own stock.
import { useState } from "react";
import { call, newKey, useAction, useData } from "./api";
import { COMPONENTS, STOCK_TEXT, type Bank, type Component } from "./live-api";
import { staff } from "./signin";
import { Blood, ErrorNote, Icon, Loading, clock, plain } from "./ui";

const GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Oh+", "Oh-"];
const URGENT: Record<string, string> = { now: "Right now", today: "Today", planned: "Planned" };
const STATUS: Record<string, string> = {
  pending: "Starting", approved: "Made (not asking donors)", asking: "Asking donors",
  enough: "Enough donors", none_left: "All nearby donors asked", closed: "Closed", cancelled: "Cancelled", rejected: "Rejected",
};
interface Row { id: string; status: string; urgency: string; group: string; component: Component; units: number; neededBy: string; createdAt: string; waitingMinutes?: number }
interface Queue { hospitals: { id: string; name: string }[]; outreach: string; active: Row[]; history: Row[] }

const inHours = (h: number) => {
  const d = new Date(Date.now() + h * 3600e3);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16); // for a datetime-local field
};

/** The hospital asks for blood. Making it is the confirmation: nearby donors are asked at once, nearest first. */
function NewRequest({ hospitals, onMade }: { hospitals: { id: string; name: string }[]; onMade: () => void }) {
  const act = useAction();
  const blank = () => ({ hospitalId: hospitals[0]?.id ?? "", group: "", component: "red-cells" as Component, units: 2, urgency: "today",
    neededBy: inHours(6), patientRef: "", hospitalRef: "", contactName: "", contactPhone: "", key: newKey() });
  const [f, setF] = useState(blank);
  const set = (k: string, v: string | number) => setF((x) => ({ ...x, [k]: v }));
  const submit = () => act.run(async () => {
    const { id } = await call<{ id: string }>("/staff/live/desk", { ...f, neededBy: new Date(f.neededBy).toISOString() });
    setF(blank()); onMade();
    location.hash = `#/hospital-desk/${id}`;
  });
  return (
    <section aria-labelledby="new"><h2 id="new">Ask for blood</h2>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {hospitals.length > 1 && <label>Hospital<select value={f.hospitalId} onChange={(e) => set("hospitalId", e.target.value)}>
          {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>}
        <label>Blood group (confirmed by your lab)<select required value={f.group} onChange={(e) => set("group", e.target.value)}>
          <option value="" disabled>Choose</option>{GROUPS.map((g) => <option key={g} value={g}>{g.startsWith("Oh") ? `Bombay (${g})` : plain(g)}</option>)}</select></label>
        <label>Component<select value={f.component} onChange={(e) => set("component", e.target.value)}>{COMPONENTS.map((c) => <option key={c.id} value={c.id}>{c.en}</option>)}</select></label>
        <label>Units<input type="number" min={1} max={10} required value={f.units} onChange={(e) => set("units", Number(e.target.value))} /></label>
        <label>How urgent<select value={f.urgency} onChange={(e) => set("urgency", e.target.value)}>{Object.entries(URGENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Needed by<input type="datetime-local" required value={f.neededBy} min={inHours(0)} max={inHours(24 * 30)} onChange={(e) => set("neededBy", e.target.value)} /></label>
        <label>Patient reference (initials or bed, no name)<input value={f.patientRef} maxLength={12} onChange={(e) => set("patientRef", e.target.value)} /></label>
        <label>Your requisition number (optional)<input value={f.hospitalRef} maxLength={40} onChange={(e) => set("hospitalRef", e.target.value)} /></label>
        <label>Where donors should come (ward or desk)<input value={f.contactName} maxLength={60} onChange={(e) => set("contactName", e.target.value)} /></label>
        <label>Desk phone for donors who said yes<input type="tel" value={f.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} /></label>
        <button className="btn big" disabled={act.busy || !f.group}>{act.busy ? "Starting…" : "Ask nearby donors"}</button>
        <ErrorNote>{act.error}</ErrorNote>
        <p className="quiet">The nearest willing donors are asked first, a few at a time. Anyone who gave blood recently, is paused or has a number that does not work is skipped. Asking stops once enough say yes, plus one spare.</p>
      </form>
    </section>
  );
}

function StaffSignIn() {
  return (
    <div className="page narrow">
      <h1>Hospital and blood bank staff</h1>
      <p>Sign in to ask nearby donors for blood, manage your blood stock and see donors who are coming.</p>
      {staff.canSignIn ? <div className="stack">
        <button className="btn big" onClick={() => staff.signIn()}>Sign in</button>
        <button className="btn ghost big" onClick={() => staff.signIn("#/hospital-desk", true)}>Create a staff account</button>
      </div> : <p className="note">Staff sign-in is not set up on this website.</p>}
      <p className="quiet">A new account opens nothing by itself. After you create it, you ask to join your hospital or blood bank, and the Rakt Radar team calls the hospital to check before giving access. Every staff account uses a code from an authenticator app too.</p>
      <p className="quiet">Only want to look around? Open the <a href="#/hospital-login">hospital desk with sample data</a>.</p>
    </div>
  );
}

export function LiveDesk({ id }: { id?: string }) {
  const signedIn = staff.useSignedIn();
  if (!signedIn) return <StaffSignIn />;
  return id ? <DeskRequest id={id} /> : <DeskQueue />;
}

const Line = ({ r }: { r: Row }) => (
  <a className="row desk-row" href={`#/hospital-desk/${r.id}`}>
    <span className="badge">{r.group === "unknown" ? "?" : <Blood group={r.group} />}</span>
    <span><b>{r.units} {r.units === 1 ? "unit" : "units"} · {COMPONENTS.find((c) => c.id === r.component)?.en}</b> · <span className={`pill ${r.urgency === "now" ? "bad" : "quiet"}`}>{URGENT[r.urgency]}</span><br />
      {STATUS[r.status] ?? r.status} · needed by {new Date(r.neededBy).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
</span>
  </a>
);

function DeskQueue() {
  const { data, error, status, reload } = useData<Queue>("/staff/live/queue", 10000);
  if (status === 401) return <StaffSignIn />;
  if (status === 403) return <JoinRequest />;
  if (!data) return <div className="page narrow"><Loading error={error} /></div>;
  return (
    <div className="page desk-live">
      <header className="step-head">
        <p className="quiet">Staff desk</p>
        <h1>{data.hospitals.map((h) => h.name).join(" and ")}</h1>
        {data.outreach !== "on" && <p className="note">Donor outreach is <b>{data.outreach === "off" ? "off" : "inbox only"}</b> on this website. {data.outreach === "off" ? "Making a request does not ask any donor yet." : "Matched donors see requests on their own page; no notifications are sent."}</p>}
      </header>
      <div className="dash-grid">
        <NewRequest hospitals={data.hospitals} onMade={reload} />
        <section aria-labelledby="a"><h2 id="a">Active ({data.active.length})</h2>
          {!data.active.length && <p className="quiet">No open requests.</p>}
          <ul className="place-list">{data.active.map((r) => <li key={r.id}><Line r={r} /></li>)}</ul></section>
        <section aria-labelledby="h"><h2 id="h">History</h2>
          <ul className="place-list">{data.history.map((r) => <li key={r.id}><Line r={r} /></li>)}</ul></section>
      </div>
    </div>
  );
}

interface Desk extends Row {
  hospital: { id: string; name: string }; contact: { name: string | null; phone: string | null }; patientRef: string | null;
  hospitalRef: string | null; componentNote: string | null; reason?: string; outreach: string;
  accepted: number; target: number; donated: number; radius: number | null; wave: number;
  events: { at: string; text: string; kind: string }[];
  donors: { ref: string; km: number; state: string; delivery: string; attempts: { via: string; result: string; at: string }[]; eta: number | null; name: string | null; phone: string | null; canMessage: boolean }[];
  messages: { at: string; from: "hospital" | "donor"; ref: string; text: string }[];
  banks: Bank[];
}
const DELIVERY: Record<string, string> = {
  queued: "Queued", sending: "Sending", dashboard: "Only on their page", "provider-accepted": "Push service accepted", shown: "Shown on their device",
  "telegram-sent": "Sent by Telegram", failed: "Failed",
};

function DeskRequest({ id }: { id: string }) {
  const { data, error, reload, status } = useData<Desk>(`/staff/live/desk/${id}`, 8000);
  const act = useAction();
  const [note, setNote] = useState({ ref: "", text: "" });
  if (status === 401) return <StaffSignIn />;
  if (!data) return <div className="page narrow"><Loading error={error} /></div>;
  const post = (path: string, body: object = {}) => act.run(async () => { await call(`/staff/live/desk/${id}/${path}`, body); reload(); });
  return (
    <div className="page desk-live">
      <a className="link" href="#/hospital-desk"><Icon name="back" />All requests</a>
      <header className="step-head">
        <p className="quiet">Request {data.id} · made {clock(data.createdAt)} · <span className={`pill ${data.urgency === "now" ? "bad" : "quiet"}`}>{URGENT[data.urgency]}</span></p>
        <h1>{data.group === "unknown" ? "Group unknown" : <Blood group={data.group} />} · {data.units} {data.units === 1 ? "unit" : "units"} · {COMPONENTS.find((c) => c.id === data.component)?.en}</h1>
        <p className="status-line">{STATUS[data.status]}</p>
      </header>
      <ErrorNote>{act.error}</ErrorNote>
      <div className="dash-grid">
        <section aria-labelledby="who"><h2 id="who">Request details</h2>
          <dl className="facts">
            <dt>Patient</dt><dd>{data.patientRef ?? "—"}</dd>
            <dt>Hospital request no.</dt><dd>{data.hospitalRef ?? "—"}</dd>
            <dt>Needed by</dt><dd>{new Date(data.neededBy).toLocaleString("en-IN")}</dd>
            <dt>Donors come to</dt><dd>{data.contact.name ?? "—"}{data.contact.phone && <> · <a href={`tel:${data.contact.phone}`}>{data.contact.phone}</a></>}</dd>
            {data.componentNote && <><dt>Component note</dt><dd>{data.componentNote}</dd></>}
          </dl>
        </section>
        <section aria-labelledby="donors"><h2 id="donors">Donors ({data.accepted} of {data.target} needed said yes)</h2>
          {data.radius && <p className="quiet">Asked within {data.radius} km, round {data.wave}.</p>}
          <table className="table"><thead><tr><th>Donor</th><th>Distance</th><th>Answer</th><th>Message</th><th></th></tr></thead><tbody>
            {data.donors.map((d) => <tr key={d.ref}>
              <td data-label="Donor">{d.name ? `${d.name} (${d.ref})` : d.ref}{d.phone && <><br /><a href={`tel:${d.phone}`}>{d.phone}</a></>}</td><td data-label="Distance">{d.km} km</td>
              <td data-label="Answer">{d.state}{d.eta ? `, ${d.eta} min` : ""}</td><td data-label="Message" title={d.attempts.map((a) => `${a.via}: ${a.result}`).join(", ")}>{DELIVERY[d.delivery] ?? d.delivery}</td>
              <td>{["yes", "on-way", "arrived"].includes(d.state) && <span className="choices-row">
                {d.state !== "arrived" && <button className="btn ghost small" onClick={() => post("donors", { ref: d.ref, outcome: "arrived" })}>Arrived</button>}
                <button className="btn small" onClick={() => post("donors", { ref: d.ref, outcome: "donated" })}>Gave blood</button>
                <button className="btn ghost small" onClick={() => post("donors", { ref: d.ref, outcome: "no-show" })}>Didn't come</button></span>}</td>
            </tr>)}</tbody></table>
          <div className="choices-row">
            {data.status === "asking" && <button className="btn ghost" onClick={() => post("stop")}>Stop asking donors</button>}
            {!["closed", "cancelled", "rejected"].includes(data.status) && <button className="btn ghost" onClick={() => { if (confirm("Close this request? Donors still coming are told they're not needed.")) post("close"); }}>Close request</button>}
          </div>
        </section>
        {(data.messages.length > 0 || data.donors.some((d) => d.canMessage)) && <section aria-labelledby="msgs"><h2 id="msgs">Messages with donors</h2>
          <ol className="events">{data.messages.map((m, i) => <li key={i}><time>{clock(m.at)}</time> <b>{m.from === "hospital" ? `You to ${m.ref}` : m.ref}:</b> {m.text}</li>)}</ol>
          {data.donors.some((d) => d.canMessage) && <form className="stack" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await call(`/staff/live/desk/${id}/message`, note); setNote((n) => ({ ...n, text: "" })); reload(); }); }}>
            <label>To<select required value={note.ref} onChange={(e) => setNote((n) => ({ ...n, ref: e.target.value }))}><option value="" disabled>Choose a donor</option>
              {data.donors.filter((d) => d.canMessage).map((d) => <option key={d.ref} value={d.ref}>{d.name ? `${d.name} (${d.ref})` : d.ref}</option>)}</select></label>
            <label>Message<input value={note.text} maxLength={500} onChange={(e) => setNote((n) => ({ ...n, text: e.target.value }))} /></label>
            <button className="btn ghost small" disabled={act.busy || !note.ref || !note.text.trim()}>Send</button>
          </form>}
          <p className="quiet">Only donors who said yes and allowed messages can be written to.</p>
        </section>}
        <section aria-labelledby="banks"><h2 id="banks">Blood banks near you</h2>
          <ul className="place-list">{data.banks.map((b) => <li key={b.id} className="place-card"><div><b>{b.name}</b><p className="quiet">{b.km} km · <span className={`pill ${STOCK_TEXT[b.state].tone}`}>{STOCK_TEXT[b.state].en}</span>{b.units !== null && ` · ${b.units} units`}</p></div>
            {b.phone && <a className="btn ghost small" href={`tel:${b.phone}`}>Call</a>}</li>)}</ul>
        </section>
        <section aria-labelledby="log"><h2 id="log">Activity</h2>
          <ol className="events">{[...data.events].reverse().map((e, i) => <li key={i} className={e.kind}><time>{clock(e.at)}</time> {e.text}</li>)}</ol></section>
      </div>
    </div>
  );
}

interface Application { placeId: string; placeName: string; kind: string; status: string; reason: string | null; at: string }
interface Found { id: string; name: string; city: string; state: string; kind: string }

/** A staff account with no hospital yet: ask to join one. The team checks it by phone and grants access by hand. */
function JoinRequest() {
  const { data, reload } = useData<{ applications: Application[] }>("/staff/live/apply");
  const act = useAction();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [place, setPlace] = useState<{ id: string; name: string } | null>(null);
  const [f, setF] = useState({ name: "", role: "", phone: "", registration: "", note: "" });
  const search = () => act.run(async () => {
    setFound((await call<{ places: Found[] }>(`/live/places/search?${new URLSearchParams({ q })}`)).places);
  });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const apps = data?.applications ?? [];
  // A demo hospital works only on the sample-data desk; this page is for real hospitals.
  const demoPlace = apps.find((a) => a.status === "approved" && a.kind === "demo");
  const openDemo = () => act.run(async () => {
    const { run } = await call<{ run: string }>("/demo", { city: "delhi" }); // a real city, with real hospital and blood bank names
    location.hash = `/d/${run}`;
  });
  return (
    <div className="page narrow desk-live">
      <h1>Ask to join your hospital</h1>
      <p>Your staff account works, but it isn't linked to a hospital or blood bank yet. Tell us where you work. The Rakt Radar team calls the place's own number to check, then gives you access. Sign in again after that.</p>
      {apps.length > 0 && <section><h2>Your requests</h2><ul className="events">{apps.map((a) => <li key={a.placeId}>
        <b>{a.placeName}</b>: {a.status === "waiting" ? "waiting for the team to check" : a.status === "approved" ? (a.kind === "demo" ? "approved, for the sample-data desk" : "approved. Sign out and sign in again") : `not approved${a.reason ? ` (${a.reason})` : ""}`}</li>)}</ul></section>}
      {demoPlace && <div className="note">
        <p><b>You are staff of {demoPlace.placeName}.</b> This place belongs to the hospital desk with sample data: real hospital and blood bank names, with invented donors, phone numbers and stock. This page is for staff of real hospitals, so it still asks where you work.</p>
        <button className="btn main" disabled={act.busy} onClick={openDemo}>Open the hospital desk with sample data</button>
      </div>}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (place) act.run(async () => { await call("/staff/live/apply", { placeId: place.id, ...f }); setPlace(null); reload(); }); }}>
        <fieldset><legend>Where do you work?</legend>
          <div className="inline"><label>Name of the hospital or blood bank<input value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <button type="button" className="btn small" disabled={q.trim().length < 3} onClick={search}>Search</button></div>
          <ul className="place-list">{found.slice(0, 12).map((p) => <li key={p.id}><button type="button" className="row" aria-pressed={place?.id === p.id} onClick={() => setPlace(p)}>
            <Icon name={p.kind === "bank" ? "drop" : "hospital"} size={20} /><span><b>{p.name}</b><br />{p.kind === "bank" ? "Blood bank" : "Hospital"} · {p.city}</span></button></li>)}</ul>
          <div className="choices-row">
            <button type="button" className="btn ghost small" aria-pressed={place?.id === "city"} onClick={() => setPlace({ id: "city", name: "Sample desk: first hospital" })}>Sample desk: first hospital</button>
            <button type="button" className="btn ghost small" aria-pressed={place?.id === "lakeside"} onClick={() => setPlace({ id: "lakeside", name: "Sample desk: second hospital" })}>Sample desk: second hospital</button>
          </div>
          {place && <p className="status-line">Chosen: {place.name}</p>}
        </fieldset>
        <label>Your full name<input required autoComplete="name" value={f.name} onChange={(e) => set("name", e.target.value)} /></label>
        <label>Your role (for example, blood bank technician)<input required value={f.role} onChange={(e) => set("role", e.target.value)} /></label>
        <label>Work phone the team can call<input required type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></label>
        <label>Staff or registration number (optional)<input value={f.registration} onChange={(e) => set("registration", e.target.value)} /></label>
        <label>Anything else (optional)<textarea maxLength={300} value={f.note} onChange={(e) => set("note", e.target.value)} /></label>
        <ErrorNote>{act.error}</ErrorNote>
        <button className="btn big" disabled={!place || act.busy}>Send my request</button>
      </form>
      <BankLinks />
    </div>
  );
}

function BankLinks() {
  return <p className="quiet">Blood bank staff: open <a href="#/stock">your stock page</a>.</p>;
}


interface StockView { bank: { id: string; name: string }; items: { component: Component; group: string; units: number; reserved: number; status: string; updatedAt: string; state: string; low: boolean }[]; history: { component: string; group: string; units: number; status: string }[] }

export function StockPage({ bankId }: { bankId?: string }) {
  const signedIn = staff.useSignedIn();
  if (!signedIn) return <StaffSignIn />;
  return bankId ? <Stock id={bankId} /> : <MyBanks />;
}

function MyBanks() {
  const { data, error } = useData<{ places: { id: string; kind: string; name: string; city: string }[] }>("/staff/live/mine");
  if (!data) return <div className="page narrow"><Loading error={error} /></div>;
  const banks = data.places.filter((p) => p.kind === "bank");
  if (banks.length === 1) { location.replace(`#/stock/${banks[0].id}`); return null; }
  return (
    <div className="page narrow">
      <h1>Blood bank stock</h1>
      {!banks.length && <p>Your account isn't linked to a blood bank. Ask the Rakt Radar team to add you.</p>}
      <ul className="place-list">{banks.map((b) => <li key={b.id}><a className="row" href={`#/stock/${b.id}`}><Icon name="drop" size={20} /><span><b>{b.name}</b><br />{b.city}</span></a></li>)}</ul>
    </div>
  );
}

function Stock({ id }: { id: string }) {
  const { data, error, reload, status } = useData<StockView>(`/staff/live/stock/${id}`);
  const act = useAction();
  const [component, setComponent] = useState<Component>("red-cells");
  const [draft, setDraft] = useState<Record<string, string>>({});
  if (status === 401) return <StaffSignIn />;
  if (status === 403) return <div className="page narrow"><p>Your account can't change this blood bank's stock.</p></div>;
  if (!data) return <div className="page narrow"><Loading error={error} /></div>;
  const row = (g: string) => data.items.find((i) => i.component === component && i.group === g);
  const save = () => act.run(async () => {
    const items = Object.entries(draft).filter(([, v]) => v !== "").map(([g, v]) => ({ component, group: g, units: Number(v) }));
    await call(`/staff/live/stock/${id}`, { items });
    setDraft({}); reload();
  });
  return (
    <div className="page desk-live">
      <header className="step-head"><p className="quiet">Blood bank stock</p><h1>{data.bank.name}</h1>
        <p className="quiet">Hospitals nearby see these figures with the time you entered them. After 6 hours they show "Call to confirm", after 24 hours "Information outdated".</p></header>
      <div className="seg wrap">{COMPONENTS.map((c) => <button key={c.id} aria-pressed={component === c.id} onClick={() => setComponent(c.id)}>{c.en}</button>)}</div>
      <table className="table"><thead><tr><th>Group</th><th>Units now</th><th>Reserved</th><th>Updated</th><th>New figure</th><th></th></tr></thead><tbody>
        {GROUPS.map((g) => { const r = row(g); return <tr key={g} className={r?.low ? "low" : ""}>
          <td data-label="Group"><Blood group={g} /></td><td data-label="Units now">{r?.units ?? "—"}{r?.low && <span className="pill warn">Low</span>}</td><td data-label="Reserved">{r?.reserved ?? 0}</td>
          <td data-label="Updated">{r ? `${new Date(r.updatedAt).toLocaleString("en-IN")} (${STOCK_TEXT[r.state as keyof typeof STOCK_TEXT]?.en ?? r.state})` : "Never entered"}</td>
          <td data-label="New figure"><input aria-label={`New units for ${g}`} inputMode="numeric" className="short" value={draft[g] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [g]: e.target.value.replace(/\D/g, "") }))} /></td>
          <td>{r && <span className="choices-row">
            <button className="btn ghost small" onClick={() => act.run(async () => { await call(`/staff/live/stock/${id}/reserve`, { component, group: g, units: 1 }); reload(); })}>Reserve 1</button>
            {r.reserved > 0 && <button className="btn ghost small" onClick={() => act.run(async () => { await call(`/staff/live/stock/${id}/reserve`, { component, group: g, units: 1, release: true }); reload(); })}>Release 1</button>}
            <button className="btn ghost small" onClick={() => act.run(async () => { await call(`/staff/live/stock/${id}`, { items: [{ component, group: g, units: r.units, unavailable: r.status !== "unavailable" }] }); reload(); })}>{r.status === "unavailable" ? "Mark available" : "Mark unavailable"}</button>
          </span>}</td></tr>; })}
      </tbody></table>
      <ErrorNote>{act.error}</ErrorNote>
      <button className="btn big" onClick={save} disabled={act.busy || !Object.values(draft).some((v) => v !== "")}>Save new figures</button>
      <section><h2>Recent changes</h2><ol className="events">{data.history.map((h, i) => <li key={i}>{h.component} {plain(h.group)}: {h.units} ({h.status})</li>)}</ol></section>
    </div>
  );
}
