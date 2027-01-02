// Live mode, donor side: a permanent account, availability, devices, and answering a request.
import { useEffect, useState } from "react";
import { call, useAction, useData, type City } from "./api";
import { directions, hereNow, placeName, type Component, type Point } from "./live-api";
import { donorAccount } from "./signin";
import { Blood, ErrorNote, Icon, Loading, clock, plain } from "./ui";

const GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Oh+", "Oh-", "unknown"];
const RADII = [2, 5, 10, 15, 25, 50];
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

interface Profile {
  name: string; email: string | null; phone: string | null; birthDate: string; sex: "M" | "F" | "other"; group: string; weightOk: boolean;
  lastDonation: string | null; nextDonation: string | null; city: string | null; locality: string | null; pin: string | null; place: Point | null;
  maxKm: number; preferredHospitals: string[]; regular: boolean; channels: { push?: boolean; telegram?: boolean; email?: boolean };
  quiet: { from: string; to: string } | null; availability: { mode: string; confirmedAt: string; dates?: string[]; until?: string | null } | null;
  available: boolean; paused: boolean; eligibility: { ok: boolean; code?: string; text: string; until?: string };
  consent: { matching: string | null }; sharePhone: boolean; referral: string; referredCount: number;
  telegram: boolean; telegramReady: boolean; outreach: string; sampleDesk: boolean;
  donations: { date: string; hospital?: string; recordedBy: string }[]; devices: { id: string; label: string; addedAt: string; lastOkAt: string | null }[];
  requests: { requestId: string; at: string; state: string; km: number; group: string; component: Component; units: number; hospital: string; neededBy: string }[];
  openRequest: string | null; badges: string[]; rulesReviewed: boolean;
}
type MeView = { registered: true; profile: Profile } | { registered: false; email: string | null };

function SignInFirst({ why }: { why: string }) {
  return (
    <div className="page narrow donor-live">
      <h1>Donor account</h1>
      <p>{why}</p>
      {donorAccount.canSignIn ? <div className="choices-row">
        {donorAccount.googleEnabled && <>
          <button className="btn ghost big" onClick={donorAccount.googleSignIn}>Sign in with Google</button>
          <p className="quiet">Already registered? Sign in with your password first, then connect Google under Account and privacy using the same Gmail address.</p>
        </>}
        <button className="btn big" onClick={() => donorAccount.signIn()}>Sign in</button>
        <button className="btn ghost big" onClick={() => donorAccount.signIn(location.hash, true)}>Create an account</button>
      </div> : <p className="note">Donor sign-in is not set up on this website yet.</p>}
      <p className="quiet">You sign in on Amazon's secure page with your email. We never see your password. Forgot it? Use "Forgot your password?" on that page.</p>
      <p className="quiet">Only want to try things out? Open the <a href="#/hospital-login">hospital desk with sample data</a>. It uses invented donors.</p>
    </div>
  );
}

export function DonorHome({ view }: { view?: string }) {
  const signedIn = donorAccount.useSignedIn();
  if (!signedIn) return <SignInFirst why="Register once and stay on the donor list, on any device. We ask only for what a blood centre needs to decide whether to ask you." />;
  return <DonorSignedIn view={view} />;
}

function DonorSignedIn({ view }: { view?: string }) {
  const { data, error, status, reload } = useData<MeView>("/donor/me");
  if (status === 401) return <SignInFirst why="Your sign-in has ended. Please sign in again." />;
  if (!data) return <div className="page narrow"><Loading error={error} /></div>;
  if (!data.registered || view === "edit") return <ProfileForm old={data.registered ? data.profile : null} done={() => { location.hash = "#/donor"; reload(); }} />;
  return <Dashboard p={data.profile} reload={reload} />;
}

