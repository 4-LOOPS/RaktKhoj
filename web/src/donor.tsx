import { useState } from "react";
import { call, useAction, useData, type AlertView, type InboxMessage } from "./api";
import { TEXT } from "./donor-text";
import { SignIn } from "./signin-page";
import { START } from "./start-text";
import { Masthead, Blood, ErrorNote, Loading, day, plain, useLang, useStep, when } from "./ui";

export function DonorInbox({ run }: { run: string }) {
  const { data, error, status } = useData<{ messages: InboxMessage[] }>(`/runs/${run}/inbox`, 2000);
  const { lang } = useLang();
  const t = START[lang];
  if (status === 401) return <SignIn />;
  if (!data) return <Loading error={error} lang={lang} />;
  const open = data.messages.filter((m) => m.state === "open");
  const done = data.messages.filter((m) => m.state !== "open");
  const card = (m: InboxMessage) => (
    <a className="card" key={m.code} href={`#/a/${m.code}/chat`}>
      <strong><Blood group={m.group} /></strong>
      <span><b>{m.name}</b><small>{t.away(m.km)}</small><span>{t.state[m.state]}</span></span>
    </a>
  );
  return (
    <div className="page narrow inbox" lang={lang}>
      <Masthead art="phone">
        <h1>{open.length ? t.toAnswer(open.length) : t.noneWaiting}</h1>
        <p className="lead">{data.messages.length ? t.simulated : t.notYet}</p>
      </Masthead>
      {!data.messages.length && <a className="btn main" href={`#/d/${run}`}>{t.seeSteps}</a>}
      {open.length > 0 && <div className="messages pending">{open.map(card)}</div>}
      {done.length > 0 && <><h2>{t.settled}</h2><div className="messages">{done.map(card)}</div></>}
    </div>
  );
}

export function DonorReply({ code }: { code: string }) {
  const path = `/alerts/${encodeURIComponent(code)}`;
  const { data: a, error, reload } = useData<AlertView>(path, 4000);
  const { lang } = useLang();
  const [step, setStep] = useState<"ask" | "date">("ask");
  const [last, setLast] = useState<"never" | "date" | null>(null);
  const [date, setDate] = useState("");
  const act = useAction();
  useStep(a && (a.state === "open" ? step : `${a.state}${a.onWay}`));
  if (!a) return <Loading error={error} lang={lang} />;

  const t = TEXT[lang];
  const by = a.giveBy ? day(a.giveBy, t.locale) : when(a.neededBy, t);
  const run = code.split("~")[0];
  const send = (body: object) => act.run(async () => { await call(`${path}/reply`, body); reload(); });
  const failed = <ErrorNote>{act.error && t.error(act.error)}</ErrorNote>;
  const neverPay = <p className="note"><b>{t.neverPay}</b> {t.neverPayMore}</p>;

  let screen;
  if (a.state !== "open") {
    const [title, body] = t.settled(a.state, a.name, a.hospital.name, by, a.restUntil && day(a.restUntil, t.locale));
    const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a.hospital.name)}`;
    screen = <>
      <Masthead>
        <h1 role="status">{title}</h1>
      </Masthead>
      <p className="lead">{body}</p>
      {a.state === "donated" && a.reminder && <p className="note" role="status">{t.reminder(day(a.reminder.on, t.locale), a.reminder.sent, a.reminder.telegram)}</p>}
      {a.state === "donated" && <a className="btn main" href={`#/a/${code}/certificate`}>{t.seeCertificate}</a>}
      {a.state === "yes" && <>
        {a.giveFrom && <p className="note"><b>{t.from(day(a.giveFrom, t.locale))}</b></p>}
        {a.onWay && <p className="note" role="status"><b>{t.onWay}</b></p>}
        <ul className="tips">{t.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>
        <a className={a.onWay || a.giveFrom ? "btn main" : "btn"} href={maps} target="_blank" rel="noreferrer">{t.directions}</a>
        {!a.onWay && !a.giveFrom && <button className="btn main" disabled={act.busy} onClick={() =>
          act.run(async () => { await call(`${path}/on-the-way`, {}); reload(); })}>{act.busy ? t.sending : t.leaving}</button>}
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
          <legend><Masthead><h1>{t.when}</h1></Masthead></legend>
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
      <Masthead>
        <p className="quiet">{t.messageFor(a.name, plain(a.donorGroup))}</p>
        <h1>{t.need(plain(a.group), a.km)}</h1>
      </Masthead>
      <p className="lead">{t.details(a.units, a.hospital.name, by)}</p>
      {a.giveBy && <p>{t.planned}{a.giveFrom && ` ${t.from(day(a.giveFrom, t.locale))}`}</p>}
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
      {screen}
    </div>
  );
}

export function Certificate({ code }: { code: string }) {
  const { data: a, error } = useData<AlertView>(`/alerts/${encodeURIComponent(code)}`);
  const { lang } = useLang();
  if (!a) return <Loading error={error} lang={lang} />;
  const t = TEXT[lang], c = t.certificate;
  const given = a.state === "donated" && a.settledOn;
  return (
    <div className="page narrow" lang={lang}>
      {given ? <>
        <section className="certificate">
          <img className="seal" src="/ruby.jpg" width="100" height="100" alt="" />
          <h1>{c.title}</h1>
          <p className="who">{a.name}</p>
          <p>{c.body(a.hospital.name, day(given, t.locale))}</p>
          <p className="quiet">Rakt Radar. {c.sample}</p>
        </section>
        <button className="btn main" onClick={() => print()}>{c.print}</button>
      </> : <Masthead><h1>{c.none}</h1></Masthead>}
      <a className="btn" href={`#/a/${code}`}>{c.back}</a>
    </div>
  );
}
