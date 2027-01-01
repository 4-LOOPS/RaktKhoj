import { useEffect, useState, type ReactNode } from "react";
import { rememberProfile, workspace } from "./roles";
import { PushSettings } from "./push";
import { call, newKey, useAction, useData, type Group, type Me, type Overview } from "./api";
import { JOIN } from "./join-text";
import { Masthead, Blood, ErrorNote, Loading, dateIn, day, plain, useLang, useStep } from "./ui";

const GROUPS: Group[] = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];

/** One question with a few answers to choose from. */
function Choose<T extends string | number>({ title, name, options, value, onChange, children }: {
  title: string; name: string; options: readonly (readonly [T, ReactNode])[]; value: T | null; onChange: (v: T) => void; children?: ReactNode;
}) {
  return (
    <fieldset>
      <legend>{title}</legend>
      <div className="choices">
        {options.map(([v, label]) => (
          <label key={v}><input type="radio" name={name} required checked={value === v} onChange={() => onChange(v)} /><span>{label}</span></label>
        ))}
      </div>
      {children}
    </fieldset>
  );
}

export function Join({ run }: { run: string }) {
  const { lang } = useLang();
  const t = JOIN[lang];
  const { data: demo } = useData<Overview>(`/runs/${run}`); // for the name of the city's first hospital
  const hospital = demo?.hospitals[0]?.name ?? t.theHospital;
  const send = useAction();
  const [key] = useState(newKey);
  const [name, setName] = useState("");
  const [group, setGroup] = useState<Group | null>(null);
  const [bombay, setBombay] = useState(false);
  const [sex, setSex] = useState<"M" | "F" | "X" | null>(null);
  const [born, setBorn] = useState("");
  const [last, setLast] = useState<"never" | "date" | null>(null);
  const [date, setDate] = useState("");
  const [km, setKm] = useState<number | null>(null);
  const [maxKm, setMaxKm] = useState<number | null>(null);
  const [weightOk, setWeight] = useState(false);
  const [regular, setRegular] = useState(false);
  const [consent, setConsent] = useState(false);
  const year = Number(dateIn(0).slice(0, 4));
  const submit = () => send.run(async () => {
    const { code } = await call<{ code: string }>(`/runs/${run}/join`, {
      name, group: bombay && (group === "O+" || group === "O-") ? (group === "O+" ? "Oh+" : "Oh-") : group, sex, birthYear: Number(born), lastDonation: last === "date" ? date : null, km, maxKm, weightOk, regular, consent, key,
    });
    rememberProfile(run, code);
    location.hash = `/me/${code}`;
  });
  return (
    <div className="page narrow join" lang={lang}>
      <Masthead>
        <h1>{t.title}</h1>
        <p className="lead">{t.lead}</p>
      </Masthead>
      <p className="note"><b>{workspace(run)
        ? lang === "hi" ? "नमूना डेटा के लिए काल्पनिक नाम लिखें। प्रोफ़ाइल का निजी लिंक सुरक्षित रखें।" : "Use a made-up name. Save your private profile link to return during this session."
        : t.demo}</b></p>
      <form className="registration" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {/* Columns on a wide screen, in the same reading order as on a phone. */}
        <div className="columns"><div>
        <label className="field">{t.name}
          <input required maxLength={20} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <Choose title={t.group} name="group" value={group} onChange={setGroup} options={GROUPS.map((g) => [g, <Blood key={g} group={g} />] as const)}>
          {(group === "O+" || group === "O-") && <label className="tick"><input type="checkbox" checked={bombay} onChange={(e) => setBombay(e.target.checked)} /><span>{t.bombay}</span></label>}
        </Choose>
        </div><div>
        <label className="field">{t.born}
          <input type="number" inputMode="numeric" required min={year - 100} max={year} value={born} onChange={(e) => setBorn(e.target.value)} /></label>
        <Choose title={t.sex} name="sex" value={sex} onChange={setSex} options={[["M", t.M], ["F", t.F], ["X", t.X]] as const}>
          <p className="quiet">{t.sexHelp}</p>
        </Choose>
        </div><div>
        <Choose title={t.last} name="last" value={last} onChange={setLast} options={[["never", t.never], ["date", t.before]] as const}>
          {last === "date" && <label className="field">{t.date}
            <input type="date" required max={dateIn(0)} value={date} onChange={(e) => setDate(e.target.value)} /></label>}
        </Choose>
        </div><div>
        <Choose title={t.far(hospital)} name="km" value={km} onChange={setKm} options={[2, 5, 10, 20].map((n) => [n, t.upTo(n)] as const)} />
        <Choose title={t.travel} name="maxKm" value={maxKm} onChange={setMaxKm} options={[5, 10, 25, 50].map((n) => [n, t.within(n)] as const)} />
        </div></div>
        <div className="ticks">
        <label className="tick"><input type="checkbox" required checked={weightOk} onChange={(e) => setWeight(e.target.checked)} /><span>{t.weight}</span></label>
        <label className="tick"><input type="checkbox" checked={regular} onChange={(e) => setRegular(e.target.checked)} /><span>{t.regular}</span></label>
        <label className="tick"><input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span><b>{t.consent}</b></span></label>
        </div>
        <div className="finish">
          <p className="quiet">{t.consentHelp}</p>
          <button className="btn main" disabled={send.busy}>{send.busy ? t.sending : t.join}</button>
        </div>
        <ErrorNote>{send.error && t.error(send.error)}</ErrorNote>
      </form>
    </div>
  );
}

