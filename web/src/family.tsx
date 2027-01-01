import { baseFor, familyPath, workspace } from "./roles";
import { useEffect, useRef, useState } from "react";
import { call, newKey, useAction, useData, type Group, type Overview, type RequestDetail } from "./api";
import { understand, type Heard } from "./heard";
import { HospitalChoice } from "./hospital-choice";
import { FAMILY, eventInHindi, searchRadius } from "./family-text";
import { Masthead, Radar, Blood, ErrorNote, Icon, Loading, NeverPay, clock, dateIn, day, plain, useLang, useStep, when } from "./ui";

const GROUPS: Group[] = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const TIMES = [6, 12, 24, 48];

export function NewRequest({ run }: { run: string }) {
  const { data, error } = useData<Overview>(familyPath(run), workspace(run) ? 5000 : 0);
  const { lang, donor } = useLang();
  const t = FAMILY[lang];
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
  if (!data) return <Loading error={error} lang={lang} />;

  if (!group) {
    return (
      <div className="page narrow ask" lang={lang}>
        <Masthead art="family">
          <p className="quiet">{t.step1}</p>
          <h1>{t.whichGroup}</h1>
        </Masthead>
        {heard !== null && !understand(heard).group && <p className="note" role="status">{t.unclear(heard)} <b>{t.unclearMore}</b></p>}
        <div className="groups">
          {GROUPS.map((g) => <button key={g} onClick={() => setGroup(g)}><Icon name="drop" size={20} /><Blood group={g} /></button>)}
        </div>
        <Speak t={t} hospital={data.hospitals[0]?.name ?? ""} onSpeech={(speech) => fill(speech, understand(speech, data.hospitals))} />
        <p className="quiet">{workspace(run)
          ? lang === "hi" ? "पक्का नहीं पता? अस्पताल से पूछें। आपके अनुरोध केवल इसी टैब में दिखेंगे।" : "Unsure of the group? Ask the hospital. Your request history is private to this tab."
          : t.notSure}</p>
        {data.requests.length > 0 && (
          <section>
            <h2>{t.yours}</h2>
            {data.requests.map((r) => (
              <a key={r.id} className="row" href={`${baseFor(run)}/live/${r.id}`}>
                <span className="badge"><Blood group={r.group} /></span>
                <span><b>{r.hospital.name}</b><br />{t.status[r.status]}</span>
              </a>
            ))}
          </section>
        )}
      </div>
    );
  }

  // After speaking, nothing is filled in unless it was heard.
  const chosen = hospital || (heard === null ? data.hospitals[0]?.id : "");
  const minDate = dateIn(3);
  const maxDate = dateIn(30);
  const invalidDate = hours === "date" && !!date && (date < minDate || date > maxDate);
  const missing = [!units && "units", (!hours || (hours === "date" && !date)) && (hours ? "date" : "time"), !chosen && "hospital"].filter((m) => m !== false);
  const listed = missing.map((m) => t.words[m]).join(", ");
  const submit = () => send.run(async () => {
    const { id } = await call<{ id: string }>(`${familyPath(run)}/requests`, {
      group, units, hospitalId: chosen, key, ...(hours === "date" ? { date } : { hours }),
    });
    location.hash = `${baseFor(run)}/live/${id}`;
  });
  return (
    <div className="page narrow request-details" lang={lang}>
      <Masthead art="family">
        <button className="link" onClick={() => setGroup(null)}><Icon name="back" />{t.step2}</button>
        <h1>{heard === null ? t.whatNeeded : t.check}</h1>
      </Masthead>
      {heard !== null && <p className="note">{t.youSaid(heard)}<br /><b>{t.misheard}</b></p>}
      <div className="picked">
        <strong><Blood group={group} /></strong><span>{t.redCells}</span>
        <button className="link" onClick={() => setGroup(null)}>{t.change}<span className="sr">{t.changeMore}</span></button>
      </div>
      <div className="units">
        <span id="units">{t.howMany}</span>
        <button aria-label={t.fewer} disabled={!units || units === 1} onClick={() => units && setUnits(units - 1)}><Icon name="minus" /></button>
        <output aria-labelledby="units">{units ?? "?"}</output>
        <button aria-label={t.more} disabled={units === 6} onClick={() => setUnits((units ?? 0) + 1)}><Icon name="plus" /></button>
      </div>
      <fieldset>
        <legend>{t.whenNeeded}</legend>
        <div className="choices">
          {TIMES.map((h) => (
            <label key={h}><input type="radio" name="hours" checked={hours === h} onChange={() => setHours(h)} /><span>{t.times[h]}</span></label>
          ))}
          <label className="wide"><input type="radio" name="hours" checked={hours === "date"} onChange={() => setHours("date")} /><span>{t.planned}</span></label>
        </div>
        {hours === "date" && <>
          <label className="field">{t.dateOf}
            <input type="date" required min={minDate} max={maxDate} aria-invalid={invalidDate}
              value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <ErrorNote>{invalidDate && t.dateRange}</ErrorNote>
          <p className="quiet">{t.plannedHelp}</p>
        </>}
      </fieldset>
      <HospitalChoice hospitals={data.hospitals} chosen={chosen} onChoose={setHospital} legend={t.whichHospital} lang={lang} />
      {missing.length > 0 && (heard === null || hours === "date"
        ? <p className="quiet" role="status">{t.stillToChoose(listed)}</p>
        : <p className="error" role="status">{t.notHeard(listed)}</p>)}
      <button className="btn main" onClick={submit} disabled={send.busy || invalidDate || missing.length > 0}>
        {send.busy ? t.sending : heard === null ? t.send : t.sendHeard}</button>
      <ErrorNote>{send.error && donor.error(send.error)}</ErrorNote>
      <p className="quiet">{t.after}</p>
    </div>
  );
}

