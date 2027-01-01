// The donor questions inside a Telegram chat. n8n passes on each tap or typed message, and sends back what we return.
// Every message has English first, then Hindi.
import { GROUPS } from "./domain.mjs";
import { UserError, chatKey } from "./service.mjs";

const SHORT = { start: "s", group: "g", recent: "r", illness: "i", levels: "l", certificate: "c", way: "o", leave: "w" }; // the last two come after a yes
const STEP = Object.fromEntries(Object.entries(SHORT).map(([step, letter]) => [letter, step]));
const KEEP_SECONDS = 24 * 3600;

/** What a button sends back. Telegram allows 64 characters. */
export const tap = (step, value, code) => `${SHORT[step]}:${value}:${code}`;

const plain = (group) => group.replace("-", "−");
const dateIn = (locale, date) => new Intl.DateTimeFormat(locale, { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" }).format(new Date(date));
const timeIn = (locale, date) => new Intl.DateTimeFormat(locale, { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(new Date(date));
const both = (en, hi) => `${en}\n\n${hi}`;

const QUESTION = {
  start: (c) => both(`Hello ${c.name}. ${plain(c.group)} blood is needed about ${c.km} km from you, at ${c.hospital.name}. Can you help?`,
    `आपसे करीब ${c.km} किमी दूर ${plain(c.group)} खून चाहिए। क्या आप मदद कर सकते हैं?`),
  group: () => both("Thank you! What is your blood group?", "धन्यवाद! आपका ब्लड ग्रुप क्या है?"),
  weight: () => both("How much do you weigh, in kg? Type a number, for example 62.", "आपका वज़न कितने किलो है? नंबर लिखें, जैसे 62।"),
  recent: (c) => both(`Have you given blood in the last ${c.restDays} days? If yes, type the date, for example 25-11-2026.`,
    `क्या आपने पिछले ${c.restDays} दिनों में रक्तदान किया है? अगर हाँ, तो तारीख लिखें, जैसे 25-11-2026।`),
  illness: () => both("Do you have any illness of the blood, or one that can spread through blood? Please do not name it. Rakt Radar does not save this answer.",
    "क्या आपको खून की कोई बीमारी है, या ऐसी बीमारी जो खून से फैल सकती है? बीमारी का नाम न लिखें। Rakt Radar यह जवाब सेव नहीं करता।"),
  levels: () => both("Your place is saved. If you know them from a recent report, type your haemoglobin, platelets and WBC with spaces between, for example: 13.2 250000 7000. Only haemoglobin is fine too. You can skip this.",
    "आपकी जगह पक्की हो गई है। अगर हाल की रिपोर्ट से पता हो, तो हीमोग्लोबिन, प्लेटलेट्स और WBC बीच में खाली जगह देकर लिखें, जैसे: 13.2 250000 7000। सिर्फ़ हीमोग्लोबिन भी लिख सकते हैं। आप इसे छोड़ भी सकते हैं।"),
  certificate: () => both("Do you have a certificate from an earlier blood donation? You can show it at the hospital. Please do not send it here.",
    "क्या आपके पास पहले के रक्तदान का प्रमाणपत्र है? इसे अस्पताल में दिखा सकते हैं। यहाँ न भेजें।"),
};

const BUTTONS = {
  start: () => [["Willing / हाँ", "yes"], ["Not this time / इस बार नहीं", "no"]],
  group: () => [...GROUPS.map((g) => [plain(g), g]), ["Not sure / पक्का नहीं पता", "unsure"]],
  weight: () => [],
  recent: (c) => [[`No, not in ${c.restDays} days / नहीं`, "no"]],
  illness: () => [["No / नहीं", "no"], ["Yes / हाँ", "yes"], ["I will tell the centre / सेंटर को बताएँगे", "centre"]],
  levels: () => [["Skip / छोड़ें", "skip"]],
  certificate: () => [["Yes, I have one / हाँ, है", "yes"], ["Skip / छोड़ें", "skip"]],
};

function ending(c) {
  if (c.state === "yes") {
    const by = c.giveBy ? [dateIn("en-IN", c.giveBy), dateIn("hi-IN", c.giveBy)] : [timeIn("en-IN", c.neededBy), timeIn("hi-IN", c.neededBy)];
    const low = c.haemoglobin !== null && c.haemoglobin < 12.5;
    return both(
      `Thank you! Please go to the blood centre at ${c.hospital.name} by ${by[0]}. Eat first, drink water and bring a photo ID. The centre checks your health and decides if you can donate. Never accept or pay money for blood.${low ? "\n\nYour haemoglobin is below 12.5, which blood centres usually need. Please call the centre before you travel." : ""}`,
      `धन्यवाद! कृपया ${by[1]} तक ${c.hospital.name} के ब्लड सेंटर पहुँचें। पहले खाना खाएँ, पानी पिएँ और फ़ोटो वाला पहचान पत्र लाएँ। सेंटर आपकी सेहत जाँचकर तय करेगा। खून के लिए कभी पैसे न लें, न दें।${low ? "\n\nआपका हीमोग्लोबिन 12.5 से कम है, जबकि ब्लड सेंटर को आम तौर पर इतना चाहिए होता है। निकलने से पहले सेंटर को फ़ोन करें।" : ""}`);
  }
  if (c.state === "resting" && c.restUntil) {
    return both(`Thank you! Your body needs rest first. You can give blood again from ${dateIn("en-IN", c.restUntil)}.`,
      `धन्यवाद! अभी आपके शरीर को आराम चाहिए। आप ${dateIn("hi-IN", c.restUntil)} से फिर रक्तदान कर सकते हैं।`);
  }
  if (c.end === "private") {
    return both("Thank you for being honest. Please do not come for this request. A blood centre or doctor can tell you privately if you can donate. We have paused messages to you.",
      "सच बताने के लिए धन्यवाद। कृपया इस ज़रूरत के लिए न आएँ। ब्लड सेंटर या डॉक्टर आपको निजी तौर पर बता सकते हैं। हमने आपको संदेश भेजना रोक दिया है।");
  }
  if (c.state === "no" && c.end === "group") {
    return both("Thank you. We have corrected your blood group. This patient needs a different group, so you are not needed this time.",
      "धन्यवाद। हमने आपका ब्लड ग्रुप ठीक कर दिया है। इस मरीज़ को दूसरा ग्रुप चाहिए, इसलिए इस बार आपकी ज़रूरत नहीं है।");
  }
  if (c.state === "no" && c.end === "weight") {
    return both("Thank you for offering. Donors must weigh at least 45 kg, so we will not ask you for now.",
      "मदद की पेशकश के लिए धन्यवाद। रक्तदान के लिए कम से कम 45 किलो वज़न चाहिए, इसलिए अभी हम आपसे नहीं पूछेंगे।");
  }
  if (c.state === "no") return both("No problem. Thank you for telling us.", "कोई बात नहीं। बताने के लिए धन्यवाद।");
  if (c.state === "late") return both("Thank you! Enough donors have already said yes, or the request has ended. You are not needed this time.", "धन्यवाद! काफ़ी लोग हाँ कह चुके हैं, या यह ज़रूरत अब नहीं रही।");
  if (c.state === "withdrew") {
    return both("Thank you for telling us. The hospital knows you cannot come, and more donors will be asked if needed. We may ask you another time.",
      "बताने के लिए धन्यवाद। अस्पताल को पता चल गया है कि आपका आना नहीं हो पाएगा। ज़रूरत हुई तो और रक्तदाताओं से पूछा जाएगा। हम आपसे फिर कभी पूछ सकते हैं।");
  }
  if (c.state === "donated") return both("Thank you for giving blood! Please rest now.", "रक्तदान के लिए धन्यवाद! अब आराम करें।");
  return both("Thank you. This request is settled.", "धन्यवाद। यह ज़रूरत अब पूरी हो चुकी है।");
}

/** Sent when a request ends or has enough donors, so nobody travels or answers for nothing. */
const longDate = (date, locale) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(date));

/** A message that needs no answer: "not needed", or "you can give again" when `again` is a date. */
export const notice = ({ saidYes, group, hospital, again }) => again
  ? both(`Thank you again for giving blood. You can give blood again from ${longDate(again, "en-IN")}. We will only ask you when someone nearby needs your group. In the demo this arrives 2 minutes after the donation.`,
    `रक्तदान के लिए फिर से धन्यवाद। आप ${longDate(again, "hi-IN")} से फिर रक्तदान कर सकते हैं। हम आपसे तभी पूछेंगे जब पास में किसी को आपके ग्रुप की ज़रूरत हो। डेमो में यह संदेश रक्तदान के 2 मिनट बाद आता है।`)
  : (saidYes
  ? both(`Please do not come. The request for ${plain(group)} blood at ${hospital} has ended. If you are already there, please tell the staff. Thank you for being ready to help.`,
    `कृपया अब न आएँ। ${hospital} में ${plain(group)} खून की ज़रूरत अब नहीं रही। अगर आप वहाँ पहुँच चुके हैं, तो कर्मचारियों को बताएँ। मदद के लिए तैयार रहने का धन्यवाद।`)
  : both(`You are not needed for the ${plain(group)} request at ${hospital} any more, so you do not need to answer. Thank you.`,
    `${hospital} में ${plain(group)} खून के लिए अब आपकी ज़रूरत नहीं है, इसलिए जवाब देने की ज़रूरत नहीं। धन्यवाद।`));

export const ON_WAY = both("The hospital knows you are on the way. Travel safely.", "अस्पताल को पता है कि आप रास्ते में हैं। संभलकर आइए।");
const LEAVE_SURE = both("Tell the hospital you can no longer come? You cannot undo this.", "अस्पताल को बता दें कि अब आपका आना नहीं हो पाएगा? इसे बदला नहीं जा सकेगा।");

const digits = (text) => text.replace(/[०-९]/g, (d) => "०१२३४५६७८९".indexOf(d));
const number = (text) => (/^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN);

/** Turns typed words into an answer. The service refuses anything that makes no sense. */
export function typed(step, raw) {
  const text = digits(raw).trim();
  if (step === "weight") return number(text.replace(/\s*(kgs?|kilos?|किलो)\.?$/i, ""));
  if (step === "recent") {
    if (/^(no|नहीं)$/i.test(text)) return "no";
    const [, d, m, y] = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/.exec(text) ?? [];
    return y ? `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : text;
  }
  if (step === "levels") {
    // Spaces separate the numbers, so an Indian 2,50,000 still works.
    const [haemoglobin, platelets = null, wbc = null, ...more] = text.split(/\s+/).map((n) => number(n.replaceAll(",", "")));
    return more.length ? { haemoglobin: NaN } : { haemoglobin, platelets, wbc };
  }
  return undefined; // the other questions have buttons
}

/** `live`: optional, so a real donor account can link its chat with the same bot. */
export function createTelegram({ service, store, webUrl = "", now = Date.now, live }) {
  // Typed words carry no code, so remember which request this chat is answering.
  const place = (chat) => ({ pk: chatKey(chat), sk: "CHAT" });

  const show = (c, code, before = "") => {
    const url = `${webUrl}/#/a/${code}`;
    if (c.step === "end" && c.state === "yes") {
      // Telegram makes the address in the text a link, so the buttons can stay inside the chat.
      const buttons = [...(c.onWay ? [] : [["I am on the way / मैं रास्ते में हूँ", "way", "go"]]), ["I can no longer come / अब मेरा आना नहीं हो पाएगा", "leave", "ask"]];
      return {
        text: `${before}${ending(c)}\n\nDirections and the hospital's phone / रास्ता और अस्पताल का फ़ोन: ${url}`,
        buttons: buttons.map(([text, step, value]) => ({ text, data: tap(step, value, code) })),
      };
    }
    if (c.step === "end") return { text: before + ending(c), buttons: [] };
    return { text: before + QUESTION[c.step](c), buttons: BUTTONS[c.step](c).map(([text, value]) => ({ text, data: tap(c.step, value, code) })) };
  };

  /** "I am on the way" and "I can no longer come", with a check before the second. */
  async function after(c, code, step, value) {
    if (c.state !== "yes" || c.step !== "end") return show(c, code); // an old button
    if (step === "leave" && value === "ask") {
      return { text: LEAVE_SURE, buttons: [["Yes, tell the hospital / हाँ, अस्पताल को बताएँ", "sure"], ["No, I will come / नहीं, मैं आऊँगा/आऊँगी", "keep"]]
        .map(([text, v]) => ({ text, data: tap("leave", v, code) })) };
    }
    if (step === "leave" && value === "keep") return show(c, code);
    try {
      if (step === "way") await service.onWay(code);
      else if (value === "sure") await service.withdraw(code);
      else return show(c, code);
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      return show(await service.getChat(code), code, `${error.message}\n\n`);
    }
    return show(await service.getChat(code), code, step === "way" ? `${ON_WAY}\n\n` : "");
  }

  async function answer({ chat, text, data }) {
    const quiet = { text: both("There is no request for you now. We will write if someone needs you.", "अभी आपके लिए कोई ज़रूरत नहीं है। ज़रूरत होने पर हम लिखेंगे।"), buttons: [] };
    const start = /^\/start(?:@\w+)?\s+([\w-]{10,64})$/.exec(text ?? "");
    if (start) {
      // Only a private chat: in a group, everyone would see that person's questions.
      const name = String(chat).startsWith("-") ? null
        : (await service.linkChat(start[1], chat)) ?? (live ? await live.linkChat(start[1], chat) : null);
      return { buttons: [], text: name
        ? both(`You are connected, ${name}. If you are chosen for a request, we will ask you here. To stop, send /stop.`,
          `${name}, आप जुड़ गए हैं। किसी ज़रूरत के लिए आपको चुना गया, तो हम यहीं पूछेंगे। बंद करने के लिए /stop भेजें।`)
        : both("This link is old or already used. Open your donor page and press Connect Telegram again.",
          "यह लिंक पुराना है या इस्तेमाल हो चुका है। अपना रक्तदाता पेज खोलकर फिर से Telegram जोड़ें दबाएँ।") };
    }
    if (/^\/stop(@\w+)?$/i.test(String(text ?? "").trim())) {
      const sample = await service.unlinkChat(chat);
      const real = live ? await live.unlinkChat(chat) : false;
      return { buttons: [], text: sample || real
        ? both("You are disconnected. We will not write to you here again.", "Telegram हटा दिया गया है। अब हम आपको यहाँ नहीं लिखेंगे।")
        : both("This chat is not connected.", "यह चैट जुड़ी हुई नहीं है।") };
    }
    const [, letter, value, tapped] = /^([a-z]):([^:]+):(.+)$/.exec(data ?? "") ?? [];
    if (data && !STEP[letter]) return quiet;
    const key = place(chat);
    const code = tapped ?? (await store.get(key.pk, key.sk))?.code;
    if (!code) return quiet;
    let c;
    try {
      if (!await service.mayAnswer(code, chat)) return quiet;
      c = await service.getChat(code);
    } catch (error) {
      if (error instanceof UserError) return quiet;
      throw error;
    }
    if (tapped && ["way", "leave"].includes(STEP[letter])) return after(c, code, STEP[letter], value);
    if (tapped) await store.putMany([{ ...key, code, expires: Math.floor(now() / 1000) + KEEP_SECONDS }]);

    const step = tapped ? STEP[letter] : c.step;
    const said = !tapped ? typed(step, String(text ?? "").slice(0, 100))
      : step === "levels" ? null : step === "certificate" ? value === "yes" : value;
    if (said === undefined) return show(c, code);
    try {
      return show(await service.chat(code, { step, value: said }), code);
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      return show(await service.getChat(code), code, error.status === 400
        ? both("Sorry, I could not use that answer. Please try again.", "माफ़ करें, यह जवाब समझ नहीं आया। फिर कोशिश करें।") + "\n\n"
        : `${error.message}\n\n`);
    }
  }

  // Tells n8n which message to send: no buttons, 1, 2, 3 or 9 buttons, or a link.
  const LAYOUTS = [0, 1, 2, 3, 9];
  return async (body) => {
    if (!/^-?\d{1,20}$/.test(String(body?.chat ?? ""))) throw new UserError(400, "The chat is missing.");
    const out = await answer(body);
    return { chat: String(body.chat), ...out, layout: out.buttons[0]?.url ? LAYOUTS.length : LAYOUTS.indexOf(out.buttons.length) };
  };
}
