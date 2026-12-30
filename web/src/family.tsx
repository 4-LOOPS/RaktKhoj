import { useEffect, useRef, useState } from "react";
import { call, newKey, useAction, useData, type Group, type Overview, type RequestDetail } from "./api";
import { understand, type Heard } from "./heard";
import { Blood, ErrorNote, Icon, Loading, NeverPay, STATUS, clock, dateIn, day, plain, plural, useStep, when } from "./ui";

const GROUPS: Group[] = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const TIMES = [[6, "In 6 hours"], [12, "In 12 hours"], [24, "In 1 day"], [48, "In 2 days"]] as const;

export function NewRequest({ run }: { run: string }) {
  const { data, error } = useData<Overview>(`/runs/${run}`);
  const [group, setGroup] = useState<Group | null>(null);
  const [units, setUnits] = useState<number | null>(2);
  const [hours, setHours] = useState<number | "date" | null>(12);
  const [date, setDate] = useState("");
  const [hospital, setHospital] = useState("");
  const [heard, setHeard] = useState<string | null>(null);
  const send = useAction();
  const [key] = useState(newKey);
  const fill = (speech: string, h: Heard) => {
    setHeard(speech);
    setGroup(h.group as Group | null);
    setUnits(h.units);
    setHours(h.hours);
    setHospital(h.hospitalId ?? "");
  };
  useStep(group ? "details" : "group");
  if (!data) return <Loading error={error} />;

  if (!group) {
    return (
      <div className="page narrow">
        <p className="quiet">Step 1 of 2</p>
        <h1>Which blood group does the patient need?</h1>
        {heard !== null && !understand(heard).group && <p className="note" role="status">We heard: “{heard}”. <b>The blood group was not clear. Choose it below.</b></p>}
        <div className="groups">
          {GROUPS.map((g) => <button key={g} onClick={() => setGroup(g)}><Blood group={g} /></button>)}
        </div>
        <Speak onSpeech={(speech) => fill(speech, understand(speech))} />
        <p className="quiet">Not sure? Ask the hospital. Do not guess. For the demo, try B−.</p>
        {data.requests.length > 0 && (
          <section>
            <h2>Your requests</h2>
            {data.requests.map((r) => (
              <a key={r.id} className="row" href={`#/d/${run}/live/${r.id}`}>
                <span className="badge"><Blood group={r.group} /></span>
                <span><b>{r.hospital.name}</b><br />{STATUS[r.status]}</span>
              </a>
            ))}
          </section>
        )}
      </div>
    );
  }

  // After speaking, nothing is filled in unless it was heard.
  const chosen = hospital || (heard === null ? data.hospitals[0].id : "");
  const missing = [!units && "units", (!hours || (hours === "date" && !date)) && (hours ? "date" : "time"), !chosen && "hospital"].filter(Boolean);
  const submit = () => send.run(async () => {
    const { id } = await call<{ id: string }>(`/runs/${run}/requests`, {
      group, units, hospitalId: chosen, key, ...(hours === "date" ? { date } : { hours }),
    });
    location.hash = `/d/${run}/live/${id}`;
  });
  return (
    <div className="page narrow">
      <button className="link" onClick={() => setGroup(null)}><Icon name="back" />Step 2 of 2</button>
      <h1>{heard === null ? "What does the patient need?" : "Check what we heard"}</h1>
      {heard !== null && <p className="note">You said: “{heard}”.<br /><b>Speech can be misheard. Check every detail with the doctor's slip.</b></p>}
      <div className="picked">
        <strong><Blood group={group} /></strong><span>Red cells</span>
        <button className="link" onClick={() => setGroup(null)}>Change<span className="sr"> blood group</span></button>
      </div>
      <div className="units">
        <span id="units">How many units?</span>
        <button aria-label="One unit fewer" disabled={!units || units === 1} onClick={() => units && setUnits(units - 1)}><Icon name="minus" /></button>
        <output aria-labelledby="units">{units ?? "?"}</output>
        <button aria-label="One unit more" disabled={units === 6} onClick={() => setUnits((units ?? 0) + 1)}><Icon name="plus" /></button>
      </div>
      <fieldset>
        <legend>When is it needed?</legend>
        <div className="choices">
          {TIMES.map(([h, label]) => (
            <label key={h}><input type="radio" name="hours" checked={hours === h} onChange={() => setHours(h)} /><span>{label}</span></label>
          ))}
          <label className="wide"><input type="radio" name="hours" checked={hours === "date"} onChange={() => setHours("date")} /><span>On a planned date</span></label>
        </div>
        {hours === "date" && <>
          <label className="field">Date of the treatment
            <input type="date" required min={dateIn(3)} max={dateIn(30)} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <p className="quiet">For an operation, a delivery or a regular treatment, 3 to 30 days ahead. Donors give blood at least 2 days before, which leaves time for testing.</p>
        </>}
      </fieldset>
      <fieldset>
        <legend>Which hospital?</legend>
        <div className="choices">
          {data.hospitals.map((h) => (
            <label key={h.id}><input type="radio" name="hospital" checked={chosen === h.id} onChange={() => setHospital(h.id)} /><span>{h.name}</span></label>
          ))}
        </div>
      </fieldset>
      {missing.length > 0 && (heard === null || hours === "date"
        ? <p className="quiet" role="status">Still to choose: {missing.join(", ")}.</p>
        : <p className="error" role="status">We did not hear this clearly: {missing.join(", ")}. Please choose.</p>)}
      <button className="btn main" onClick={submit} disabled={send.busy || missing.length > 0}>
        {send.busy ? "Sending…" : heard === null ? "Send to the hospital" : "This is right. Send to the hospital"}</button>
      <ErrorNote>{send.error}</ErrorNote>
      <p className="quiet">The hospital checks the request first. Donated blood must be tested before use, so also ask the blood centre what it has now.</p>
    </div>
  );
}

/** Uses the browser's own speech recognition, so it is hidden where there is none. */
function Speak({ onSpeech }: { onSpeech: (speech: string) => void }) {
  const [lang, setLang] = useState<"hi-IN" | "en-IN" | null>(null); // the language being listened to
  const [problem, setProblem] = useState("");
  const active = useRef<SpeechListener | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const Listener = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  if (!Listener) return null;

  const start = (language: "hi-IN" | "en-IN") => {
    const listener = new Listener();
    active.current = listener;
    listener.lang = language;
    let speech = "", failed = "";
    listener.onresult = (e) => { speech = Array.from(e.results, (r) => r[0].transcript).join(" ").trim(); };
    listener.onerror = (e) => {
      failed = e.error === "not-allowed" || e.error === "service-not-allowed"
        ? "The microphone is blocked. Allow it in your browser, or choose the group above."
        : "";
    };
    listener.onend = () => {
      if (active.current !== listener) return;
      active.current = null;
      setLang(null);
      if (speech) onSpeech(speech);
      else setProblem(failed || "We could not hear that. Try again, or choose the group above.");
    };
    setProblem("");
    setLang(language);
    try { listener.start(); } catch { active.current = null; setLang(null); setProblem("We could not start listening. Please choose the group above."); }
  };
  return (
    <section>
      <h2>Or say it</h2>
      {lang ? <>
        <p className="lead" role="status">{lang === "hi-IN" ? "सुन रहे हैं… बोलिए" : "Listening… please speak"}</p>
        <button className="btn main" onClick={() => active.current?.stop()}>{lang === "hi-IN" ? "बोल दिया" : "I have finished"}</button>
      </> : (
        <div className="choices">
          <button lang="hi" onClick={() => start("hi-IN")}>हिंदी में बोलें</button>
          <button onClick={() => start("en-IN")}>Speak in English</button>
        </div>
      )}
      <ErrorNote>{problem}</ErrorNote>
      <p className="quiet">For example: “City Hospital mein do unit B negative, kal tak.” Do not say the patient's name. Your browser may send the sound to its maker, such as Google, to turn it into text. Rakt Radar does not keep it.</p>
    </section>
  );
}

function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const left = Math.ceil((Date.parse(to) - now) / 1000);
  return <>{left > 0 ? `in ${left} seconds` : "now"}</>;
}