/** Uses the browser's own speech recognition, so it is hidden where there is none. */
function Speak({ t, hospital, onSpeech }: { t: typeof FAMILY.en; hospital: string; onSpeech: (speech: string) => void }) {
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
        ? t.micBlocked
        : "";
    };
    listener.onend = () => {
      if (active.current !== listener) return;
      active.current = null;
      setLang(null);
      if (speech) onSpeech(speech);
      else setProblem(failed || t.noSound);
    };
    setProblem("");
    setLang(language);
    try { listener.start(); } catch { active.current = null; setLang(null); setProblem(t.noStart); }
  };
  return (
    <section className="voice">
      <h2>{t.sayIt}</h2>
      {lang ? <>
        <p className="lead" role="status">{FAMILY[lang === "hi-IN" ? "hi" : "en"].listening}</p>
        <button className="btn main" onClick={() => active.current?.stop()}>{FAMILY[lang === "hi-IN" ? "hi" : "en"].finished}</button>
      </> : (
        <div className="choices">
          <button lang="hi" onClick={() => start("hi-IN")}>हिंदी में बोलें</button>
          <button onClick={() => start("en-IN")}>Speak in English</button>
        </div>
      )}
      <ErrorNote>{problem}</ErrorNote>
      <p className="quiet">{t.example(hospital)}</p>
    </section>
  );
}

