import { useEffect, useRef, useState } from "react";
import { call, useAction, useData, type ChatView, type Group } from "./api";
import { CHAT, answer } from "./chat-text";
import { TEXT } from "./donor-text";
import { Masthead, ErrorNote, Loading, dateIn, day, plain, useLang, when } from "./ui";

const GROUPS: Group[] = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];

/** The donor's questions as a chat. In the public demo it previews WhatsApp. A real message links here too. The server decides which question comes next. */
export function Chat({ code }: { code: string }) {
  const path = `/alerts/${encodeURIComponent(code)}/chat`;
  const { data, error, reload } = useData<ChatView>(path, 5000);
  const [latest, setLatest] = useState<ChatView | null>(null);
  const { lang } = useLang();
  const [text, setText] = useState("");
  const [asksDate, setAsksDate] = useState(false);
  const [levels, setLevels] = useState({ haemoglobin: "", platelets: "", wbc: "" });
  const [file, setFile] = useState("");
  const [wrong, setWrong] = useState("");
  const [told, setTold] = useState(false); // kept only on this page, because the server does not save it
  const act = useAction();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { setLatest(data ?? null); }, [data]);
  const c = latest ?? data;
  const place = c && `${c.log.length} ${c.step} ${c.state}`;
  const before = useRef(place);
  useEffect(() => {
    if (before.current !== undefined && place !== before.current) {
      end.current?.scrollIntoView({ block: "end" });
      end.current?.focus({ preventScroll: true });
    }
    before.current = place;
  }, [place]);
  if (!c) return <Loading error={error} lang={lang} />;

  const t = CHAT[lang];
  const by = c.giveBy ? day(c.giveBy, t.locale) : when(c.neededBy, t);
  const say = (value: unknown) => act.run(async () => {
    const now = await call<ChatView>(path, { step: c.step, value });
    if (now.end === "private") setTold(true);
    setLatest(now);
    setText(""); setAsksDate(false); setWrong("");
    reload();
  });
  const question = (step: string) => ({
    start: t.hello(c, by), group: t.group, weight: t.weight, recent: t.recent(c.restDays), illness: t.illness, levels: t.levels, certificate: t.certificate,
  } as Record<string, string>)[step];
  const last = c.state === "yes" ? t.end.yes(c.hospital.name, by)
    : c.state === "resting" && c.restUntil ? t.end.resting(day(c.restUntil, t.locale))
    : c.state === "late" ? t.end.late
    : c.state === "donated" ? t.end.donated
    : c.state === "no" ? (told ? t.end.private : t.end[(c.end as "no" | "group" | "weight" | null) ?? "no"]) : t.end.other;
  const button = (label: string, value: unknown) => <button key={label} disabled={act.busy} onClick={() => say(value)}>{label}</button>;
  const number = (s: string) => (s.trim() === "" ? null : Number(s));
  const LEVELS = [["haemoglobin", t.hb, "0.1"], ["platelets", t.platelets, "1"], ["wbc", t.wbc, "1"]] as const;

  return (
    <div className="page narrow chat" lang={lang}>
      <Masthead art="phone">
        <h1>{c.demo ? t.title : t.realTitle}</h1>
        <p className="quiet">{c.demo ? t.sample : `${t.realSample} ${TEXT[lang].privacyStaff}`}</p>
      </Masthead>
      <div className="thread">
        {c.log.map((x) => (
          <div key={x.step} className="turn">
            <p className="them">{question(x.step)}</p>
            <p className="me">{answer(t, x.step, x.said)}</p>
          </div>
        ))}
        <div ref={end} tabIndex={-1} className="now" role="status">
          <p className="them">{c.step === "end" ? last : question(c.step)}</p>
          {c.step === "end" && c.state === "yes" && c.haemoglobin !== null && c.haemoglobin < 12.5 && <p className="them"><b>{t.low}</b></p>}
        </div>
        <div className="replies">
          {c.step === "start" && [button(t.yes, "yes"), button(t.no, "no")]}
          {c.step === "group" && <><div className="four">{GROUPS.map((g) => button(plain(g), g))}</div>{button(t.unsure, "unsure")}</>}
          {c.step === "weight" && <form onSubmit={(e) => { e.preventDefault(); say(number(text)); }}>
            <label className="field">{t.kg}<input type="number" inputMode="decimal" step="any" required min={20} max={300} value={text} onChange={(e) => setText(e.target.value)} /></label>
            <button disabled={act.busy}>{act.busy ? t.sending : t.send}</button></form>}
          {c.step === "recent" && !asksDate && <>{button(t.recentNo(c.restDays), "no")}<button onClick={() => setAsksDate(true)}>{t.recentYes}</button></>}
          {c.step === "recent" && asksDate && <form onSubmit={(e) => { e.preventDefault(); say(text); }}>
            <label className="field">{t.date}<input type="date" required autoFocus max={dateIn(0)} value={text} onChange={(e) => setText(e.target.value)} /></label>
            <button disabled={act.busy}>{act.busy ? t.sending : t.send}</button></form>}
          {c.step === "illness" && (["no", "yes", "centre"] as const).map((v) => button(t.ill[v], v))}
          {c.step === "levels" && <form onSubmit={(e) => { e.preventDefault(); say({ haemoglobin: number(levels.haemoglobin), platelets: number(levels.platelets), wbc: number(levels.wbc) }); }}>
            {LEVELS.map(([k, label, step]) => <label className="field" key={k}>{label}
              <input type="number" inputMode="decimal" step={step} min={0} value={levels[k]} onChange={(e) => setLevels({ ...levels, [k]: e.target.value })} /></label>)}
            <button disabled={act.busy || !Object.values(levels).some(Boolean)}>{act.busy ? t.sending : t.send}</button>
            <button type="button" disabled={act.busy} onClick={() => say(null)}>{t.skip}</button></form>}
          {c.step === "certificate" && <>
            <label className="field">{t.choose}<input type="file" accept="image/*,application/pdf" onChange={(e) => {
              const f = e.target.files?.[0];
              const ok = f && f.size <= 5_000_000 && /^(image\/|application\/pdf$)/.test(f.type);
              setFile(ok ? f.name : ""); setWrong(f && !ok ? t.tooBig : "");
            }} /></label>
            <p className="quiet">{t.file}</p>
            <button disabled={act.busy || !file} onClick={() => say(true)}>{t.send}</button>
            {button(t.skip, false)}</>}
        </div>
      </div>
      <ErrorNote>{wrong || (act.error && t.error(act.error))}</ErrorNote>
      {c.state === "donated" && c.reminder && <p className="note" role="status">{TEXT[lang].reminder(day(c.reminder.on, t.locale), c.reminder.sent, c.reminder.telegram)}</p>}
      {c.state === "donated" && <a className="btn main" href={`#/a/${code}/certificate`}>{t.see}</a>}
      {c.state === "yes" && <a className="btn main" href={`#/a/${code}`}>{t.more}</a>}
      {c.demo && <a className="btn" href={`#/d/${code.split("~")[0]}/donors`}>{t.back}</a>}
    </div>
  );
}
