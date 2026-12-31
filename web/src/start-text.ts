import type { InboxMessage } from "./api";

const en = {
  // The top of every page
  sampleData: "Sample data",
  signOut: "Sign out",
  viewAs: "View the demo as",
  tabs: { ask: "Family", hospital: "Hospital", donors: "Donors" },
  loading: "Loading…",
  notOpened: "We could not open this",
  toStart: "Go to the start",
  // The first page
  title: "Find a blood donor",
  network: "Blood donor network",
  how: "How it works",
  faq: "FAQs",
  pause: "Pause animation",
  play: "Play animation",
  walkthrough: [
    "Choose a blood group, the number of units, a hospital and when the blood is needed. In the demo, try B− and two units at City Hospital.",
    "Switch to Hospital to check the details against the request. The search starts only after confirmation.",
    "Open Donors to answer a sample message. If too few people say yes, the search expands to the next group farther away."
  ],
  questions: [
    ["Can I use this for a real request?", "This is a demonstration with fictional hospitals and donors. For a real request, contact your hospital or blood centre."],
    ["Who receives a request?", "After the hospital confirms, Rakt Radar asks a few nearby donors at a time. It stops asking once enough donors agree."],
    ["Do I need an account?", "No. In the public demo you can switch between the family, hospital and donors on one device."]
  ],
  nearby: "nearby.",
  process: ["A family requests blood", "The hospital confirms", "Nearby donors respond"],
  lead: "Once a hospital confirms a request, Rakt Radar reaches out to nearby donors in small groups until enough say yes.",
  ready: "Getting ready…",
  tryDemo: "Try the demo",
  goOn: "Continue my last demo",
  invented: "No sign-up. Fictional people and hospitals. No real messages.",
  // The steps
  youPlay: "You play all three people",
  order: "Follow the steps in order. Switch person at any time with the buttons at the top.",
  steps: { ask: "Ask for blood", hospital: "Confirm the request is real", donors: "Answer as the donors" },
  done: " (done)",
  see: (status: string, accepted: number, target: number) => `request: ${status}, ${accepted} of ${target} said yes`,
  seeBefore: "See the",
  moreToTry: "More to try",
  join: "Become a donor",
  joinMore: "Join, pause or delete yourself",
  bridge: "Blood Bridge",
  bridgeMore: "Donors take turns for a regular patient",
  results: "Results",
  resultsMore: "See what happened in this demo",
  // The list of donors
  toAnswer: (n: number) => `${n} ${n === 1 ? "donor" : "donors"} to answer`,
  noneWaiting: "No messages waiting",
  simulated: "These are simulated WhatsApp messages. Open one and answer as that donor.",
  notYet: "Donors get a message only after the hospital confirms a request.",
  seeSteps: "See the steps",
  settled: "Already settled",
  away: (km: number) => `about ${km} km away`,
  state: {
    open: "Waiting for an answer", yes: "Said yes", no: "Said no", resting: "Resting", late: "Not needed now",
  } as Record<InboxMessage["state"], string>,
};