function Countdown({ to, say }: { to: string; say: (left: number) => string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const left = Math.ceil((Date.parse(to) - now) / 1000);
  return <>{say(left)}</>;
}

/** Distance rings around the hospital. Directions are rough on purpose. */
function Rings({ r, t }: { r: RequestDetail; t: typeof FAMILY.en }) {
  const max = searchRadius(r);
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
      aria-label={t.rings(coming.length, waiting.length, max)}>
      <circle className="scale" cx="195" cy="140" r="136" />
      <circle cx="195" cy="140" r="128" /><circle cx="195" cy="140" r="78" />
      {r.status === "asking" && <circle className="sweep" cx="195" cy="140" r="128" />}
      <text x="195" y="262">{max} {t.km}</text>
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

export function Live({ run, id, staff = false }: { run: string; id: string; staff?: boolean }) {
  const path = `${staff ? `/runs/${run}` : familyPath(run)}/requests/${id}`;
  const { data: r, error, reload } = useData<RequestDetail>(path, 2000);
  const cancel = useAction();
  const { lang, donor } = useLang();
  const t = FAMILY[lang];
  if (!r) return <Loading error={error} lang={lang} />;

  const coming = r.coming.filter((c) => !c.outcome || c.outcome === "donated");
  const base = baseFor(run);
  const title = t.title(r.status, { hospital: r.hospital.name, accepted: r.accepted, target: r.target });
  const active = !["closed", "cancelled", "from_stock"].includes(r.status);

  return (
    <div className="live" lang={lang}>
      <section className="hero">
        <p className="state">{r.status !== "waiting" && r.status !== "cancelled" && <Icon name="check" size={20} />}
          {r.status === "waiting" || r.status === "cancelled" ? t.status[r.status] : t.confirmedBy(r.hospital.name)}</p>
        <h1 role="status">{title}</h1>
        <p><Blood group={r.group} /> {r.giveBy ? t.needPlanned(r.units, day(r.neededBy.slice(0, 10), donor.locale), day(r.giveBy, donor.locale)) : t.need(r.units, when(r.neededBy, donor))}</p>
        {!["waiting", "cancelled", "stock", "from_stock"].includes(r.status) ? <Rings r={r} t={t} /> : <Radar />}
      </section>
      <div className="page narrow">
        {error && <ErrorNote>{donor.error(error)} {t.lastUpdate}</ErrorNote>}

        {r.status === "waiting" && <>
          <p className="lead">{t.noContact}</p>
          {!workspace(run) && <a className="btn main" href={`${base}/hospital/${r.id}`}>{r.staffOnly ? t.staffCheck : t.nextConfirm}</a>}
        </>}
        {r.status === "asking" && <div className="next-step">
          <p><b>{r.counts.waiting ? t.waitingFor(r.counts.waiting) : t.finding}</b><br />
            {r.nextCheckAt && <Countdown to={r.nextCheckAt} say={t.askMore} />}</p>
          {!workspace(run) && r.waitSeconds < 300 && <p className="quiet">{t.demoWait(r.waitSeconds)}</p>}
          {!workspace(run) && r.canManage && <a className="btn main" href={`${base}/donors`}>{t.nextDonors}</a>}
        </div>}
        {r.rare && !["closed", "cancelled", "from_stock"].includes(r.status) && <p className="note strong">{t.rare}</p>}
        {r.status === "stock" && <>
          <p className="lead">{t.stockWait(r.hospital.name)}</p>
          {r.canManage && <a className="btn main" href={`${base}/hospital/${r.id}`}>{t.nextStock}</a>}
        </>}
        {r.status === "from_stock" && r.fromStock && <p className="lead">{t.fromStock(r.fromStock.name, r.fromStock.phone)}</p>}
        {r.status === "enough" && <p className="lead">{t.stopped(r.units)}</p>}
        {r.status === "none_left" && <div className="note strong">
          <b>{t.noneLeft(searchRadius(r))}</b> {t.noneLeftMore(r.hospital.name, r.hospital.phone)}
        </div>}
        {r.status === "closed" && <p className="lead">{t.gave(r.donated)}</p>}

        {coming.length > 0 && <section>
          <h2 className="sr">{t.saidYes}</h2>
          {coming.map((c) => (
            <div className="row" key={c.donorId}>
              <span className="badge"><Blood group={c.group} /></span>
              <span><b>{c.name ?? t.donor}</b><br />{c.outcome === "donated" ? t.donated : c.onWay ? t.onWay : t.away(c.km)}</span>
            </div>
          ))}
        </section>}

        {r.canManage && (r.status === "enough" || (["asking", "none_left"].includes(r.status) && coming.length > 0)) &&
          <a className="btn" href={`${base}/hospital/${r.id}`}>{t.arrivals}</a>}

        <NeverPay lang={lang} />

        <section>
          <h2>{t.happened}</h2>
          <ol className="events">
            {r.events.map((e, i) => {
              const hindi = lang === "hi" ? eventInHindi(e.text) : null;
              return <li key={`${e.at}${i}`} className={e.kind}><time dateTime={e.at}>{clock(e.at, donor.locale)}</time><span lang={hindi ? "hi" : "en"}>{hindi ?? e.text}</span></li>;
            })}
          </ol>
          {r.counts.asked > 0 && <p className="quiet">{t.counts(r.counts.asked, r.counts.cannot)}</p>}
          {r.canManage && r.counts.asked > 0 && <a className="link" href={`${base}/list/${r.id}`}>{t.skipped}</a>}
        </section>

        {active && !r.canManage && !r.own && <p className="note">{t.toCancel(r.hospital.name, r.hospital.phone)}</p>}
        {active && (r.canManage || r.own) && <button className="btn" disabled={cancel.busy}
          onClick={() => confirm(t.cancelSure(plain(r.group))) &&
            cancel.run(async () => { await call(`${path}/cancel`, {}); reload(); })}>
          {t.cancel}</button>}
        <ErrorNote>{cancel.error && donor.error(cancel.error)}</ErrorNote>
      </div>
    </div>
  );
}
