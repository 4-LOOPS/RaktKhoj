// Live mode, family side: find blood now, one question at a time, then follow the request with a private link.
import { useEffect, useMemo, useRef, useState } from "react";
import { call, newKey, useAction, useData } from "./api";
import {
  COMPONENTS, directions, findPin, hereNow, inIndia, myTracks, placeName, readTrack, saveTrack, STOCK_TEXT, trackLink,
  type Bank, type Component, type LiveRequest, type Place, type Point, type Urgency,
} from "./live-api";
import { MapView } from "./map";
import { donorAccount } from "./signin";
import { Blood, ErrorNote, Icon, Loading, clock, plain, useLang, useStep } from "./ui";
import type { Lang } from "./donor-text";

const GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

const T = {
  en: {
    step: (n: number, of: number) => `Step ${n} of ${of}`,
    group: "What is the patient's blood group?", groupHelp: "Not sure? Choose \"I don't know\". The hospital confirms the group before any donor is asked.",
    dontKnow: "I don't know", rare: "Special or rare group", bombay: "Bombay group (Oh)", bombayHelp: "Only if the hospital's laboratory has confirmed a Bombay group.",
    where: "Where is the patient?", whereHelp: "We use this only to find hospitals and blood banks near you.",
    useHere: "Use my current location", finding: "Finding you…", accuracy: (m: number) => `Accurate to about ${m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`}`,
    denied: "Location is blocked for this website. Use a PIN code, a city or the hospital's name instead.", noGeo: "Could not find your location. Try a PIN code or city instead.",
    pin: "PIN code", pinGo: "Search", pinBad: "No place found for that PIN code.", city: "Or choose a city", hospitalName: "Or search by hospital name",
    pickMap: "Or tap the map", pickHelp: "Tap near the patient's hospital.", outside: "Choose a place in India.",
    hospital: "Which hospital is the patient in?", nearYou: (place: string) => `Near ${place}`, change: "Change place", select: "Select",
    directions: "Directions", call: "Call", verified: "Verified details", notVerified: "Details not yet verified", joined: "On Rakt Radar", notJoined: "Not on Rakt Radar yet",
    notListed: "Hospital not listed?", notListedHelp: "Search its name above, or in another city. Only hospitals in the list can be chosen, because staff there must confirm the request. If yours isn't there, call its blood bank directly.",
    banks: "Blood banks near the hospital", banksHelp: "Stock is shown only when the blood bank's own staff entered it. Always call before you go.",
    away: (km: number) => `${km} km away`, distance: "Distance", list: "List", map: "Map", within: (km: number) => `Within ${km} km`, onlyStock: "Only with stock", updated: (t: string) => `Updated ${t}`,
    units: (n: number) => `${n} ${n === 1 ? "unit" : "units"}`, noBanks: "No blood banks found this close. Try a wider distance.",
    searchDonors: "Search Donors Near Me", searchHelp: "If the banks have no stock or don't answer, ask volunteer donors. The hospital checks the request first.",
    notJoinedStop: "This hospital hasn't joined Rakt Radar yet, so nobody there can confirm a request on this website. Call the blood banks above, or the hospital.",
    details: "A few details for the hospital", patientRef: "Patient's initials", patientAge: "Age (only if the hospital asks)", component: "What did the hospital ask for?",
    howMany: "How many units?", needBy: "Needed by", urgency: "How urgent?", now: "Right now", today: "Today", planned: "Planned",
    hospitalRef: "Hospital request number (optional)", contactName: "Your name", contactPhone: "Phone the hospital can call",
    consent: "I agree that the hospital sees these details, and that donors see only the blood needed, the hospital and the time. No names or phone numbers are shown to donors.",
    preview: "Check the request", previewHelp: "This is what donors will see after the hospital confirms it.",
    send: "Send to the hospital", sending: "Sending…", back: "Back", next: "Continue",
    account: "Sign in to ask for donors", accountHelp: "A request to donors needs a Rakt Radar account with your email, so the hospital knows who sent it and you can follow it on any phone. It takes a minute, and what you chose so far is kept.",
    signIn: "Sign in", signUp: "Create an account", accountNote: "You sign in on Amazon's secure page with your email and a code sent to it. Sign-in by phone number is not offered, because text messages cost money.",
    noAccount: "No account on this website. Sign in is not set up yet.", signedInAs: "Signed in", myAccountRequests: "Sent from your account",
    msgTitle: "Blood donation request", msgLine: "A hospital-confirmed blood requirement needs volunteer donors. If you are available, please respond through the secure link.",
    needLabel: { group: "Blood group", component: "Component", units: "Units required", hospital: "Hospital", by: "Required by" },
    unknown: "To be confirmed by the hospital",
  },
  hi: {
    step: (n: number, of: number) => `चरण ${n} / ${of}`,
    group: "मरीज़ का ब्लड ग्रुप क्या है?", groupHelp: "पक्का नहीं पता? \"मुझे नहीं पता\" चुनें। किसी डोनर से पूछने से पहले अस्पताल ग्रुप की पुष्टि करता है।",
    dontKnow: "मुझे नहीं पता", rare: "खास या दुर्लभ ग्रुप", bombay: "बॉम्बे ग्रुप (Oh)", bombayHelp: "केवल तब, जब अस्पताल की लैब ने बॉम्बे ग्रुप की पुष्टि की हो।",
    where: "मरीज़ कहाँ है?", whereHelp: "इसका उपयोग केवल पास के अस्पताल और ब्लड बैंक ढूँढ़ने के लिए होता है।",
    useHere: "मेरी अभी की जगह इस्तेमाल करें", finding: "जगह ढूँढ़ रहे हैं…", accuracy: (m: number) => `लगभग ${m < 1000 ? `${Math.round(m)} मीटर` : `${(m / 1000).toFixed(1)} किमी`} तक सही`,
    denied: "इस वेबसाइट के लिए जगह बंद है। पिन कोड, शहर या अस्पताल का नाम इस्तेमाल करें।", noGeo: "जगह नहीं मिली। पिन कोड या शहर आज़माएँ।",
    pin: "पिन कोड", pinGo: "खोजें", pinBad: "इस पिन कोड की कोई जगह नहीं मिली।", city: "या शहर चुनें", hospitalName: "या अस्पताल के नाम से खोजें",
    pickMap: "या नक्शे पर टैप करें", pickHelp: "मरीज़ के अस्पताल के पास टैप करें।", outside: "भारत में कोई जगह चुनें।",
    hospital: "मरीज़ किस अस्पताल में है?", nearYou: (place: string) => `${place} के पास`, change: "जगह बदलें", select: "चुनें",
    directions: "रास्ता", call: "फ़ोन करें", verified: "जानकारी जाँची हुई", notVerified: "जानकारी अभी जाँची नहीं गई", joined: "रक्त रडार पर", notJoined: "अभी रक्त रडार पर नहीं",
    notListed: "अस्पताल सूची में नहीं?", notListedHelp: "ऊपर उसका नाम खोजें, या किसी और शहर में। केवल सूची के अस्पताल चुने जा सकते हैं, क्योंकि वहाँ का स्टाफ़ अनुरोध की पुष्टि करता है। अगर आपका अस्पताल नहीं है, तो सीधे उसके ब्लड बैंक को फ़ोन करें।",
    banks: "अस्पताल के पास ब्लड बैंक", banksHelp: "स्टॉक तभी दिखता है जब ब्लड बैंक के अपने स्टाफ़ ने डाला हो। जाने से पहले हमेशा फ़ोन करें।",
    away: (km: number) => `${km} किमी दूर`, distance: "दूरी", list: "सूची", map: "नक्शा", within: (km: number) => `${km} किमी के अंदर`, onlyStock: "केवल स्टॉक वाले", updated: (t: string) => `${t} को अपडेट`,
    units: (n: number) => `${n} यूनिट`, noBanks: "इतने पास कोई ब्लड बैंक नहीं मिला। दूरी बढ़ाएँ।",
    searchDonors: "मेरे पास डोनर खोजें", searchHelp: "अगर बैंकों में स्टॉक नहीं है या वे जवाब नहीं देते, तो स्वयंसेवी डोनरों से पूछें। अस्पताल पहले अनुरोध जाँचता है।",
    notJoinedStop: "यह अस्पताल अभी रक्त रडार से नहीं जुड़ा है, इसलिए वहाँ कोई इस वेबसाइट पर अनुरोध की पुष्टि नहीं कर सकता। ऊपर दिए ब्लड बैंकों या अस्पताल को फ़ोन करें।",
    details: "अस्पताल के लिए कुछ जानकारी", patientRef: "मरीज़ के नाम के पहले अक्षर", patientAge: "उम्र (केवल अगर अस्पताल पूछे)", component: "अस्पताल ने क्या माँगा है?",
    howMany: "कितनी यूनिट?", needBy: "कब तक चाहिए", urgency: "कितना ज़रूरी?", now: "अभी", today: "आज", planned: "पहले से तय",
    hospitalRef: "अस्पताल का अनुरोध नंबर (वैकल्पिक)", contactName: "आपका नाम", contactPhone: "फ़ोन नंबर, जिस पर अस्पताल बात कर सके",
    consent: "मैं सहमत हूँ कि अस्पताल यह जानकारी देखे, और डोनर केवल ज़रूरी खून, अस्पताल और समय देखें। डोनरों को कोई नाम या फ़ोन नंबर नहीं दिखता।",
    preview: "अनुरोध जाँचें", previewHelp: "अस्पताल की पुष्टि के बाद डोनर यही देखेंगे।",
    send: "अस्पताल को भेजें", sending: "भेज रहे हैं…", back: "पीछे", next: "आगे",
    account: "डोनर से पूछने के लिए साइन इन करें", accountHelp: "डोनर से अनुरोध के लिए आपके ईमेल से रक्त रडार खाता चाहिए, ताकि अस्पताल जाने कि किसने भेजा, और आप किसी भी फ़ोन पर इसे देख सकें। एक मिनट लगता है, और अब तक का चुना हुआ बचा रहता है।",
    signIn: "साइन इन करें", signUp: "खाता बनाएँ", accountNote: "आप Amazon के सुरक्षित पेज पर अपने ईमेल और उस पर भेजे गए कोड से साइन इन करते हैं। फ़ोन नंबर से साइन इन नहीं है, क्योंकि SMS का खर्च होता है।",
    noAccount: "इस वेबसाइट पर खाता अभी सेट नहीं है।", signedInAs: "साइन इन है", myAccountRequests: "आपके खाते से भेजे गए",
    msgTitle: "रक्तदान अनुरोध", msgLine: "अस्पताल द्वारा पुष्टि की गई खून की ज़रूरत के लिए स्वयंसेवी डोनर चाहिए। अगर आप उपलब्ध हैं, तो सुरक्षित लिंक से जवाब दें।",
    needLabel: { group: "ब्लड ग्रुप", component: "कंपोनेंट", units: "ज़रूरी यूनिट", hospital: "अस्पताल", by: "कब तक" },
    unknown: "अस्पताल पुष्टि करेगा",
  },
};

type Where = Point & { name: string; accuracy?: number };

/** Choose a place: current location, PIN code, city, hospital name or a tap on the map. */
export function WherePicker({ lang, onChoose, onHospital }: { lang: Lang; onChoose: (w: Where) => void; onHospital?: (p: Place) => void }) {
  const t = T[lang];
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Place[]>([]);
  const [showMap, setShowMap] = useState(false);
  const { data: cities } = useData<{ cities: { id: string; name: string; hi: string; state: string; lat: number; lon: number }[] }>("/live/cities");
  const here = async () => {
    setBusy(true); setProblem("");
    try {
      const p = await hereNow();
      if (!inIndia(p)) { setProblem(t.outside); return; }
      onChoose({ ...p, name: (await placeName(p, lang)) ?? "" });
    } catch (e) {
      setProblem((e as Error).message === "denied" ? t.denied : t.noGeo);
    } finally { setBusy(false); }
  };
  const byPin = async () => {
    if (!/^[1-9]\d{5}$/.test(pin)) { setProblem(t.pinBad); return; }
    setBusy(true); setProblem("");
    const hit = await findPin(pin);
    setBusy(false);
    if (!hit || !inIndia(hit)) setProblem(t.pinBad); else onChoose({ ...hit, name: `${pin}, ${hit.name}` });
  };
  useEffect(() => {
    if (q.trim().length < 3) { setFound([]); return; }
    const timer = setTimeout(() => {
      call<{ places: Place[] }>(`/live/places/search?${new URLSearchParams({ q, kind: "hospital" })}`).then((r) => setFound(r.places)).catch(() => setFound([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <div className="where">
      <button className="btn big" onClick={here} disabled={busy}><Icon name="drop" size={20} />{busy ? t.finding : t.useHere}</button>
      {problem && <p className="note" role="alert">{problem}</p>}
      <form className="inline" onSubmit={(e) => { e.preventDefault(); byPin(); }}>
        <label>{t.pin}<input inputMode="numeric" autoComplete="postal-code" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} /></label>
        <button className="btn ghost" disabled={busy}>{t.pinGo}</button>
      </form>
      <label>{t.city}
        <select defaultValue="" onChange={(e) => {
          const c = cities?.cities.find((x) => x.id === e.target.value);
          if (c) onChoose({ lat: c.lat, lon: c.lon, name: lang === "hi" ? c.hi : c.name });
        }}>
          <option value="" disabled>—</option>
          {cities?.cities.map((c) => <option key={c.id} value={c.id}>{lang === "hi" ? c.hi : c.name}, {c.state}</option>)}
        </select>
      </label>
      {onHospital && <label>{t.hospitalName}<input type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></label>}
      {found.length > 0 && <ul className="place-list compact">{found.map((p) => (
        <li key={p.id}><button className="row" onClick={() => onHospital?.(p)}><Icon name="hospital" size={20} /><span><b>{p.name}</b><br />{p.city}, {p.state}</span></button></li>
      ))}</ul>}
      <button className="link" onClick={() => setShowMap((v) => !v)}>{t.pickMap}</button>
      {showMap && <>
        <p className="quiet">{t.pickHelp}</p>
        <MapView label={t.pickMap} center={{ lat: 22.5, lon: 79 }} markers={[]} height={320}
          onPick={async (p) => { if (inIndia(p)) onChoose({ ...p, name: (await placeName(p, lang)) ?? "" }); else setProblem(t.outside); }} />
      </>}
      <p className="quiet fine">Place names come from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>. Only the point or PIN you choose is sent to it.</p>
    </div>
  );
}

const Badge = ({ ok, yes, no }: { ok: boolean; yes: string; no: string }) => <span className={`pill ${ok ? "good" : "quiet"}`}>{ok ? yes : no}</span>;

function PlaceCard({ p, lang, action }: { p: Place; lang: Lang; action?: React.ReactNode }) {
  const t = T[lang];
  return (
    <li className="place-card">
      <div>
        <b>{p.name}</b>
        <p className="quiet">{p.address ?? `${p.city}, ${p.state}`}{p.km !== null && <> · {p.km} km</>}</p>
        <p className="pills"><Badge ok={p.staffed} yes={t.joined} no={t.notJoined} /><Badge ok={p.verified} yes={t.verified} no={t.notVerified} /></p>
      </div>
      <div className="place-actions">
        <a className="btn ghost small" href={directions(p)} target="_blank" rel="noreferrer">{t.directions}</a>
        {p.phone && <a className="btn ghost small" href={`tel:${p.phone}`}><Icon name="phone" size={18} />{t.call}</a>}
        {action}
      </div>
    </li>
  );
}

export function BankList({ at, group, component, units, lang }: { at: Point; group: string | null; component: Component; units: number; lang: Lang }) {
  const t = T[lang];
  const [km, setKm] = useState(25);
  const [only, setOnly] = useState(false);
  const [view, setView] = useState<"list" | "map">("list");
  const q = new URLSearchParams({ lat: String(at.lat), lon: String(at.lon), component, units: String(units), km: String(km), ...(group && { group }), ...(only && { only: "available" }) });
  const { data, error } = useData<{ banks: Bank[]; widened: boolean }>(`/live/banks?${q}`);
  const locale = lang === "hi" ? "hi-IN" : "en-IN";
  return (
    <section className="banks" aria-labelledby="banks">
      <h2 id="banks">{t.banks}</h2>
      <p className="quiet">{t.banksHelp}</p>
      <div className="filters">
        <div role="group" aria-label={t.map} className="seg">
          {(["list", "map"] as const).map((v) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{t[v]}</button>)}
        </div>
        <label>{t.distance}<select value={km} onChange={(e) => setKm(Number(e.target.value))}>{[10, 25, 50, 100].map((k) => <option key={k} value={k}>{t.within(k)}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />{t.onlyStock}</label>
      </div>
      {!data ? <Loading error={error} lang={lang} /> : <>
        {data.widened && <p className="note">{t.noBanks}</p>}
        {view === "map" && <MapView label={t.banks} center={at} markers={data.banks.map((b) => ({ id: b.id, lat: b.lat, lon: b.lon, label: `${b.name}: ${STOCK_TEXT[b.state][lang]}`, tone: STOCK_TEXT[b.state].tone }))} />}
        <ul className="place-list">
          {data.banks.map((b) => (
            <li key={b.id} className="place-card">
              <div>
                <b>{b.name}</b>
                <p className="quiet">{b.address ? `${b.address} · ` : ""}{b.km !== null && t.away(b.km)}</p>
                <p className="pills">
                  <span className={`pill ${STOCK_TEXT[b.state].tone}`}>{STOCK_TEXT[b.state][lang]}</span>
                  {b.group && <span className="pill quiet"><Blood group={b.group} /> · {COMPONENTS.find((c) => c.id === component)?.[lang]}</span>}
                  {b.units !== null && ["available", "limited", "call"].includes(b.state) && <span className="pill quiet">{t.units(b.units)}</span>}
                </p>
                {b.updatedAt && <p className="quiet fine">{t.updated(`${new Date(b.updatedAt).toLocaleDateString(locale)} ${clock(b.updatedAt, locale)}`)}</p>}
              </div>
              <div className="place-actions">
                {b.phone && <a className="btn small" href={`tel:${b.phone}`}><Icon name="phone" size={18} />{t.call}</a>}
                <a className="btn ghost small" href={directions(b)} target="_blank" rel="noreferrer">{t.directions}</a>
              </div>
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}

const localInput = (ms: number) => new Date(ms - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

const DRAFT = "rakt-find-draft";
interface NeedForm {
  patientRef: string; patientAge: string; component: Component; units: number; neededBy: string;
  urgency: Urgency; hospitalRef: string; contactName: string; contactPhone: string; consent: boolean;
}
interface Draft { step: "details"; group: string | null; rare: boolean; where: Where | null; hospital: Place | null; form: NeedForm; key: string }
function readDraft(): Draft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT);
    if (!raw) return null;
    sessionStorage.removeItem(DRAFT);
    return JSON.parse(raw);
  } catch { return null; }
}

export function FindBlood() {
  const { lang, button } = useLang();
  const t = T[lang];
  // What was chosen before going to sign in comes back afterwards (this tab only).
  const [draft] = useState(readDraft);
  const [step, setStep] = useState<"group" | "where" | "hospital" | "banks" | "details" | "preview">(draft?.step ?? "group");
  const [group, setGroup] = useState<string | null>(draft?.group ?? null);
  const [rare, setRare] = useState(draft?.rare ?? false);
  const [where, setWhere] = useState<Where | null>(draft?.where ?? null);
  const [hospital, setHospital] = useState<Place | null>(draft?.hospital ?? null);
  const [form, setForm] = useState<NeedForm>(draft?.form ?? {
    patientRef: "", patientAge: "", component: "red-cells", units: 1, neededBy: localInput(Date.now() + 4 * 3600e3),
    urgency: "now", hospitalRef: "", contactName: "", contactPhone: "", consent: false,
  });
  const [key] = useState(() => draft?.key ?? newKey());
  const signedIn = donorAccount.useSignedIn();
  const goSignIn = (signUp: boolean) => {
    try { sessionStorage.setItem(DRAFT, JSON.stringify({ step: "details", group, rare, where, hospital, form, key })); } catch { /* storage off */ }
    donorAccount.signIn("#/find", signUp);
  };
  const send = useAction();
  useStep(step);
  const order = ["group", "where", "hospital", "banks", "details", "preview"];
  const n = order.indexOf(step) + 1;
  const head = (title: string, help?: string, back?: () => void) => (
    <header className="step-head">
      {back && <button className="link" onClick={back}><Icon name="back" />{t.back}</button>}
      <p className="quiet">{t.step(n, order.length)}</p>
      <div className="step-bar" aria-hidden="true"><span style={{ width: `${(n / order.length) * 100}%` }} /></div>
      <h1>{title}</h1>
      {help && <p className="quiet">{help}</p>}
    </header>
  );
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  if (step === "group") return (
    <div className="page narrow find" lang={lang}>
      {head(t.group, t.groupHelp)}
      <div className="groups">
        {GROUPS.map((g) => <button key={g} aria-pressed={group === g} onClick={() => { setGroup(g); setStep("where"); }}><Icon name="drop" size={20} /><Blood group={g} /></button>)}
      </div>
      <div className="choices-row">
        <button className="btn ghost" onClick={() => { setGroup(null); setStep("where"); }}>{t.dontKnow}</button>
        <button className="btn ghost" aria-expanded={rare} onClick={() => setRare((r) => !r)}>{t.rare}</button>
      </div>
      {rare && <div className="note">
        <p>{t.bombayHelp}</p>
        <div className="choices-row">{["Oh+", "Oh-"].map((g) => <button key={g} className="btn ghost" onClick={() => { setGroup(g); setStep("where"); }}>{t.bombay} {plain(g.slice(2))}</button>)}</div>
      </div>}
      <div className="lang-corner">{button}</div>
    </div>
  );

  if (step === "where") return (
    <div className="page narrow find" lang={lang}>
      {head(t.where, t.whereHelp, () => setStep("group"))}
      <WherePicker lang={lang} onChoose={(w) => { setWhere(w); setStep("hospital"); }}
        onHospital={(p) => { setHospital(p); setWhere({ lat: p.lat, lon: p.lon, name: p.city }); setStep("banks"); }} />
    </div>
  );

  if (step === "hospital" && where) return (
    <div className="page narrow find" lang={lang}>
      {head(t.hospital, where.name ? t.nearYou(where.name) : undefined, () => setStep("where"))}
      {where.accuracy !== undefined && <p className="quiet fine">{t.accuracy(where.accuracy)}</p>}
      <Hospitals at={where} lang={lang} onSelect={(p) => { setHospital(p); setStep("banks"); }} />
      <details className="note"><summary>{t.notListed}</summary><p>{t.notListedHelp}</p></details>
    </div>
  );

  if (step === "banks" && hospital) return (
    <div className="page find" lang={lang}>
      {head(hospital.name, hospital.city, () => setStep(where ? "hospital" : "where"))}
      <BankList at={hospital} group={group} component={form.component} units={form.units} lang={lang} />
      <div className="sticky-action">
        {hospital.staffed
          ? <><p className="quiet">{t.searchHelp}</p><button className="btn big" onClick={() => setStep("details")}><Icon name="donors" size={20} />{t.searchDonors}</button></>
          : <p className="note">{t.notJoinedStop}</p>}
      </div>
    </div>
  );

  if ((step === "details" || step === "preview") && hospital && !signedIn) return (
    <div className="page narrow find" lang={lang}>
      {head(t.account, t.accountHelp, () => setStep("banks"))}
      {donorAccount.canSignIn ? <div className="stack">
        <button className="btn big" onClick={() => goSignIn(false)}>{t.signIn}</button>
        <button className="btn ghost big" onClick={() => goSignIn(true)}>{t.signUp}</button>
      </div> : <p className="note">{t.noAccount}</p>}
      <p className="quiet fine">{t.accountNote}</p>
    </div>
  );

  if (step === "details" && hospital) {
    const okPhone = /^\+?\d{10,13}$/.test(form.contactPhone.replace(/[^\d+]/g, ""));
    const ready = okPhone && form.consent && form.units >= 1 && !!form.neededBy;
    return (
      <div className="page narrow find" lang={lang}>
        {head(t.details, undefined, () => setStep("banks"))}
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ready) setStep("preview"); }}>
          <fieldset><legend>{t.component}</legend>
            <div className="choices">{COMPONENTS.map((c) => (
              <label key={c.id}><input type="radio" name="component" checked={form.component === c.id} onChange={() => set("component", c.id)} /><span>{c[lang]}</span></label>
            ))}</div>
          </fieldset>
          <label>{t.howMany}
            <span className="stepper">
              <button type="button" aria-label="−" onClick={() => set("units", Math.max(1, form.units - 1))}><Icon name="minus" /></button>
              <output aria-live="polite">{form.units}</output>
              <button type="button" aria-label="+" onClick={() => set("units", Math.min(10, form.units + 1))}><Icon name="plus" /></button>
            </span>
          </label>
          <fieldset><legend>{t.urgency}</legend>
            <div className="seg">{(["now", "today", "planned"] as const).map((u) => <button type="button" key={u} aria-pressed={form.urgency === u} onClick={() => set("urgency", u)}>{t[u]}</button>)}</div>
          </fieldset>
          <label>{t.needBy}<input type="datetime-local" required value={form.neededBy} min={localInput(Date.now())} onChange={(e) => set("neededBy", e.target.value)} /></label>
          <label>{t.patientRef}<input maxLength={12} autoComplete="off" value={form.patientRef} onChange={(e) => set("patientRef", e.target.value)} /></label>
          <label>{t.patientAge}<input inputMode="numeric" maxLength={3} value={form.patientAge} onChange={(e) => set("patientAge", e.target.value.replace(/\D/g, ""))} /></label>
          <label>{t.hospitalRef}<input maxLength={40} value={form.hospitalRef} onChange={(e) => set("hospitalRef", e.target.value)} /></label>
          <label>{t.contactName}<input autoComplete="name" maxLength={60} value={form.contactName} onChange={(e) => set("contactName", e.target.value)} /></label>
          <label>{t.contactPhone}<input type="tel" autoComplete="tel" required value={form.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} aria-invalid={form.contactPhone !== "" && !okPhone} /></label>
          <label className="check"><input type="checkbox" checked={form.consent} onChange={(e) => set("consent", e.target.checked)} />{t.consent}</label>
          <button className="btn big" disabled={!ready}>{t.next}</button>
        </form>
      </div>
    );
  }

  if (step === "preview" && hospital) {
    const needBy = new Date(form.neededBy);
    const locale = lang === "hi" ? "hi-IN" : "en-IN";
    const submit = () => send.run(async () => {
      const r = await call<{ id: string; token: string }>("/donor/family/requests", {
        key, group: group ?? "unknown", hospitalId: hospital.id, ...form,
        units: form.units, neededBy: needBy.toISOString(), patientAge: form.patientAge || null,
      });
      saveTrack(r.id, r.token);
      try { sessionStorage.removeItem(DRAFT); } catch { /* storage off */ }
      location.hash = `#/track/${r.id}~${r.token}`;
    });
    return (
      <div className="page narrow find" lang={lang}>
        {head(t.preview, t.previewHelp, () => setStep("details"))}
        <article className="message-preview">
          <h2>{t.msgTitle}</h2>
          <dl>
            <dt>{t.needLabel.group}</dt><dd>{group ? <Blood group={group} /> : t.unknown}</dd>
            <dt>{t.needLabel.component}</dt><dd>{COMPONENTS.find((c) => c.id === form.component)?.[lang]}</dd>
            <dt>{t.needLabel.units}</dt><dd>{form.units}</dd>
            <dt>{t.needLabel.hospital}</dt><dd>{hospital.name}, {hospital.city}</dd>
            <dt>{t.needLabel.by}</dt><dd>{needBy.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" })}, {clock(needBy.toISOString(), locale)}</dd>
          </dl>
          <p>{t.msgLine}</p>
        </article>
        <ErrorNote>{send.error}</ErrorNote>
        <button className="btn big" onClick={submit} disabled={send.busy}>{send.busy ? t.sending : t.send}</button>
      </div>
    );
  }
  return null;
}

