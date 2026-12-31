import type { AlertView } from "./api";

export type Lang = "en" | "hi";
type Settled = Exclude<AlertView["state"], "open">;

const KEY = "rakt-radar-lang";
export const savedLang = (): Lang => { try { return localStorage.getItem(KEY) === "hi" ? "hi" : "en"; } catch { return "en"; } };
export const saveLang = (lang: Lang) => { try { localStorage.setItem(KEY, lang); } catch { /* private window */ } };

const en = {
  locale: "en-IN",
  messageFor: (name: string, group: string) => `Message for ${name}, ${group} (simulated)`,
  need: (group: string, km: number) => `${group} blood needed about ${km} km away`,
  details: (units: number, hospital: string, by: string) =>
    `${units} ${units === 1 ? "unit" : "units"} for a patient at ${hospital}, by ${by}. The hospital has confirmed this.`,
  yes: "Yes, I can go",
  no: "Not this time",
  privacy: "If you say yes, the family sees your first name, blood group and rough distance. They do not see your number or address.",
  privacyStaff: "If you say yes, the hospital sees your first name, blood group and rough distance. The family does not see your name. Nobody sees your number or address here.",
  neverPay: "Never pay a donor.",
  neverPayMore: "Giving blood is always free. The blood centre tests all blood and decides who can donate.",
  when: "When did you last give blood?",
  whenHelp: "Include donations anywhere, not only through us.",
  never: "I have never given",
  before: "I have given before",
  date: "Date, or your best guess",
  send: "Send my yes",
  sending: "Sending…",
  back: "Back",
  tips: ["Eat a meal and drink water first.", "Bring a photo ID.", "The centre does a health check and decides if you can donate."],
  directions: "Get directions",
  withdraw: "I can no longer come",
  withdrawSure: "Tell the hospital you can no longer come? You cannot undo this.",
  planned: "This is for a planned treatment. You can come on any day until then.",
  from: (date: string) => `Your rest ends on ${date}. Please come on or after that day.`,
  leaving: "I am on the way",
  onWay: "The hospital knows you are on the way. Travel safely.",
  seeCertificate: "See my thank-you certificate",
  reminder: (date: string, sent: boolean, telegram: boolean) => sent
    ? `Reminder sent: you can give blood again from ${date}.${telegram ? " It went to your Telegram." : ""}`
    : `We will remind you that you can give again from ${date}.${telegram ? " It will come on Telegram." : ""} In the demo, the reminder comes 2 minutes after the donation.`,
  certificate: {
    title: "Thank you for giving blood",
    body: (hospital: string, date: string) => `gave blood at ${hospital} on ${date}, freely and without payment.`,
    sample: "Sample certificate from a demo. The person and the hospital are invented.",
    print: "Print or save as PDF", back: "Back", none: "There is no certificate for this message",
  },
  allDonors: "Back to all donors (demo)",
  error: (message: string) => message,
  today: "today",
  tomorrow: "tomorrow",
  settled: (s: Settled, name: string, hospital: string, by: string, rest: string | null): [string, string] => ({
    yes: [`Thank you, ${name}. Please come`, `Go to the blood centre at ${hospital} by ${by}.`],
    no: ["No problem", "Thank you for telling us. We will not ask you again about this request."],
    resting: ["Thank you. Your body needs rest first", `You can give blood again from ${rest}. We will not ask you before then.`],
    late: ["Thank you. You are not needed this time", "Enough donors have said yes, or the request has ended. We may ask you another time."],
    ended: ["Thank you. You no longer need to come", "This request has ended. We may ask you another time."],
    donated: [`Thank you for giving blood, ${name}`, `You can give again from ${rest}. We will not ask you before then.`],
    withdrew: ["Thank you for telling us", "The hospital knows you cannot come, and more donors will be asked if needed. We may ask you another time."],
    "no-show": ["We are sorry you could not come", "Thank you for offering. We may ask you another time."],
  } as Record<Settled, [string, string]>)[s],
};

