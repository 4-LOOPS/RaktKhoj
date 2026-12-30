import { useState } from "react";
import { call, useAction, useData, type AlertView, type InboxMessage } from "./api";
import { TEXT, saveLang, savedLang, type Lang } from "./donor-text";
import { SignIn } from "./signin-page";
import { Blood, ErrorNote, Loading, day, plain, plural, useStep, when } from "./ui";

const LABEL: Record<InboxMessage["state"], string> = {
  open: "Waiting for an answer", yes: "Said yes", no: "Said no", resting: "Resting", late: "Not needed now",
};

export function DonorInbox({ run }: { run: string }) {
  const { data, error, status } = useData<{ messages: InboxMessage[] }>(`/runs/${run}/inbox`, 2000);
  if (status === 401) return <SignIn />;
  if (!data) return <Loading error={error} />;
  const open = data.messages.filter((m) => m.state === "open");
  const done = data.messages.filter((m) => m.state !== "open");
  const card = (m: InboxMessage) => (
    <a className="card" key={m.code} href={`#/a/${m.code}`}>
      <strong><Blood group={m.group} /></strong>
      <span><b>{m.name}</b>, about {m.km} km away<br />{LABEL[m.state]}</span>
    </a>
  );
  return (
    <div className="page narrow">
      <h1>{open.length ? `${plural(open.length, "donor")} to answer` : "No messages waiting"}</h1>
      <p className="lead">{data.messages.length
        ? "These are simulated phones. Open one and answer as that donor."
        : "Donors get a message only after the hospital confirms a request."}</p>
      {!data.messages.length && <a className="btn main" href={`#/d/${run}`}>See the steps</a>}
      {open.map(card)}
      {done.length > 0 && <><h2>Already settled</h2>{done.map(card)}</>}
    </div>
  );
}

export function DonorReply({ code }: { code: string }) {
  const path = `/alerts/${encodeURIComponent(code)}`;
  const { data: a, error, reload } = useData<AlertView>(path, 4000);
  const [lang, setLang] = useState<Lang>(savedLang);
  const [step, setStep] = useState<"ask" | "date">("ask");
  const [last, setLast] = useState<"never" | "date" | null>(null);
  const [date, setDate] = useState("");
  const act = useAction();
  useStep(a && (a.state === "open" ? step : "settled"));
  if (!a) return <Loading error={error} />;

  const t = TEXT[lang];
  const by = when(a.neededBy, t);
  const run = code.split("~")[0];
  const send = (body: object) => act.run(async () => { await call(`${path}/reply`, body); reload(); });
  const failed = <ErrorNote>{act.error && t.error(act.error)}</ErrorNote>;
  const neverPay = <p className="note"><b>{t.neverPay}</b> {t.neverPayMore}</p>;
  const other: Lang = lang === "en" ? "hi" : "en";

  let screen;
  if (a.state !== "open") {
    const [title, body] = t.settled(a.state, a.name, a.hospital.name, by, a.restUntil && day(a.restUntil, t.locale));
    const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a.hospital.name)}`;
    screen = <>
      <h1 role="status">{title}</h1>
      <p className="lead">{body}</p>
      {a.state === "yes" && <>
        <ul className="tips">{t.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>
        <a className="btn main" href={maps} target="_blank" rel="noreferrer">{t.directions}</a>
        {neverPay}
        <button className="btn" disabled={act.busy} onClick={() => confirm(t.withdrawSure) &&
          act.run(async () => { await call(`${path}/withdraw`, {}); reload(); })}>{act.busy ? t.sending : t.withdraw}</button>
        {failed}
      </>}
      {a.demo && <a className="btn" href={`#/d/${run}/donors`}>{t.allDonors}</a>}
    </>;
  } else if (step === "date") {
    const ready = last === "never" || (last === "date" && date !== "");
    screen = <>
      <form onSubmit={(e) => { e.preventDefault(); if (ready) send({ answer: "yes", lastDonation: last === "date" ? date : null }); }}>
        <fieldset>
          <legend><h1>{t.when}</h1></legend>
          <p className="quiet">{t.whenHelp}</p>
          <div className="choices">
            <label><input type="radio" name="last" checked={last === "never"} onChange={() => setLast("never")} /><span>{t.never}</span></label>
            <label><input type="radio" name="last" checked={last === "date"} onChange={() => setLast("date")} /><span>{t.before}</span></label>
          </div>
        </fieldset>
        {last === "date" && <label className="field">{t.date}
          <input type="date" required max={a.today} value={date} onChange={(e) => setDate(e.target.value)} /></label>}
        <button className="btn main" disabled={!ready || act.busy}>{act.busy ? t.sending : t.send}</button>
        <button type="button" className="btn" onClick={() => setStep("ask")}>{t.back}</button>
      </form>
      {failed}
    </>;
  } else {
    screen = <>
      <p className="quiet">{t.messageFor(a.name, plain(a.donorGroup))}</p>
      <h1>{t.need(plain(a.group), a.km)}</h1>
      <p className="lead">{t.details(a.units, a.hospital.name, by)}</p>
      <button className="btn main" onClick={() => setStep("date")}>{t.yes}</button>
      <button className="btn" disabled={act.busy} onClick={() => send({ answer: "no" })}>{t.no}</button>
      {failed}
      <p className="quiet">{a.demo ? t.privacy : t.privacyStaff}</p>
      {neverPay}
      {a.demo && <a className="btn" href={`#/d/${run}/donors`}>{t.allDonors}</a>}
    </>;
  }
  return (
    <div className="page narrow" lang={lang}>
      <button className="lang" lang={other} onClick={() => { setLang(other); saveLang(other); }}>{other === "hi" ? "हिंदी" : "English"}</button>
      {screen}
    </div>
  );
}