function Hospitals({ at, lang, onSelect }: { at: Point; lang: Lang; onSelect: (p: Place) => void }) {
  const t = T[lang];
  const { data, error } = useData<{ places: Place[]; widened: boolean }>(`/live/places?${new URLSearchParams({ lat: String(at.lat), lon: String(at.lon), kind: "hospital", km: "25" })}`);
  if (!data) return <Loading error={error} lang={lang} />;
  const sorted = [...data.places].sort((a, b) => Number(b.staffed) - Number(a.staffed) || (a.km ?? 0) - (b.km ?? 0));
  return <ul className="place-list">{sorted.map((p) => <PlaceCard key={p.id} p={p} lang={lang} action={<button className="btn small" onClick={() => onSelect(p)}>{t.select}</button>} />)}</ul>;
}

/** The blood bank search on its own, for the "Blood Banks" link. */
export function BloodBanks() {
  const { lang } = useLang();
  const t = T[lang];
  const [where, setWhere] = useState<Where | null>(null);
  const [group, setGroup] = useState("");
  const [component, setComponent] = useState<Component>("red-cells");
  return (
    <div className="page find" lang={lang}>
      <header className="step-head"><h1>{lang === "hi" ? "ब्लड बैंक" : "Blood banks"}</h1><p className="quiet">{t.banksHelp}</p></header>
      {!where ? <div className="narrow-box"><WherePicker lang={lang} onChoose={setWhere} onHospital={(p) => setWhere({ lat: p.lat, lon: p.lon, name: p.name })} /></div> : <>
        <div className="filters">
          <button className="link" onClick={() => setWhere(null)}>{t.change}{where.name && `: ${where.name}`}</button>
          <label>{t.needLabel.group}<select value={group} onChange={(e) => setGroup(e.target.value)}><option value="">—</option>{GROUPS.map((g) => <option key={g} value={g}>{plain(g)}</option>)}</select></label>
          <label>{t.needLabel.component}<select value={component} onChange={(e) => setComponent(e.target.value as Component)}>{COMPONENTS.map((c) => <option key={c.id} value={c.id}>{c[lang]}</option>)}</select></label>
        </div>
        <BankList at={where} group={group || null} component={component} units={1} lang={lang} />
      </>}
    </div>
  );
}

