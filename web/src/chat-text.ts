import type { ChatView } from "./api";
import type { Lang } from "./donor-text";
import { day, plain } from "./ui";

const en = {
  locale: "en-IN",
  title: "WhatsApp preview", sample: "Simulated. No real message is sent.",
  hello: (c: ChatView, by: string) => `Hello ${c.name}. ${plain(c.group)} blood is needed about ${c.km} km from you: ${c.units} ${c.units === 1 ? "unit" : "units"} at ${c.hospital.name}, by ${by}. The hospital has confirmed this. Can you help?`,
  yes: "Willing", no: "Not this time",
  group: "Thank you! A few quick questions. What is your blood group?", unsure: "I am not sure",
  weight: "How much do you weigh? The number is only checked, not saved.", kg: "Weight in kg",
  recent: (days: number) => `Have you given blood anywhere in the last ${days} days?`,
  recentNo: (days: number) => `No, not in ${days} days`, recentYes: "Yes", date: "When? Your best guess is fine",
  illness: "Do you have any illness of the blood, or one that can spread through blood? You do not need to name it. We do not save this answer.",
  ill: { no: "No", yes: "Yes", centre: "I will tell the blood centre" },
  levels: "Your place is saved. If you know them from a recent test report, you can add these. Only the hospital's staff will use them. You can skip this.",
  hb: "Haemoglobin (g/dL)", platelets: "Platelets (per µL)", wbc: "WBC (per µL)", skip: "Skip",
  certificate: "Have you given blood before? You can choose a photo or PDF of your donation certificate. You can skip this.",
  choose: "Choose a file", file: "In this demo the file stays on your phone and is not sent. Please do not use a real certificate.", tooBig: "Choose a photo or PDF smaller than 5 MB.",
  send: "Send", sending: "Sending…",
  said: { answered: "Answered privately", given: "Shared", certificate: "Certificate chosen", skipped: "Skipped", weightOk: "45 kg or more", weightLow: "Less than 45 kg", never: "No" },
  low: "Your haemoglobin is below 12.5 g/dL, which blood centres usually need. Please call the centre before you travel. They will test it again and decide.",
  end: {
    no: "No problem. Thank you for telling us. We will not ask again about this request.",
    group: "Thank you. We have corrected your blood group. This patient needs a different group, so you are not needed this time.",
    weight: "Thank you for offering. Donors must weigh at least 45 kg, so we will not ask you for now.",
    private: "Thank you for being honest. Please do not come for this request. A blood centre or doctor can tell you privately if you can donate. We have paused messages to you.",
    resting: (date: string) => `Thank you! Your body needs rest first. You can give blood again from ${date}. We will not ask you before then.`,
    late: "Thank you! Enough donors have already said yes, or the request has ended. You are not needed this time.",
    yes: (place: string, by: string) => `Thank you! Please go to the blood centre at ${place} by ${by}. Eat first, drink water and bring a photo ID. The centre does a health check and decides if you can donate. Never accept or pay money for blood.`,
    donated: "Thank you for giving blood! Please rest. We will not ask you again until your rest time ends.",
    other: "Thank you. This request is settled.",
  },
  see: "See my thank-you certificate",
  more: "Directions, on the way, or cannot come", back: "Back to all donors (demo)",
  error: (m: string) => m, today: "today", tomorrow: "tomorrow",
};