// The hospital, Blood Bridge and results pages are in English, so their links say so.
const hi: typeof en = {
  sampleData: "नमूना जानकारी",
  signOut: "साइन आउट",
  viewAs: "डेमो किसकी तरफ़ से देखें",
  tabs: { ask: "परिवार", hospital: "अस्पताल", donors: "रक्तदाता" },
  loading: "खुल रहा है…",
  notOpened: "यह पेज नहीं खुल सका",
  toStart: "पहले पेज पर जाएँ",
  title: "पास का रक्तदाता",
  network: "रक्तदाता नेटवर्क",
  how: "यह कैसे काम करता है",
  faq: "सवाल और जवाब",
  pause: "ऐनिमेशन रोकें",
  play: "ऐनिमेशन चलाएँ",
  walkthrough: [
    "रक्त समूह, यूनिट, अस्पताल और समय चुनें। डेमो में सिटी अस्पताल के लिए B− की दो यूनिट चुनकर देखें।",
    "अस्पताल की भूमिका में अनुरोध की जानकारी जाँचें। पुष्टि होने पर ही खोज शुरू होती है।",
    "रक्तदाता की भूमिका में नमूना संदेश का जवाब दें। ज़रूरत पूरी न होने पर थोड़ा और दूर के लोगों से पूछा जाता है।"
  ],
  questions: [
    ["क्या यहाँ असली अनुरोध भेज सकते हैं?", "यह केवल डेमो है। अस्पताल और रक्तदाता काल्पनिक हैं। असली ज़रूरत के लिए अपने अस्पताल या रक्त केंद्र से संपर्क करें।"],
    ["अनुरोध किसे मिलता है?", "अस्पताल की पुष्टि के बाद एक बार में पास के कुछ ही रक्तदाताओं से पूछा जाता है। काफ़ी लोगों की हाँ मिलते ही खोज रुक जाती है।"],
    ["क्या खाता बनाना ज़रूरी है?", "नहीं। डेमो में एक ही डिवाइस पर परिवार, अस्पताल और रक्तदाता की भूमिका बदल सकते हैं।"]
  ],
  nearby: "ढूँढें",
  process: ["परिवार रक्त माँगता है", "अस्पताल पुष्टि करता है", "पास के रक्तदाता जवाब देते हैं"],
  lead: "अस्पताल ज़रूरत की पुष्टि करता है। हम एक बार में कुछ ही सही रक्तदाताओं से पूछते हैं, और काफ़ी लोगों के हाँ कहते ही रुक जाते हैं।",
  ready: "तैयार हो रहा है…",
  tryDemo: "डेमो देखें",
  goOn: "पिछला डेमो जारी रखें",
  invented: "साइन अप की ज़रूरत नहीं। यहाँ हर व्यक्ति और अस्पताल काल्पनिक है, और किसी को कोई संदेश नहीं भेजा जाता।",
  youPlay: "तीनों लोगों की भूमिका आप निभाएँगे",
  order: "कदम एक-एक करके पूरे करें। ऊपर के बटन से कभी भी भूमिका बदल सकते हैं।",
  steps: { ask: "खून के लिए अनुरोध करें", hospital: "पुष्टि करें कि अनुरोध असली है (पेज English में है)", donors: "रक्तदाता बनकर जवाब दें" },
  done: " (पूरा हुआ)",
  see: (status, accepted, target) => `अनुरोध देखें: ${status}, ${target} में से ${accepted} ने हाँ कहा`,
  seeBefore: "",
  moreToTry: "और भी देखें",
  join: "रक्तदाता बनें",
  joinMore: "जुड़ें, रोकें या अपनी जानकारी हटाएँ",
  bridge: "Blood Bridge",
  bridgeMore: "नियमित मरीज़ के लिए रक्तदाता बारी-बारी से रक्तदान करते हैं (पेज English में है)",
  results: "नतीजे",
  resultsMore: "देखें कि इस डेमो में क्या हुआ (पेज English में है)",
  toAnswer: (n) => `${n} ${n === 1 ? "रक्तदाता का" : "रक्तदाताओं के"} जवाब बाकी ${n === 1 ? "है" : "हैं"}`,
  noneWaiting: "कोई संदेश बाकी नहीं है",
  simulated: "ये WhatsApp संदेश सिर्फ़ डेमो के लिए हैं। कोई एक खोलें और उस रक्तदाता की तरफ़ से जवाब दें।",
  notYet: "अस्पताल की पुष्टि के बाद ही रक्तदाताओं को संदेश मिलता है।",
  seeSteps: "कदम देखें",
  settled: "जिनका जवाब हो चुका है",
  away: (km) => `करीब ${km} किमी दूर`,
  state: {
    open: "जवाब बाकी है", yes: "हाँ कहा", no: "मना किया", resting: "आराम का समय है", late: "अब ज़रूरत नहीं है",
  },
};

export const START = { en, hi };