// ---- Tracking ----
const STATUS: Record<string, { en: string; hi: string }> = {
  pending: { en: "Waiting for the hospital to check", hi: "अस्पताल की जाँच का इंतज़ार" },
  info: { en: "The hospital needs more information", hi: "अस्पताल को और जानकारी चाहिए" },
  rejected: { en: "Not confirmed by the hospital", hi: "अस्पताल ने पुष्टि नहीं की" },
  approved: { en: "Confirmed by the hospital", hi: "अस्पताल ने पुष्टि की" },
  asking: { en: "Confirmed. Asking donors", hi: "पुष्टि हुई। डोनरों से पूछ रहे हैं" },
  enough: { en: "Enough donors are coming", hi: "पर्याप्त डोनर आ रहे हैं" },
  none_left: { en: "All nearby donors have been asked", hi: "पास के सभी डोनर से पूछा जा चुका है" },
  closed: { en: "Closed by the hospital", hi: "अस्पताल ने बंद किया" },
  cancelled: { en: "Cancelled", hi: "रद्द" },
};
const DONOR_STATE: Record<string, string> = { yes: "Availability confirmed", "on-way": "On the way", arrived: "Arrived", donated: "Gave blood" };

function usePost<T>(path: string, body: unknown, every: number) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const [turn, setTurn] = useState(0);
  const json = JSON.stringify(body);
  useEffect(() => {
    let live = true, timer = 0;
    const load = async () => {
      if (!document.hidden) {
        try { const data = await call<T>(path, JSON.parse(json)); if (live) setState({ data }); }
        catch (e) { if (live) setState((s) => ({ ...s, error: (e as Error).message })); }
      }
      if (live && every) timer = window.setTimeout(load, every);
    };
    load();
    return () => { live = false; clearTimeout(timer); };
  }, [path, json, every, turn]);
  return { ...state, reload: () => setTurn((x) => x + 1) };
}