/** Distance rings around the hospital. Directions are rough on purpose. */
function Rings({ r }: { r: RequestDetail }) {
  const max = r.radius ?? 5;
  const used = new Map<string, number>();
  const at = (km: number, direction: number) => {
    // Spread out donors who share the same rough direction.
    const n = used.get(`${direction}`) ?? 0;
    used.set(`${direction}`, n + 1);
    const a = ((direction + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 15) * Math.PI) / 180;
    const d = 34 + Math.min(km / max, 1) * 88;
    return { x: 195 + d * Math.sin(a), y: 140 - d * Math.cos(a) };
  };
  const coming = r.coming.filter((c) => !c.outcome || c.outcome === "donated").map((c) => ({ ...c, ...at(c.km, c.direction) }));
  const waiting = r.status === "asking" ? r.waiting.map((w) => at(w.km, w.direction)) : [];
  return (
    <svg className="rings" viewBox="0 0 390 280" role="img"
      aria-label={`${plural(coming.length, "donor")} coming, ${waiting.length} still to answer, within ${max} kilometres`}>
      <circle cx="195" cy="140" r="128" /><circle cx="195" cy="140" r="78" />
      {r.status === "asking" && <circle className="sweep" cx="195" cy="140" r="128" />}
      <text x="195" y="262">{max} km</text>
      {waiting.map((p, i) => <circle key={i} className="dot" cx={p.x} cy={p.y} r="7" />)}
      {coming.map((p) => <path key={`l${p.donorId}`} className="line" d={`M${p.x} ${p.y}L195 140`} />)}
      <circle className="centre" cx="195" cy="140" r="20" /><path className="cross" d="M195 130v20M185 140h20" />
      {coming.map((p) => (
        <g key={p.donorId} transform={`translate(${p.x - 15} ${p.y - 20})`}>
          <path className="pin" d="M15 0s15 16 15 25a15 14 0 0 1-30 0C0 16 15 0 15 0z" />
          <path className="tick" d="M9 24l4 4 8-8" />
        </g>
      ))}
    </svg>
  );
}

