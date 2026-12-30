import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { TEXT, saveLang, savedLang, type Lang } from "./donor-text";
import { FAMILY } from "./family-text";

const PATHS = {
  drop: "M12 3s6.500 7 6.500 11.500a6.500 6.500 0 0 1-13 0C5.500 10 12 3 12 3z",
  back: "M15 5l-7 7 7 7",
  check: "M5 12.500l4.500 4.500L19 7.500",
  phone: "M5 4h4l1.600 4.600-2.300 1.700a12 12 0 0 0 5.400 5.400l1.700-2.300L20 15v4a1.500 1.500 0 0 1-1.600 1.500A15.500 15.500 0 0 1 3.500 5.600 1.500 1.500 0 0 1 5 4z",
  family: "M12 20s-7.500-4.700-7.500-10A4.200 4.200 0 0 1 12 7.500 4.200 4.200 0 0 1 19.500 10c0 5.300-7.500 10-7.500 10z",
  hospital: "M5 21V5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v16M3 21h18M12 7.500v5M9.500 10h5M10 21v-4h4v4",
  minus: "M6 12h12",
  plus: "M6 12h12M12 6v12",
};
export const Icon = ({ name, size = 24 }: { name: keyof typeof PATHS; size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill={name === "drop" ? "currentColor" : "none"}
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name]} /></svg>
);

/** Show a proper minus sign, and read it aloud as "negative". */
export const Blood = ({ group }: { group: string }) => (
  <><span aria-hidden="true">{group.replace("-", "−")}</span><span className="sr">{spoken(group)}</span></>
);
export const spoken = (g: string) => g.replace("-", " negative").replace("+", " positive");
export const plain = (g: string) => g.replace("-", "−");

/**
 * When a screen changes without a new address, its old button disappears and keyboard focus is lost.
 * Puts focus back on `area`, or on the page itself and back to the top.
 */
export function useStep(step: string | undefined, area?: RefObject<HTMLElement | null>) {
  const before = useRef(step);
  useEffect(() => {
    const changed = before.current !== undefined && step !== undefined && before.current !== step;
    if (step !== undefined) before.current = step;
    if (!changed) return;
    if (!area) scrollTo(0, 0);
    if (!document.activeElement || document.activeElement === document.body) {
      (area ? area.current : document.querySelector("main"))?.focus({ preventScroll: true });
    }
  }, [step, area]);
}

/** The chosen language, and the button that changes it. */
export function useLang() {
  const [lang, setLang] = useState<Lang>(savedLang);
  const other: Lang = lang === "en" ? "hi" : "en";
  const button = <button type="button" className="lang" lang={other} onClick={() => { setLang(other); saveLang(other); }}>{other === "hi" ? "हिंदी" : "English"}</button>;
  return { lang, donor: TEXT[lang], button };
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const clock = (iso: string, locale = "en-IN") =>
  new Date(iso).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
export const day = (date: string, locale = "en-IN") =>
  new Date(`${date}T00:00:00`).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
/** Today in India plus some days, as YYYY-MM-DD. */
export const dateIn = (days: number) => new Date(Date.now() + 5.5 * 36e5 + days * 864e5).toISOString().slice(0, 10);
export function when(iso: string, words = { locale: "en-IN", today: "today", tomorrow: "tomorrow" }) {
  const d = new Date(iso);
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  const name = days === 0 ? words.today : days === 1 ? words.tomorrow : d.toLocaleDateString(words.locale, days > 6 ? { day: "numeric", month: "long" } : { weekday: "long" });
  return words.locale === "hi-IN" ? `${name} ${clock(iso, words.locale)}` : `${clock(iso)} ${name}`;
}

export const STATUS = FAMILY.en.status;

export const ErrorNote = ({ children }: { children?: ReactNode }) =>
  children ? <p className="error" role="alert">{children}</p> : null;

export const NeverPay = ({ lang = "en" }: { lang?: Lang }) => (
  <p className="note"><b>{TEXT[lang].neverPay}</b> {TEXT[lang].neverPayMore}</p>
);

export const Loading = ({ error }: { error?: string }) => error
  ? <div className="page narrow"><h1>We could not open this</h1><ErrorNote>{error}</ErrorNote><a className="btn" href="#/">Go to the start</a></div>
  : <p className="page narrow quiet" role="status">Loading…</p>;