const hi: typeof en = {
  locale: "hi-IN",
  title: "WhatsApp का नमूना", sample: "सिर्फ़ डेमो। कोई असली संदेश नहीं जाता।",
  hello: (c, by) => `नमस्ते ${c.name}। आपसे करीब ${c.km} किमी दूर ${plain(c.group)} खून चाहिए: ${c.hospital.name} में ${c.units} यूनिट, ${by} तक। अस्पताल ने इसकी पुष्टि की है। क्या आप मदद कर सकते हैं?`,
  yes: "हाँ, मैं तैयार हूँ", no: "इस बार नहीं",
  group: "धन्यवाद! कुछ छोटे सवाल हैं। आपका ब्लड ग्रुप क्या है?", unsure: "मुझे पक्का नहीं पता",
  weight: "आपका वज़न कितना है? हम इसे सिर्फ़ जाँचते हैं, सेव नहीं करते।", kg: "वज़न, किलो में",
  recent: (days) => `क्या आपने पिछले ${days} दिनों में कहीं भी रक्तदान किया है?`,
  recentNo: (days) => `नहीं, ${days} दिनों में नहीं`, recentYes: "हाँ", date: "कब? अंदाज़ से भी बता सकते हैं",
  illness: "क्या आपको खून की कोई बीमारी है, या ऐसी बीमारी जो खून से फैल सकती है? बीमारी का नाम बताने की ज़रूरत नहीं है। हम यह जवाब सेव नहीं करते।",
  ill: { no: "नहीं", yes: "हाँ", centre: "मैं ब्लड सेंटर को बताऊँगा/बताऊँगी" },
  levels: "आपकी जगह पक्की हो गई है। अगर हाल की जाँच रिपोर्ट से पता हो, तो ये जानकारी दे सकते हैं। इसे सिर्फ़ अस्पताल के कर्मचारी इस्तेमाल करेंगे। आप इसे छोड़ भी सकते हैं।",
  hb: "हीमोग्लोबिन (g/dL)", platelets: "प्लेटलेट्स (प्रति µL)", wbc: "WBC (प्रति µL)", skip: "छोड़ें",
  certificate: "क्या आपने पहले रक्तदान किया है? आप अपने प्रमाणपत्र की फ़ोटो या PDF चुन सकते हैं। आप इसे छोड़ भी सकते हैं।",
  choose: "फ़ाइल चुनें", file: "इस डेमो में फ़ाइल आपके फ़ोन में ही रहती है, भेजी नहीं जाती। कृपया असली प्रमाणपत्र न चुनें।", tooBig: "5 MB से छोटी फ़ोटो या PDF चुनें।",
  send: "भेजें", sending: "भेज रहे हैं…",
  said: { answered: "निजी जवाब दिया", given: "जानकारी दी", certificate: "प्रमाणपत्र चुना", skipped: "छोड़ दिया", weightOk: "45 किलो या ज़्यादा", weightLow: "45 किलो से कम", never: "नहीं" },
  low: "आपका हीमोग्लोबिन 12.5 g/dL से कम है, जबकि ब्लड सेंटर को आम तौर पर इतना चाहिए होता है। निकलने से पहले सेंटर को फ़ोन करें। वे फिर से जाँचकर तय करेंगे।",
  end: {
    no: "कोई बात नहीं। बताने के लिए धन्यवाद। इस ज़रूरत के लिए हम दोबारा नहीं पूछेंगे।",
    group: "धन्यवाद। हमने आपका ब्लड ग्रुप ठीक कर दिया है। इस मरीज़ को दूसरा ग्रुप चाहिए, इसलिए इस बार आपकी ज़रूरत नहीं है।",
    weight: "मदद की पेशकश के लिए धन्यवाद। रक्तदान के लिए कम से कम 45 किलो वज़न चाहिए, इसलिए अभी हम आपसे नहीं पूछेंगे।",
    private: "सच बताने के लिए धन्यवाद। कृपया इस ज़रूरत के लिए न आएँ। आप रक्तदान कर सकते हैं या नहीं, यह ब्लड सेंटर या डॉक्टर आपको निजी तौर पर बता सकते हैं। हमने आपको संदेश भेजना रोक दिया है।",
    resting: (date) => `धन्यवाद! अभी आपके शरीर को आराम चाहिए। आप ${date} से फिर रक्तदान कर सकते हैं। उससे पहले हम आपसे नहीं पूछेंगे।`,
    late: "धन्यवाद! काफ़ी लोग हाँ कह चुके हैं, या यह ज़रूरत अब नहीं रही। इस बार आपकी ज़रूरत नहीं है।",
    yes: (place, by) => `धन्यवाद! कृपया ${by} तक ${place} के ब्लड सेंटर पहुँचें। पहले खाना खाएँ, पानी पिएँ और फ़ोटो वाला पहचान पत्र लाएँ। सेंटर आपकी सेहत जाँचकर तय करेगा कि आप रक्तदान कर सकते हैं या नहीं। खून के लिए कभी पैसे न लें, न दें।`,
    donated: "रक्तदान के लिए धन्यवाद! अब आराम करें। आराम का समय पूरा होने तक हम आपसे नहीं पूछेंगे।",
    other: "धन्यवाद। यह ज़रूरत अब पूरी हो चुकी है।",
  },
  see: "मेरा धन्यवाद प्रमाणपत्र देखें",
  more: "रास्ता, रास्ते में हूँ, या नहीं आ सकता", back: "सभी रक्तदाताओं पर वापस (डेमो)",
  error: () => "कुछ गड़बड़ हुई। अपना जवाब और इंटरनेट जाँचें, फिर कोशिश करें।", today: "आज", tomorrow: "कल",
};
export const CHAT: Record<Lang, typeof en> = { en, hi };

/** What the donor answered, in words. */
export const answer = (t: typeof en, step: string, said: string) => ({
  start: said === "yes" ? t.yes : t.no,
  group: said === "unsure" ? t.unsure : plain(said),
  weight: said === "ok" ? t.said.weightOk : t.said.weightLow,
  recent: said === "no" ? t.said.never : /^\d{4}-/.test(said) ? day(said, t.locale) : said,
  illness: t.said.answered,
  levels: said === "given" ? t.said.given : t.said.skipped,
  certificate: said === "given" ? t.said.certificate : t.said.skipped,
} as Record<string, string>)[step];