export function Live({ run, id }: { run: string; id: string }) {
  const { data: r, error, reload } = useData<RequestDetail>(`/runs/${run}/requests/${id}`, 2000);
  const cancel = useAction();
  if (!r) return <Loading error={error} />;

  const coming = r.coming.filter((c) => !c.outcome || c.outcome === "donated");
  const base = `#/d/${run}`;
  const title = {
    waiting: `${r.hospital.name} is checking the request`,
    asking: `${r.accepted} of ${r.target} donors are coming`,
    enough: "Enough donors are coming",
    none_left: r.accepted ? `${r.accepted} of ${r.target} donors are coming` : "No donor has said yes yet",
    closed: "All donations are recorded",
    cancelled: "This request was cancelled",
  }[r.status];
  const active = !["closed", "cancelled"].includes(r.status);

  return (
    <div className="live">
      <section className="hero">
        <p className="state">{r.status !== "waiting" && r.status !== "cancelled" && <Icon name="check" size={20} />}
          {r.status === "waiting" || r.status === "cancelled" ? STATUS[r.status] : `Confirmed by ${r.hospital.name}`}</p>
        <h1 role="status">{title}</h1>
        <p><Blood group={r.group} /> red cells, {plural(r.units, "unit")}, {r.giveBy ? `for ${day(r.neededBy.slice(0, 10))}. Donors give by ${day(r.giveBy)}` : `by ${when(r.neededBy)}`}</p>
        {r.status !== "waiting" && r.status !== "cancelled" && <Rings r={r} />}
      </section>
      <div className="page narrow">
        {error && <ErrorNote>{error} Showing the last update.</ErrorNote>}

        {r.status === "waiting" && <>
          <p className="lead">No donor is contacted until the hospital confirms. This stops fake requests.</p>
          <a className="btn main" href={`${base}/hospital/${r.id}`}>{r.staffOnly ? "Hospital staff: check this request" : "Next: confirm as the hospital"}</a>
        </>}
        {r.status === "asking" && <div className="next-step">
          <p><b>{r.counts.waiting ? `Waiting for ${plural(r.counts.waiting, "donor")} to answer.` : "Finding the next donors."}</b><br />
            {r.nextCheckAt && <>If we still need more, we ask others <Countdown to={r.nextCheckAt} />.</>}</p>
          {r.waitSeconds < 300 && <p className="quiet">The demo waits {r.waitSeconds} seconds. Real use would wait about 5 minutes.</p>}
          {r.canManage && <a className="btn main" href={`${base}/donors`}>Next: answer as the donors</a>}
        </div>}
        {r.status === "enough" && <p className="lead">We stopped asking. {plural(r.units, "unit")} needed, plus 1 spare donor in case someone cannot come.</p>}
        {r.status === "none_left" && <div className="note strong">
          <b>We have asked every suitable donor within 50 km.</b> Call the blood centre at {r.hospital.name} now on {r.hospital.phone} (sample number). Ask what it has in stock and which other centres to try. A donor who answers late will still appear here.
        </div>}
        {r.status === "closed" && <p className="lead">{plural(r.donated, "donor")} gave blood. They will not be asked again until it is safe for them to donate.</p>}

        {coming.length > 0 && <section>
          <h2 className="sr">Donors who said yes</h2>
          {coming.map((c) => (
            <div className="row" key={c.donorId}>
              <span className="badge"><Blood group={c.group} /></span>
              <span><b>{c.name ?? "Donor"}</b><br />{c.outcome === "donated" ? "Donated. Thank you" : c.onWay ? "On the way" : `About ${c.km} km away`}</span>
            </div>
          ))}
        </section>}

        {r.canManage && (r.status === "enough" || (r.status === "asking" && coming.length > 0)) &&
          <a className="btn" href={`${base}/hospital/${r.id}`}>Record arrivals as the hospital</a>}

        <NeverPay />

        <section>
          <h2>What has happened</h2>
          <ol className="events">
            {r.events.map((e, i) => <li key={`${e.at}${i}`} className={e.kind}><time dateTime={e.at}>{clock(e.at)}</time><span>{e.text}</span></li>)}
          </ol>
          {r.counts.asked > 0 && <p className="quiet">{plural(r.counts.asked, "donor")} asked. {r.counts.cannot} cannot come.</p>}
          {r.canManage && r.status !== "waiting" && <a className="link" href={`${base}/list/${r.id}`}>See who was skipped, and why</a>}
        </section>

        {active && !r.canManage && <p className="note">To cancel this request, call {r.hospital.name} on {r.hospital.phone} (sample number).</p>}
        {active && r.canManage && <button className="btn" disabled={cancel.busy}
          onClick={() => confirm(`Cancel this ${plain(r.group)} request? Donors will be told they are not needed.`) &&
            cancel.run(async () => { await call(`/runs/${run}/requests/${id}/cancel`, {}); reload(); })}>
          Cancel this request</button>}
        <ErrorNote>{cancel.error}</ErrorNote>
      </div>
    </div>
  );
}
