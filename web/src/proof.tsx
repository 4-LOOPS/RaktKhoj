import { useState } from "react";
import { useData } from "./api";
import type { Lang } from "./donor-text";
import { PROOF_TEXT } from "./proof-text";
import { Masthead, Icon, Loading, useLang } from "./ui";

interface Way { disturbed: number; notNeeded: number; minutes: number | null; enoughShare: number; noneShare: number }
interface Proof {
  choices: { requests: number; donors: number; yes: number; miss: number; seed: number };
  waveMinutes: number; replyMinutes: number; firstReplyMinutes: number; waves: Way; everyone: Way;
}

const YES = [10, 30, 50, 80];
const MISS = [0, 20, 50];
const num = (n: number, lang: Lang) => n.toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", { maximumFractionDigits: 1 });


/** Two bars for one measure, each labelled with its number, so colour is never the only clue. */
function Pair({ label, w, e, lang, t }: { label: string; w: number; e: number; lang: Lang; t: typeof PROOF_TEXT.en }) {
  const most = Math.max(w, e, 1);
  return (
    <div className="pair-bars">
      <p>{label}</p>
      {[[t.rakt, w, "rakt"], [t.everyone, e, "all"]].map(([name, value, kind]) => (
        <div className={`bar ${kind}`} key={kind as string}>
          <span>{name}</span>
          <span className="track"><span style={{ width: `${Math.max(1.5, (100 * (value as number)) / most)}%` }} /></span>
          <b>{num(value as number, lang)}</b>
        </div>
      ))}
    </div>
  );
}

export function ProofPage({ run }: { run: string }) {
  const { lang } = useLang();
  const t = PROOF_TEXT[lang];
  const [yes, setYes] = useState(30);
  const [miss, setMiss] = useState(20);
  const { data, error } = useData<Proof>(`/simulate?yes=${yes}&miss=${miss}`);
  const choose = (name: string, list: number[], value: number, set: (n: number) => void) => (
    <fieldset>
      <legend>{name}</legend>
      <div className={`choices ${list.length === 4 ? "four" : "three"}`}>
        {list.map((n) => <button key={n} type="button" aria-pressed={value === n} onClick={() => set(n)}>{t.percent(n)}</button>)}
      </div>
    </fieldset>
  );
  const w = data?.waves, e = data?.everyone;
  const fewer = w && e && e.disturbed ? Math.round(100 * (1 - w.disturbed / e.disturbed)) : 0;
  return (
    <div className="page narrow proof" lang={lang}>
      <Masthead art="results">
        <a className="link" href={`#/d/${run}`}><Icon name="back" />{t.back}</a>
        <h1>{t.title}</h1>
      </Masthead>
      <p className="lead">{t.lead(data?.choices.requests ?? 300, data?.choices.donors ?? 1500)}</p>
      <div className="proof-columns">
      <div>
      {choose(t.yes, YES, yes, setYes)}
      {choose(t.miss, MISS, miss, setMiss)}
      {!w || !e ? <Loading error={error} lang={lang} /> : <section aria-live="polite">
        <p className="note strong">{t.summary(fewer, w.disturbed, e.disturbed)}</p>
        <div className="bars" aria-hidden="true">
          <Pair label={t.disturbed} w={w.disturbed} e={e.disturbed} lang={lang} t={t} />
          <Pair label={t.notNeeded} w={w.notNeeded} e={e.notNeeded} lang={lang} t={t} />
          {w.minutes !== null && e.minutes !== null && <Pair label={t.minutes} w={w.minutes} e={e.minutes} lang={lang} t={t} />}
        </div>
        {w.minutes !== null && e.minutes !== null && <p>{t.faster(w.minutes, e.minutes)}</p>}
        {w.noneShare > 0 && <p className="quiet">{t.none(w.noneShare)}</p>}
      </section>}
      </div>
      {w && e && <div>
        <table>
          <caption>{t.table}</caption>
          <thead><tr><td /><th scope="col">{t.rakt}</th><th scope="col">{t.everyone}</th></tr></thead>
          <tbody>
            <tr><th scope="row">{t.disturbed}</th><td>{num(w.disturbed, lang)}</td><td>{num(e.disturbed, lang)}</td></tr>
            <tr><th scope="row">{t.notNeeded}</th><td>{num(w.notNeeded, lang)}</td><td>{num(e.notNeeded, lang)}</td></tr>
            <tr><th scope="row">{t.minutes}</th><td>{w.minutes === null ? "–" : num(w.minutes, lang)}</td><td>{e.minutes === null ? "–" : num(e.minutes, lang)}</td></tr>
          </tbody>
        </table>
        <h2>{t.how}</h2>
        <ul className="tips">{t.rules(data.waveMinutes, data.replyMinutes, data.firstReplyMinutes).map((x) => <li key={x}>{x}</li>)}</ul>
      </div>}
      </div>
    </div>
  );
}