function ProfileForm({ old, done }: { old: Profile | null; done: () => void }) {
  const [f, setF] = useState({
    name: old?.name ?? "", birthDate: old?.birthDate ?? "", sex: old?.sex ?? "", group: old?.group ?? "", weightOk: old?.weightOk ?? false,
    lastDonation: old?.lastDonation ?? "", city: old?.city ?? "", locality: old?.locality ?? "", pin: old?.pin ?? "", phone: old?.phone ?? "",
    maxKm: old?.maxKm ?? 10, regular: old?.regular ?? false, sharePhone: old?.sharePhone ?? false, bombayConfirmed: false,
    push: old?.channels.push !== false, quietOn: Boolean(old?.quiet), quietFrom: old?.quiet?.from ?? "22:00", quietTo: old?.quiet?.to ?? "07:00",
    consent: Boolean(old), place: old?.place ?? null as Point | null, custom: !RADII.includes(old?.maxKm ?? 10),
  });
  const [where, setWhere] = useState("");
  const save = useAction();
  const { data: cities } = useData<{ cities: { id: string; name: string; state: string; lat: number; lon: number }[] }>("/live/cities");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const referredBy = new URLSearchParams(location.hash.split("?")[1] ?? "").get("ref") ?? undefined;
  const locate = () => save.run(async () => {
    try {
      const p = await hereNow();
      set("place", { lat: p.lat, lon: p.lon });
      setWhere((await placeName(p, "en")) ?? "Location set");
    } catch (e) {
      throw new Error((e as Error).message === "denied" ? "Location is blocked. Allow it in your browser settings, or ask a friend to set it later." : "Could not find your location. Try again.");
    }
  });
  const submit = () => save.run(async () => {
    await call("/donor/me", {
      ...f, maxKm: Number(f.maxKm), channels: { push: f.push }, quiet: f.quietOn ? { from: f.quietFrom, to: f.quietTo } : null, referredBy,
    });
    done();
  });
  return (
    <div className="page narrow donor-live">
      <h1>{old ? "Edit your donor profile" : "Become a donor"}</h1>
      <p className="quiet">Your exact address is never stored: your place is rounded to about 1 km. The hospital sees your name only after you say yes, and your number only if you choose to share it.</p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label>Full name<input required autoComplete="name" value={f.name} onChange={(e) => set("name", e.target.value)} /></label>
        <label>Date of birth<input required type="date" value={f.birthDate} onChange={(e) => set("birthDate", e.target.value)} /></label>
        <fieldset><legend>Sex (sets the gap between donations: 3 months for men, 4 for women)</legend>
          <div className="seg">{[["M", "Male"], ["F", "Female"], ["other", "Other"]].map(([v, l]) => <button type="button" key={v} aria-pressed={f.sex === v} onClick={() => set("sex", v as "M")}>{l}</button>)}</div>
        </fieldset>
        <fieldset><legend>Blood group</legend>
          <div className="groups small">{GROUPS.map((g) => <button type="button" key={g} aria-pressed={f.group === g} onClick={() => set("group", g)}>{g === "unknown" ? "I don't know" : g.startsWith("Oh") ? `Bombay (${g})` : plain(g)}</button>)}</div>
          {f.group === "unknown" && <p className="quiet fine">You will not be matched until you add your group. A blood centre can test it when you give.</p>}
          {f.group.startsWith("Oh") && !old?.group.startsWith("Oh") && <label className="check"><input type="checkbox" checked={f.bombayConfirmed} onChange={(e) => set("bombayConfirmed", e.target.checked)} />A laboratory report confirms my Bombay group.</label>}
        </fieldset>
        <label className="check"><input type="checkbox" checked={f.weightOk} onChange={(e) => set("weightOk", e.target.checked)} />I weigh at least 45 kg.</label>
        <label>Last donation (if any)<input type="date" value={f.lastDonation} max={new Date().toISOString().slice(0, 10)} onChange={(e) => set("lastDonation", e.target.value)} /></label>
        <fieldset><legend>Your approximate location</legend>
          <button type="button" className="btn ghost" onClick={locate} disabled={save.busy}><Icon name="drop" size={18} />{f.place ? "Update my location" : "Use my current location"}</button>
          {f.place && <p className="quiet fine">{where || `Set near ${f.place.lat.toFixed(2)}, ${f.place.lon.toFixed(2)}`}</p>}
          <label>Or choose your city (we use its centre)<select value="" onChange={(e) => {
            const c = cities?.cities.find((x) => x.id === e.target.value);
            if (c) { setF((x) => ({ ...x, place: { lat: c.lat, lon: c.lon }, city: c.name })); setWhere(`Centre of ${c.name}`); }
          }}><option value="">—</option>{cities?.cities.map((c) => <option key={c.id} value={c.id}>{c.name}, {c.state}</option>)}</select></label>
          <label>City<input value={f.city} onChange={(e) => set("city", e.target.value)} autoComplete="address-level2" /></label>
          <label>Locality<input value={f.locality} onChange={(e) => set("locality", e.target.value)} /></label>
          <label>PIN code<input inputMode="numeric" maxLength={6} value={f.pin} onChange={(e) => set("pin", e.target.value.replace(/\D/g, ""))} autoComplete="postal-code" /></label>
        </fieldset>
        <fieldset><legend>How far can you travel to donate?</legend>
          <div className="seg wrap">{RADII.map((k) => <button type="button" key={k} aria-pressed={!f.custom && f.maxKm === k} onClick={() => setF((x) => ({ ...x, maxKm: k, custom: false }))}>{k} km</button>)}
            <button type="button" aria-pressed={f.custom} onClick={() => set("custom", true)}>Custom</button></div>
          {f.custom && <label>Kilometres<input type="number" min={1} max={100} value={f.maxKm} onChange={(e) => set("maxKm", Number(e.target.value))} /></label>}
        </fieldset>
        <label>Phone (optional, shared only if you allow it)<input type="tel" autoComplete="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={f.sharePhone} onChange={(e) => set("sharePhone", e.target.checked)} />After I say yes to a request, the hospital may see my phone number.</label>
        <label className="check"><input type="checkbox" checked={f.regular} onChange={(e) => set("regular", e.target.checked)} />I'd like to give regularly (for example, for a thalassaemia patient's Blood Bridge).</label>
        <label className="check"><input type="checkbox" checked={f.push} onChange={(e) => set("push", e.target.checked)} />Send me notifications on my devices.</label>
        <label className="check"><input type="checkbox" checked={f.quietOn} onChange={(e) => set("quietOn", e.target.checked)} />Quiet hours (only emergencies "right now" notify me then)</label>
        {f.quietOn && <div className="inline"><label>From<input type="time" value={f.quietFrom} onChange={(e) => set("quietFrom", e.target.value)} /></label><label>To<input type="time" value={f.quietTo} onChange={(e) => set("quietTo", e.target.value)} /></label></div>}
        {!old && <label className="check"><input type="checkbox" checked={f.consent} onChange={(e) => set("consent", e.target.checked)} />I agree to be matched with nearby requests that a hospital has confirmed, and to be contacted about them. I can withdraw at any time.</label>}
        <p className="quiet fine">Rakt Radar only connects people. The blood centre checks every donor again before any donation.</p>
        <ErrorNote>{save.error}</ErrorNote>
        <button className="btn big" disabled={save.busy || !f.place || (!old && !f.consent)}>{old ? "Save" : "Join as a donor"}</button>
      </form>
    </div>
  );
}