export function Track({ link, shared = false }: { link: string; shared?: boolean }) {
  const { lang } = useLang();
  const [id, secret] = link.split("~");
  useEffect(() => { if (!shared && secret) saveTrack(id, secret); }, [id, secret, shared]);
  const { data, error, reload } = usePost<LiveRequest>(`/live/requests/${id}/${shared ? "shared" : "track"}`, shared ? { share: secret } : { token: secret }, 8000);
  const act = useAction();
  const [share, setShare] = useState("");
  const [answer, setAnswer] = useState("");
  const [say, setSay] = useState<Record<string, string>>({});
  const locale = lang === "hi" ? "hi-IN" : "en-IN";
  if (!data) return <div className="page narrow"><Loading error={error} lang={lang} /></div>;
  const r = data;
  const post = (what: string, body: object = {}) => act.run(async () => { await call(`/live/requests/${id}/${what}`, { token: secret, ...body }); reload(); });
  const done = ["closed", "cancelled", "rejected"].includes(r.status);
  const steps = [
    { ok: true, text: lang === "hi" ? "अनुरोध भेजा गया" : "Request sent" },
    { ok: !["pending", "info", "rejected"].includes(r.status), text: lang === "hi" ? "अस्पताल ने पुष्टि की" : "Hospital verified" },
    { ok: true, text: lang === "hi" ? "पास के ब्लड बैंक देखे गए" : "Nearby blood centres checked" },
    { ok: r.counts.matched > 0, text: `${lang === "hi" ? "संभावित डोनर मिले" : "Potential donors matched"}: ${r.counts.matched}` },
    { ok: r.counts.told > 0, text: `${lang === "hi" ? "सूचना सेवा ने स्वीकार की" : "Notifications accepted by providers"}: ${r.counts.told}` },
    { ok: r.counts.willing > 0, text: `${lang === "hi" ? "मदद को तैयार डोनर" : "Donors willing to help"}: ${r.counts.willing}` },
    { ok: r.counts.onWay > 0, text: `${lang === "hi" ? "रास्ते में डोनर" : "Donors on the way"}: ${r.counts.onWay}` },
    { ok: r.counts.donated > 0, text: `${lang === "hi" ? "रक्तदान पूरे" : "Donations completed"}: ${r.counts.donated}` },
  ];
  return (
    <div className="page track" lang={lang}>
      <header className="step-head">
        <p className="quiet">{lang === "hi" ? "अनुरोध" : "Request"} {r.id}{r.readOnly && ` · ${lang === "hi" ? "केवल देखने के लिए" : "Read-only"}`}</p>
        <h1>{r.group === "unknown" ? (lang === "hi" ? "ग्रुप की पुष्टि बाकी" : "Group to be confirmed") : <Blood group={r.group} />} · {r.units} {r.units === 1 ? "unit" : "units"} · {r.componentName}</h1>
        <p><b>{r.hospital.name}</b>, {r.hospital.city}</p>
        <p className={`status-line ${done ? "quiet" : ""}`} role="status">{STATUS[r.status]?.[lang] ?? r.status}</p>
        {r.reason && <p className="note">{r.reason}</p>}
      </header>
      <div className="track-grid">
        <section aria-labelledby="progress">
          <h2 id="progress">{lang === "hi" ? "प्रगति" : "Progress"}</h2>
          <ol className="progress">{steps.map((s, i) => <li key={i} className={s.ok ? "ok" : ""}>{s.ok && <Icon name="check" size={18} />}{s.text}</li>)}</ol>
          {r.counts.dashboardOnly > 0 && <p className="quiet fine">{lang === "hi" ? `${r.counts.dashboardOnly} डोनर ने अनुरोध केवल अपने पेज पर देखा, कोई संदेश नहीं भेजा गया।` : `${r.counts.dashboardOnly} ${r.counts.dashboardOnly === 1 ? "donor sees" : "donors see"} it only on their own page; no outside message was sent.`}</p>}
          {r.outreach === "off" && <p className="note">{lang === "hi" ? "इस वेबसाइट पर अभी डोनरों से पूछना बंद है। नीचे दिए ब्लड बैंकों को फ़ोन करें।" : "Asking donors is switched off on this website for now. Call the blood banks below."}</p>}
          {r.question && !r.readOnly && <form className="note stack" onSubmit={(e) => { e.preventDefault(); post("answer", { answer }); }}>
            <p><b>{r.question}</b></p>
            <label>{lang === "hi" ? "आपका जवाब" : "Your answer"}<textarea value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={300} /></label>
            <button className="btn" disabled={act.busy || !answer.trim()}>{lang === "hi" ? "भेजें" : "Send"}</button>
          </form>}
        </section>
        <section aria-labelledby="donors">
          <h2 id="donors">{lang === "hi" ? "डोनर जिन्होंने हाँ कहा" : "Donors who accepted"}</h2>
          {!r.donors.length && <p className="quiet">{lang === "hi" ? "जवाब आते ही यहाँ दिखेंगे।" : "They will appear here as they answer."}</p>}
          <ul className="donor-cards">{r.donors.map((d) => (
            <li key={d.ref} className="donor-card">
              <b>{d.ref}</b>
              <span className="quiet">{lang === "hi" ? `लगभग ${d.km} किमी दूर` : `About ${d.km} km away`}</span>
              <span className="pill good">{DONOR_STATE[d.state] ?? d.state}</span>
              {d.eta && <span className="quiet">{lang === "hi" ? `पहुँचने में लगभग ${d.eta} मिनट` : `Estimated arrival: ${d.eta} min`}</span>}
              {d.phone && <a className="btn ghost small" href={`tel:${d.phone}`}><Icon name="phone" size={18} />{lang === "hi" ? "फ़ोन" : "Call"}</a>}
              {d.canMessage && <form className="inline" onSubmit={(e) => { e.preventDefault(); post("message", { ref: d.ref, text: say[d.ref] }); setSay((s) => ({ ...s, [d.ref]: "" })); }}>
                <input aria-label={`Message ${d.ref}`} value={say[d.ref] ?? ""} maxLength={500} onChange={(e) => setSay((s) => ({ ...s, [d.ref]: e.target.value }))} placeholder={lang === "hi" ? "सुरक्षित संदेश" : "Secure message"} />
                <button className="btn small" disabled={!say[d.ref]?.trim()}>{lang === "hi" ? "भेजें" : "Send"}</button>
              </form>}
              {r.messages?.filter((m) => m.ref === d.ref).map((m, i) => <p key={i} className={`msg ${m.from}`}>{m.text}</p>)}
            </li>
          ))}</ul>
        </section>
      </div>
      {!done && <BankList at={r.hospital} group={r.group === "unknown" ? null : r.group} component={r.component} units={r.units} lang={lang} />}
      <section aria-labelledby="history">
        <h2 id="history">{lang === "hi" ? "क्या हुआ" : "What happened"}</h2>
        <ol className="events">{[...r.events].reverse().map((e, i) => <li key={i} className={e.kind}><time>{clock(e.at, locale)}</time> {e.text}</li>)}</ol>
      </section>
      {!r.readOnly && <section className="track-actions" aria-label="Actions">
        <ErrorNote>{act.error}</ErrorNote>
        <button className="btn ghost" onClick={() => act.run(async () => {
          const s = await call<{ share: string }>(`/live/requests/${id}/share`, { token: secret });
          const url = `${location.origin}/#/shared/${id}~${s.share}`;
          setShare(url);
          if (navigator.share) navigator.share({ title: "Rakt Radar", url }).catch(() => {});
          else navigator.clipboard?.writeText(url).catch(() => {});
        })}>{lang === "hi" ? "रिश्तेदारों के साथ शेयर करें (केवल देखने के लिए)" : "Share with relatives (read-only)"}</button>
        {share && <p className="quiet fine">{share} <button className="link" onClick={() => post("unshare")}>{lang === "hi" ? "सभी शेयर लिंक बंद करें" : "Turn off all shared links"}</button></p>}
        <p className="quiet fine">{lang === "hi" ? "आपका निजी लिंक:" : "Your private link:"} <button className="link" onClick={() => navigator.clipboard?.writeText(trackLink(id, secret))}>{lang === "hi" ? "कॉपी करें" : "Copy"}</button></p>
        {!done && <button className="btn ghost danger" onClick={() => { if (confirm(lang === "hi" ? "अनुरोध रद्द करें?" : "Cancel this request?")) post("cancel"); }}>{lang === "hi" ? "अनुरोध रद्द करें" : "Cancel request"}</button>}
        <button className="link" onClick={() => { const what = prompt(lang === "hi" ? "क्या गलत हुआ?" : "What went wrong?"); if (what) post("report", { what }); }}>{lang === "hi" ? "संदिग्ध गतिविधि की रिपोर्ट करें" : "Report suspicious activity"}</button>
      </section>}
    </div>
  );
}