const hi: typeof en = {
  locale: "hi-IN",
  messageFor: (name, group) => `${name}, ${group} के लिए संदेश (सिर्फ़ डेमो)`,
  need: (group, km) => `करीब ${km} किमी दूर ${group} खून चाहिए`,
  details: (units, hospital, by) => `${hospital} में एक मरीज़ को ${by} तक ${units} यूनिट खून चाहिए। अस्पताल ने इसकी पुष्टि की है।`,
  yes: "हाँ, मैं तैयार हूँ",
  no: "इस बार नहीं",
  privacy: "हाँ कहने पर परिवार को आपका पहला नाम, ब्लड ग्रुप और अंदाज़न दूरी दिखेगी। आपका नंबर या पता नहीं दिखेगा।",
  privacyStaff: "हाँ कहने पर अस्पताल को आपका पहला नाम, ब्लड ग्रुप और अंदाज़न दूरी दिखेगी। परिवार को आपका नाम नहीं दिखेगा। यहाँ किसी को आपका नंबर या पता नहीं दिखेगा।",
  neverPay: "रक्तदाता को कभी पैसे न दें।",
  neverPayMore: "रक्तदान हमेशा मुफ़्त होता है। ब्लड सेंटर हर खून की जाँच करता है और तय करता है कि कौन रक्तदान कर सकता है।",
  when: "आपने पिछली बार रक्तदान कब किया था?",
  whenHelp: "कहीं भी किया हो, वह भी गिनें।",
  never: "कभी नहीं किया",
  before: "पहले किया है",
  date: "तारीख, या अंदाज़ से",
  send: "मेरी हाँ भेजें",
  sending: "भेज रहे हैं…",
  back: "वापस",
  tips: ["पहले खाना खाएँ और पानी पिएँ।", "फ़ोटो वाला पहचान पत्र साथ लाएँ।", "सेंटर आपकी सेहत जाँचेगा और तय करेगा कि आप रक्तदान कर सकते हैं या नहीं।"],
  directions: "रास्ता देखें",
  withdraw: "अब मेरा आना नहीं हो पाएगा",
  withdrawSure: "अस्पताल को बता दें कि अब आपका आना नहीं हो पाएगा? इसे बदला नहीं जा सकेगा।",
  planned: "यह पहले से तय इलाज के लिए है। आप उस दिन तक किसी भी दिन आ सकते हैं।",
  from: (date) => `आपका आराम का समय ${date} को पूरा होगा। कृपया उसी दिन या उसके बाद आइए।`,
  leaving: "मैं रास्ते में हूँ",
  onWay: "अस्पताल को पता है कि आप रास्ते में हैं। संभलकर आइए।",
  seeCertificate: "मेरा धन्यवाद प्रमाणपत्र देखें",
  reminder: (date, sent, telegram) => sent
    ? `याद दिला दिया गया: आप ${date} से फिर रक्तदान कर सकते हैं।${telegram ? " यह संदेश आपके Telegram पर गया।" : ""}`
    : `हम आपको याद दिलाएँगे कि आप ${date} से फिर रक्तदान कर सकते हैं।${telegram ? " यह संदेश Telegram पर आएगा।" : ""} डेमो में यह संदेश रक्तदान के 2 मिनट बाद आता है।`,
  certificate: {
    title: "रक्तदान के लिए धन्यवाद",
    body: (hospital, date) => `ने ${date} को ${hospital} में बिना किसी भुगतान के, अपनी इच्छा से रक्तदान किया।`,
    sample: "यह डेमो का नमूना प्रमाणपत्र है। व्यक्ति और अस्पताल असली नहीं हैं।",
    print: "प्रिंट करें या PDF बनाएँ", back: "वापस", none: "इस संदेश का कोई प्रमाणपत्र नहीं है",
  },
  allDonors: "सभी रक्तदाताओं पर वापस (डेमो)",
  error: () => "कुछ गड़बड़ हुई। इंटरनेट और तारीख जाँचें, फिर कोशिश करें।",
  today: "आज",
  tomorrow: "कल",
  settled: (s, name, hospital, by, rest) => ({
    yes: [`धन्यवाद, ${name}। कृपया आइए`, `${by} तक ${hospital} के ब्लड सेंटर पहुँचें।`],
    no: ["कोई बात नहीं", "बताने के लिए धन्यवाद। इस ज़रूरत के लिए हम आपसे दोबारा नहीं पूछेंगे।"],
    resting: ["धन्यवाद। अभी आपके शरीर को आराम चाहिए", `आप ${rest} से फिर रक्तदान कर सकते हैं। उससे पहले हम आपसे नहीं पूछेंगे।`],
    late: ["धन्यवाद। इस बार आपकी ज़रूरत नहीं है", "काफ़ी लोग हाँ कह चुके हैं, या यह ज़रूरत अब नहीं रही। हम आपसे फिर कभी पूछ सकते हैं।"],
    ended: ["धन्यवाद। अब आपको आने की ज़रूरत नहीं है", "यह ज़रूरत अब नहीं रही। हम आपसे फिर कभी पूछ सकते हैं।"],
    donated: [`रक्तदान के लिए धन्यवाद, ${name}`, `आप ${rest} से फिर रक्तदान कर सकते हैं। उससे पहले हम आपसे नहीं पूछेंगे।`],
    withdrew: ["बताने के लिए धन्यवाद", "अस्पताल को पता चल गया है कि आपका आना नहीं हो पाएगा। ज़रूरत हुई तो और रक्तदाताओं से पूछा जाएगा। हम आपसे फिर कभी पूछ सकते हैं।"],
    "no-show": ["कोई बात नहीं कि आप नहीं आ सके", "मदद की पेशकश के लिए धन्यवाद। हम आपसे फिर कभी पूछ सकते हैं।"],
  } as Record<Settled, [string, string]>)[s],
};

export const TEXT = { en, hi };