const MODES: [string, string][] = [["now", "Available now"], ["today", "Available today"], ["week", "Available this week"], ["dates", "On chosen dates"], ["any", "Usually available"], ["away", "Unavailable for now"]];

function Dashboard({ p, reload }: { p: Profile; reload: () => void }) {
  const act = useAction();
  const post = (path: string, body: object = {}) => act.run(async () => { await call(path, body); reload(); });
  const [dates, setDates] = useState("");
  const [until, setUntil] = useState("");
  const [gave, setGave] = useState("");
  const invite = `${location.origin}/#/donor?ref=${p.referral}`;
  const open = p.requests.filter((r) => ["asked", "yes", "on-way"].includes(r.state));
  return (
    <div className="page donor-live dashboard-live">
      <header className="step-head">
        <p className="quiet">Donor account</p>
        <h1>Hello, {p.name.split(" ")[0]}</h1>
        <p className="pills"><span className="pill"><Blood group={p.group === "unknown" ? "?" : p.group} /></span>
          <span className={`pill ${p.available ? "good" : "quiet"}`}>{p.available ? "Available" : p.paused ? "Paused" : "Not available now"}</span>
          <span className={`pill ${p.eligibility.ok ? "good" : "warn"}`}>{p.eligibility.ok ? "Can be asked" : p.eligibility.text}{p.eligibility.until && ` until ${day(p.eligibility.until)}`}</span></p>
        {!p.consent.matching && <p className="note">You have turned off matching, so no requests reach you. <button className="link" onClick={() => post("/donor/me/consent", { matching: true })}>Turn it back on</button></p>}
      </header>
      <ErrorNote>{act.error}</ErrorNote>
      <div className="dash-grid">
        <section aria-labelledby="incoming">
          <h2 id="incoming">Requests for you</h2>
          {!open.length && <p className="quiet">None right now. A hospital must confirm a request before it reaches you.</p>}
          <ul className="place-list">{open.map((r) => (
            <li key={r.requestId}><a className="row" href={`#/donor/request/${r.requestId}`}><Icon name="drop" size={20} />
              <span><b><Blood group={r.group} /> · {r.units} {r.units === 1 ? "unit" : "units"}</b> at {r.hospital}<br />{r.km} km · {r.state === "asked" ? "Waiting for your answer" : r.state === "yes" ? "You said yes" : "On your way"}</span></a></li>
          ))}</ul>
        </section>
        <section aria-labelledby="avail">
          <h2 id="avail">Availability</h2>
          {p.availability && <p className="quiet fine">Last confirmed {new Date(p.availability.confirmedAt).toLocaleString("en-IN")}</p>}
          <div className="seg wrap">{MODES.map(([m, l]) => <button key={m} aria-pressed={p.availability?.mode === m} disabled={act.busy}
            onClick={() => m === "dates" || m === "away" ? null : post("/donor/me/availability", { mode: m })}>{l}</button>)}</div>
          <form className="inline" onSubmit={(e) => { e.preventDefault(); post("/donor/me/availability", { mode: "dates", dates: dates.split(",").map((d) => d.trim()) }); }}>
            <label>Dates<input type="date" value={dates} onChange={(e) => setDates(e.target.value)} /></label><button className="btn small" disabled={!dates}>Set</button>
          </form>
          <form className="inline" onSubmit={(e) => { e.preventDefault(); post("/donor/me/availability", { mode: "away", until }); }}>
            <label>Unavailable until<input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></label><button className="btn small">Set</button>
          </form>
          <label className="check"><input type="checkbox" checked={p.paused} onChange={(e) => post("/donor/me/availability", { mode: p.availability?.mode ?? "any", paused: e.target.checked, dates: p.availability?.dates, until: p.availability?.until })} />Pause all requests</label>
        </section>
        <section aria-labelledby="gave">
          <h2 id="gave">Donations</h2>
          <p>Last donation: <b>{p.lastDonation ? day(p.lastDonation) : "none recorded"}</b>{p.nextDonation && <> · you can give again from <b>{day(p.nextDonation)}</b></>}</p>
          {p.badges.length > 0 && <p className="pills">{p.badges.map((b) => <span key={b} className="pill good">{b}</span>)}</p>}
          <ul className="events">{p.donations.map((d, i) => <li key={i}>{day(d.date)} {d.hospital ? `at ${d.hospital}` : ""} <span className="quiet fine">({d.recordedBy === "hospital" ? "recorded by the hospital" : "added by you"})</span>
            {d.recordedBy === "hospital" && <> · <a className="link" href={`#/donor/certificate/${i}`}>Certificate</a></>}</li>)}</ul>
          <form className="inline" onSubmit={(e) => { e.preventDefault(); post("/donor/me/donations", { date: gave }); setGave(""); }}>
            <label>Add a past donation<input type="date" value={gave} onChange={(e) => setGave(e.target.value)} /></label><button className="btn small" disabled={!gave}>Add</button>
          </form>
        </section>
        <section aria-labelledby="alerts">
          <h2 id="alerts">Notifications</h2>
          <Devices p={p} reload={reload} />
          <TelegramLink p={p} reload={reload} />
        </section>
        <section aria-labelledby="sample-desk">
          <h2 id="sample-desk">Sample hospital desk</h2>
          <SampleDesk p={p} reload={reload} />
        </section>
        <section aria-labelledby="invite">
          <h2 id="invite">Invite a friend</h2>
          <p className="quiet">Share your link. We count only who joined, never any reward.</p>
          <p><code className="wrap">{invite}</code></p>
          <div className="choices-row">
            <button className="btn ghost small" onClick={() => navigator.share ? navigator.share({ title: "Join Rakt Radar as a blood donor", url: invite }).catch(() => {}) : navigator.clipboard?.writeText(invite)}>Share link</button>
            <a className="btn ghost small" href={`https://wa.me/?text=${encodeURIComponent(`Join me as a blood donor on Rakt Radar: ${invite}`)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
          </div>
          <p className="quiet fine">Friends who joined with your link: {p.referredCount}</p>
        </section>
        <section aria-labelledby="privacy">
          <h2 id="privacy">Account and privacy</h2>
          <div className="choices-row">
            <a className="btn ghost small" href="#/donor/edit">Edit profile</a>
            {donorAccount.googleEnabled && <button className="btn ghost small" disabled={act.busy} onClick={() => act.run(async () => {
              if (!confirm("Connect your matching Gmail account? Choose the same address within five minutes. Your password will still work.")) return;
              await call("/donor/me/google-link", {});
              await donorAccount.googleSignIn();
            })}>Connect Google</button>}
            <button className="btn ghost small" onClick={() => act.run(async () => {
              const data = await call("/donor/me/export");
              const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
              Object.assign(document.createElement("a"), { href: url, download: "rakt-radar-my-data.json" }).click();
            })}>Download my data</button>
            {p.consent.matching && <button className="btn ghost small" onClick={() => post("/donor/me/consent", { matching: false })}>Stop matching me</button>}
            <button className="btn ghost small" onClick={() => donorAccount.signOut()}>Sign out</button>
            <button className="btn ghost small danger" onClick={() => {
              if (confirm("Delete your donor account? Your profile, history and devices are removed for good. Requests keep only \"Donor A\".")) act.run(async () => { await call("/donor/me/delete", {}); donorAccount.forget(); location.hash = "#/"; });
            }}>Delete my account</button>
          </div>
          {!p.rulesReviewed && <p className="quiet fine">The donation rules used here follow India's 2020 rules and the 2017 donor selection guidelines, but no clinician has reviewed this website yet.</p>}
        </section>
      </div>
    </div>
  );
}

function Devices({ p, reload }: { p: Profile; reload: () => void }) {
  const act = useAction();
  const { data } = useData<{ pushKey: string | null }>("/live/info");
  const [note, setNote] = useState("");
  const supported = window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = matchMedia("(display-mode: standalone)").matches;
  const enable = () => act.run(async () => {
    if (!data?.pushKey) throw new Error("Notifications are not set up on this website yet.");
    if (await Notification.requestPermission() !== "granted") throw new Error("Notifications are blocked. Allow them in your browser's site settings.");
    const reg = await navigator.serviceWorker.ready;
    const key = Uint8Array.from(atob(data.pushKey.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await call("/donor/me/devices", { subscription: sub.toJSON(), label: /Android/.test(navigator.userAgent) ? "Android phone" : ios ? "iPhone or iPad" : "Computer" });
    reload();
  });
  return <>
    {!supported && <p className="note">{ios && !standalone ? "On iPhone, first add this website to your Home Screen (Share, then Add to Home Screen), then open it from there." : "This browser can't receive notifications. Chrome, Edge, Firefox and Safari can."}</p>}
    {supported && <button className="btn" onClick={enable} disabled={act.busy}>Turn on notifications on this device</button>}
    <ul className="events">{p.devices.map((d) => <li key={d.id}>{d.label} · added {new Date(d.addedAt).toLocaleDateString("en-IN")}{d.lastOkAt && ` · last reached ${new Date(d.lastOkAt).toLocaleDateString("en-IN")}`}
      {" "}<button className="link" onClick={() => act.run(async () => { await call(`/donor/me/devices/${d.id}/remove`, {}); reload(); })}>Remove</button></li>)}</ul>
    {p.devices.length > 0 && <button className="btn ghost small" onClick={() => act.run(async () => { await call("/donor/me/devices/test", {}); setNote("Test sent to this browser. It should pop up within a minute. If it doesn't, check that Windows or your phone allows notifications from this browser, and that Do not disturb is off."); })}>Send a test notification to this device</button>}
    {note && <p className="quiet fine" role="status">{note}</p>}
    <ErrorNote>{act.error}</ErrorNote>
  </>;
}

interface Invitation {
  requestId: string; state: string; open: boolean; status: string; hospital: Point & { id: string; name: string; city: string }; hospitalPhone: string | null;
  group: string; componentName: string; units: number; neededBy: string; urgency: string; km: number; eta: number | null;
  screening: { id: string; text: string }[]; messages: boolean; screenedOut?: boolean; until?: string;
}

export function DonorRequest({ id }: { id: string }) {
  const signedIn = donorAccount.useSignedIn();
  if (!signedIn) return <SignInFirst why="Sign in to see this request and answer it." />;
  return <Answer id={id} />;
}

function Answer({ id }: { id: string }) {
  const { data, error, reload } = useData<Invitation>(`/donor/requests/${id}`, 15000);
  const act = useAction();
  const [step, setStep] = useState<"ask" | "screen">("ask");
  const [answers, setAnswers] = useState<Record<string, boolean | undefined>>({});
  const [eta, setEta] = useState("30");
  const [messages, setMessages] = useState(true);
  const [sharePhone, setSharePhone] = useState(false);
  useEffect(() => { call(`/donor/requests/${id}/shown`, {}).catch(() => {}); }, [id]);
  if (!data) return <div className="page narrow"><Loading error={error} /></div>;
  const post = (path: string, body: object) => act.run(async () => { await call(`/donor/requests/${id}/${path}`, body); reload(); setStep("ask"); });
  const all = data.screening.every((q) => answers[q.id] !== undefined);
  return (
    <div className="page narrow donor-live">
      <header className="step-head">
        <p className="pills"><span className="pill good"><Icon name="check" size={16} />Confirmed by the hospital</span></p>
        <h1><Blood group={data.group} /> · {data.units} {data.units === 1 ? "unit" : "units"}</h1>
        <p>{data.componentName} · needed by {new Date(data.neededBy).toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit" })}</p>
        <p><b>{data.hospital.name}</b>, {data.hospital.city} · about {data.km} km from you</p>
        <div className="choices-row">
          <a className="btn ghost small" href={directions(data.hospital)} target="_blank" rel="noreferrer">Directions</a>
          {data.hospitalPhone && <a className="btn ghost small" href={`tel:${data.hospitalPhone}`}><Icon name="phone" size={18} />Call the hospital</a>}
        </div>
      </header>
      <ErrorNote>{act.error}</ErrorNote>
      {data.screenedOut && <p className="note">Thank you. Based on your answers you shouldn't give this time{data.until ? `. You can be asked again from ${day(data.until)}` : ""}. The blood centre can advise you.</p>}
      {!data.open && !["yes", "on-way"].includes(data.state) && <p className="note">This request no longer needs donors. Thank you for being ready.</p>}
      {data.open && data.state === "asked" && step === "ask" && <div className="stack">
        <button className="btn big" onClick={() => setStep("screen")}>I Can Donate</button>
        <button className="btn ghost big" onClick={() => post("respond", { answer: "no" })} disabled={act.busy}>Not Available</button>
        <button className="btn ghost" onClick={() => post("respond", { answer: "later" })} disabled={act.busy}>Decide Later</button>
      </div>}
      {data.open && data.state === "asked" && step === "screen" && <form className="stack" onSubmit={(e) => { e.preventDefault(); post("respond", { answer: "yes", screening: answers, eta: Number(eta), messages, sharePhone }); }}>
        <p className="quiet">A few quick questions. Your answers are not kept; only whether you can give now.</p>
        {data.screening.map((q) => <fieldset key={q.id}><legend>{q.text}</legend>
          <div className="seg">{[["Yes", true], ["No", false]].map(([l, v]) => <button type="button" key={String(l)} aria-pressed={answers[q.id] === v} onClick={() => setAnswers((a) => ({ ...a, [q.id]: v as boolean }))}>{l as string}</button>)}</div>
        </fieldset>)}
        <label>How many minutes to reach the hospital?<input inputMode="numeric" value={eta} onChange={(e) => setEta(e.target.value.replace(/\D/g, ""))} /></label>
        <label className="check"><input type="checkbox" checked={messages} onChange={(e) => setMessages(e.target.checked)} />The hospital may send me messages here.</label>
        <label className="check"><input type="checkbox" checked={sharePhone} onChange={(e) => setSharePhone(e.target.checked)} />Share my phone number with the hospital (only if it is in my profile).</label>
        <p className="quiet fine">This is not a medical check. The blood centre decides whether you can give.</p>
        <button className="btn big" disabled={!all || act.busy}>Confirm I can come</button>
        <button type="button" className="link" onClick={() => setStep("ask")}>Back</button>
      </form>}
      {data.state === "yes" && <div className="stack">
        <p className="status-line" role="status">Thank you. The hospital can see you're coming.</p>
        <button className="btn big" onClick={() => post("on-way", { eta: Number(eta) })} disabled={act.busy}>I'm on my way</button>
        <button className="btn ghost" onClick={() => { if (confirm("Tell the hospital you can't come?")) post("respond", { answer: "no" }); }}>Unable to attend</button>
      </div>}
      {data.state === "on-way" && <div className="stack">
        <p className="status-line" role="status">On your way. At the hospital, go to the blood bank and tell them you came through Rakt Radar. Staff there record your arrival.</p>
        <button className="btn ghost" onClick={() => { if (confirm("Tell the hospital you can't come?")) post("respond", { answer: "no" }); }}>Unable to attend</button>
      </div>}
      {["donated", "arrived"].includes(data.state) && <p className="status-line">Thank you for giving blood.</p>}
      {data.messages && ["yes", "on-way", "arrived"].includes(data.state) && <Messages id={id} />}
      <a className="link" href="#/donor">My donor page</a>
    </div>
  );
}

function Messages({ id }: { id: string }) {
  const { data, reload } = useData<{ messages: { at: string; from: string; text: string }[]; blocked: boolean }>(`/donor/requests/${id}/messages`, 10000);
  const act = useAction();
  const [text, setText] = useState("");
  if (!data) return null;
  return (
    <section aria-labelledby="msgs">
      <h2 id="msgs">Messages with the hospital</h2>
      {data.messages.map((m, i) => <p key={i} className={`msg ${m.from}`}><time className="quiet fine">{clock(m.at)}</time> {m.text}</p>)}
      {!data.blocked && <form className="inline" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await call(`/donor/requests/${id}/messages`, { text }); setText(""); reload(); }); }}>
        <input aria-label="Message" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} />
        <button className="btn small" disabled={!text.trim()}>Send</button>
      </form>}
      {!data.blocked && <button className="link" onClick={() => { if (confirm("Stop messages for this request and report them?")) act.run(async () => { await call(`/donor/requests/${id}/messages`, { block: true }); reload(); }); }}>Block and report</button>}
      <ErrorNote>{act.error}</ErrorNote>
    </section>
  );
}

export function DonorCertificate({ index }: { index: number }) {
  const { data } = useData<MeView>("/donor/me");
  if (!data) return <div className="page narrow"><Loading /></div>;
  const d = data.registered ? data.profile.donations[index] : null;
  if (!data.registered || !d || d.recordedBy !== "hospital") return <div className="page narrow"><p>Certificates are only for donations a hospital recorded.</p></div>;
  return (
    <div className="page narrow certificate">
      <p className="quiet">Rakt Radar · certificate of appreciation</p>
      <h1>{data.profile.name}</h1>
      <p>gave blood on <b>{day(d.date)}</b>{d.hospital && <> at <b>{d.hospital}</b></>}, as recorded by the hospital's staff.</p>
      <p className="quiet">Thank you for helping a patient you may never meet.</p>
      <button className="btn ghost" onClick={() => print()}>Print or save as PDF</button>
    </div>
  );
}

/** Links the donor's own Telegram chat: a one-time link opens the bot, and pressing Start there connects it. */
function TelegramLink({ p, reload }: { p: Profile; reload: () => void }) {
  const act = useAction();
  const [url, setUrl] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  if (!p.telegramReady && !p.telegram) return null;
  const off = p.outreach !== "on" && <p className="quiet fine">Real requests are not being sent yet, so no blood request will come here for now.</p>;
  if (p.telegram) return <div className="stack">
    <p><b>Telegram connected.</b> Blood requests can reach you in your Telegram chat. To stop, send /stop there or press Disconnect.</p>
    {off}
    <div className="choices-row">
      <button className="btn ghost small" disabled={act.busy} onClick={() => act.run(async () => { setSent(false); await call("/donor/me/telegram/test", {}); setSent(true); })}>Send a test to Telegram</button>
      <button className="btn ghost small" disabled={act.busy} onClick={() => act.run(async () => { await call("/donor/me/telegram/off", {}); setUrl(null); reload(); })}>Disconnect Telegram</button>
    </div>
    {sent && <p className="quiet fine" role="status">Test sent. It should appear in your Telegram chat within a minute.</p>}
    <ErrorNote>{act.error}</ErrorNote>
  </div>;
  return <div className="stack">
    {url
      ? <><a className="btn main" href={url} target="_blank" rel="noreferrer">Open Telegram</a>
        <p className="quiet">Press Start in the chat. The link works once, for 15 minutes. Then come back and press "I pressed Start".</p>
        <button className="btn ghost small" onClick={reload}>I pressed Start</button></>
      : <button className="btn" disabled={act.busy} onClick={() => act.run(async () => setUrl((await call<{ url: string }>("/donor/me/telegram", {})).url))}>Connect to Telegram</button>}
    {off}
    <ErrorNote>{act.error}</ErrorNote>
  </div>;
}

/** Lets a real donor appear on new sample desks, for example to show the judges a request arriving. */
function SampleDesk({ p, reload }: { p: Profile; reload: () => void }) {
  const act = useAction();
  const set = (on: boolean) => act.run(async () => { await call("/donor/me/sample-desk", { on }); reload(); });
  const [cities, setCities] = useState<City[]>([]);
  const [city, setCity] = useState("kolkata"); // the team's city, unless the donor's own city is on the list
  useEffect(() => {
    if (!p.sampleDesk) return;
    call<{ cities: City[] }>("/cities").then(({ cities }) => {
      setCities(cities);
      const mine = cities.find((c) => p.city && c.name.toLowerCase() === p.city.toLowerCase());
      if (mine) setCity(mine.id);
    }).catch(() => {});
  }, [p.sampleDesk, p.city]);
  // Always a new desk: desks opened before the switch was turned on do not list this donor.
  const open = () => act.run(async () => {
    const { run } = await call<{ run: string }>("/demo", { city });
    try { localStorage.setItem("rakt-radar-demo", run); } catch { /* private window */ }
    location.hash = `/d/${run}`;
  });
  return <div className="stack">
    {p.sampleDesk
      ? <><p><b>You are on the sample desk.</b> Every new sample hospital desk lists you by your first name, about 3 km from its hospital. Sample requests for your group can ask you{p.telegram ? " in your Telegram chat" : ""}.</p>
        <p className="quiet fine">A desk you already have open adds you when it makes its next request. Or open a new one here.</p>
        <label>City of the new desk
          <select value={city} onChange={(e) => setCity(e.target.value)}>
            {(cities.length ? cities : [{ id: "kolkata", name: "Kolkata" } as City]).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <div className="choices-row">
          <button className="btn main" disabled={act.busy} onClick={open}>Open a new desk with me on it</button>
          <button className="btn ghost small" disabled={act.busy} onClick={() => set(false)}>Take me off the sample desk</button>
        </div></>
      : <><p className="quiet">Show yourself on the hospital desk with sample data, next to the invented donors. Sample requests for your group can then ask you{p.telegram ? " in your Telegram chat" : ""}. Only your first name, blood group and age are used.</p>
        <button className="btn" disabled={act.busy} onClick={() => set(true)}>Show me on the sample desk</button></>}
    {!p.weightOk && <p className="quiet fine">You are marked below 45 kg, so the desk lists you under "Not asked now". Change it in Edit profile if that is wrong.</p>}
    <ErrorNote>{act.error}</ErrorNote>
  </div>;
}