/** "Track Request": the requests made in this browser. */
export function MyRequests() {
  const { lang } = useLang();
  const t = T[lang];
  const ids = useMemo(myTracks, []);
  const signedIn = donorAccount.useSignedIn();
  return (
    <div className="page narrow" lang={lang}>
      <h1>{lang === "hi" ? "अनुरोध ट्रैक करें" : "Track a request"}</h1>
      {signedIn && <AccountRequests lang={lang} />}
      {!signedIn && !ids.length && <p className="quiet">{lang === "hi" ? "इस ब्राउज़र में कोई अनुरोध नहीं। साइन इन करें, या अनुरोध भेजने पर मिला निजी लिंक खोलें।" : "No requests in this browser. Sign in, or open the private link you got when you sent the request."}</p>}
      {!signedIn && donorAccount.canSignIn && <button className="btn ghost" onClick={() => donorAccount.signIn("#/track")}>{t.signIn}</button>}
      {!signedIn && <ul className="place-list">{ids.map((id) => { const s = readTrack(id); return s && <li key={id}><a className="row" href={`#/track/${id}~${s}`}><Icon name="drop" size={20} /><span>{lang === "hi" ? "अनुरोध" : "Request"} <b>{id}</b></span></a></li>; })}</ul>}
      <a className="btn" href="#/find">{lang === "hi" ? "खून खोजें" : "Find blood now"}</a>
    </div>
  );
}

function AccountRequests({ lang }: { lang: Lang }) {
  const { data, error } = useData<{ requests: { id: string; token: string; hospital: string; group: string; units: number; createdAt: string; status: string }[] }>("/donor/family/requests");
  if (!data) return <Loading error={error} lang={lang} />;
  if (!data.requests.length) return <p className="quiet">{lang === "hi" ? "आपके खाते से अभी कोई अनुरोध नहीं भेजा गया।" : "No requests sent from your account yet."}</p>;
  return (
    <section>
      <h2>{T[lang].myAccountRequests}</h2>
      <ul className="place-list">{data.requests.map((r) => (
        <li key={r.id}><a className="row" href={`#/track/${r.id}~${r.token}`} onClick={() => saveTrack(r.id, r.token)}><Icon name="drop" size={20} />
          <span><b><Blood group={r.group} /> · {r.units}</b> · {r.hospital}<br />{STATUS[r.status]?.[lang] ?? r.status} · {new Date(r.createdAt).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN")}</span></a></li>
      ))}</ul>
    </section>
  );
}

export const useScrollTop = (dep: unknown) => { const f = useRef(true); useEffect(() => { if (f.current) { f.current = false; return; } scrollTo(0, 0); }, [dep]); };