export function MyPage({ code }: { code: string }) {
  const { lang, donor: { locale, reminder } } = useLang();
  const t = JOIN[lang];
  const path = `/me/${encodeURIComponent(code)}`;
  const { data: me, error, reload } = useData<Me>(path, 3000);
  const [gone, setGone] = useState(false);
  const [chat, setChat] = useState<string | null>(null); // a link to the bot that works once
  const act = useAction();
  useStep(gone ? "gone" : me && `${me.paused} ${me.turns.map((x) => x.date).join()}`);
  const run = code.split("~")[0];
  useEffect(() => {
    if (me && !gone) rememberProfile(run, code);
  }, [me, gone, run, code]);
  const back = !workspace(run) && <a className="btn" href={`#/d/${run}/donors`}>{t.back}</a>;
  if (gone) return <div className="page narrow" lang={lang}><Masthead><h1 role="status">{t.gone}</h1></Masthead><p className="lead">{t.goneMore}</p>{back}</div>;
  if (!me) return <Loading error={error} lang={lang} />;
  const change = (sub: string, body: object) => act.run(async () => { await call(path + sub, body); reload(); });
  return (
    <div className="page narrow me" lang={lang}>
      <Masthead>
        <h1>{t.hello(me.name)}</h1>
      </Masthead>
      <p className="lead" role="status">{me.paused ? t.paused : me.restUntil ? t.resting(day(me.restUntil, locale))
        : workspace(run) && me.messages.length ? (me.messages.some(m => !m.said)
          ? lang === "hi" ? "आपके लिए एक नया अनुरोध है।" : "You have a request to answer."
          : t.saidYes)
        : me.reason?.code === "bridge" ? t.saved : me.reason ? t.other : t.ready}</p>
      {me.reminder && <p className="note">{reminder(day(me.reminder.on, locale), me.reminder.sent, me.reminder.telegram)}</p>}
      <section>
        <h2>{t.messages}</h2>
        {!me.messages.length && <p className="quiet">{t.noMessages}</p>}
        {me.messages.map((m) => (
          <a key={m.code} className="card" href={`#/a/${m.code}${workspace(run) && !m.said ? "/chat" : ""}`}>
            <strong><Blood group={m.group} /></strong><span><b>{t.asks(plain(m.group), m.hospital)}</b><br />{m.said ? t.saidYes : t.answer}</span></a>
        ))}
      </section>
      {me.history && <section>
        <h2>{lang === "hi" ? "रक्तदान का इतिहास" : "Donation history"}</h2>
        {!me.history.length && <p className="quiet">{lang === "hi" ? "अभी तक कोई रक्तदान दर्ज नहीं है।" : "No donations recorded yet."}</p>}
        {me.history.map(m => <a key={m.code} className="card" href={`#/a/${m.code}/certificate`}>
          <span><b>{m.hospital}</b><br />{day(m.date, locale)} · {lang === "hi" ? "प्रमाणपत्र देखें" : "View certificate"}</span>
        </a>)}
      </section>}
      {me.regular && <section>
        <h2>{t.turns}</h2>
        {!me.turns.length && <p className="quiet">{t.noTurns}</p>}
        {me.turns.map((x) => (
          <div className="row arrival" key={x.bridgeId + x.date}>
            <span className="fill"><b>{t.turn(day(x.giveBy, locale), x.hospital)}</b></span>
            <button className="small" disabled={act.busy} onClick={() => change("/skip", { bridgeId: x.bridgeId, date: x.date })}>{t.cannot}</button>
          </div>
        ))}
      </section>}
      {me.pushAvailable && <PushSettings key={path} path={path} device={me.pushDevice} reload={reload} />}
      {me.telegram && <section>
        <h2>Telegram</h2>
        <p role="status">{me.telegram === "on" ? <b>{t.connected}</b> : t.connectHelp}</p>
        {me.telegram === "on"
          ? <button className="btn" disabled={act.busy} onClick={() => { setChat(null); change("/telegram/off", {}); }}>{t.disconnect}</button>
          : chat
            ? <><a className="btn main" href={chat} target="_blank" rel="noreferrer">{t.openTelegram}</a><p className="quiet">{t.openHelp}</p></>
            : <button className="btn main" disabled={act.busy} onClick={() => act.run(async () => setChat((await call<{ url: string }>(`${path}/telegram`, {})).url))}>{t.connect}</button>}
      </section>}
      <section>
        <h2>{t.settings}</h2>
        <Choose title={t.travel} name="maxKm" value={me.maxKm} onChange={(maxKm) => change("", { maxKm })} options={[5, 10, 25, 50].map((n) => [n, t.within(n)] as const)} />
        <button className="btn" disabled={act.busy} onClick={() => change("", { paused: !me.paused })}>{me.paused ? t.resume : t.pause}</button>
        <button className="btn danger" disabled={act.busy} onClick={() => confirm(t.removeSure) &&
          act.run(async () => { await call(`${path}/delete`, {}); rememberProfile(run, null); setGone(true); })}>{t.remove}</button>
        <ErrorNote>{act.error && t.error(act.error)}</ErrorNote>
        <p className="quiet">{t.keep}</p>
        {back}
      </section>
    </div>
  );
}
