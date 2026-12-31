// Makes the three review sheets as PDFs. The Hindi sheet and the numbers come from the real code.
// Run from the main folder after "npm --prefix web install":  node docs/review/make.mjs
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as rules from "../../backend/src/domain.mjs";
import { ON_WAY, createTelegram, notice } from "../../backend/src/telegram.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const web = fileURLToPath(new URL("../../web/", import.meta.url));
const site = "https://main.d2hrnj0vplm7sv.amplifyapp.com";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>");

// ---- The words, in both languages ----
const { createServer } = await import(pathToFileURL(join(web, "node_modules/vite/dist/node/index.js")).href);
const vite = await createServer({ root: web, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const load = (file) => vite.ssrLoadModule(`/src/${file}`);
const [{ CHAT }, { TEXT }, { JOIN }, { FAMILY, eventInHindi }, { START }, { PROOF_TEXT }] = await Promise.all([load("chat-text.ts"), load("donor-text.ts"), load("join-text.ts"), load("family-text.ts"), load("start-text.ts"), load("proof-text.ts")]);
await vite.close();

const DATE = { en: "4 January 2027", hi: "4 जनवरी 2027" }, BY = { en: "8:00 am tomorrow", hi: "कल 8:00 am" };
const H = "City Hospital";
const chat = { name: "Asha", group: "B-", km: 2, units: 2, hospital: { name: H } };
const samples = {
  hello: (l, where) => (where === "chat" ? [chat, BY[l]] : ["Asha"]),
  recent: () => [120], recentNo: () => [120], yes: (l) => [H, BY[l]], resting: (l) => [DATE[l]],
  messageFor: () => ["Asha", "B−"], need: () => ["B−", 2], details: (l) => [2, H, BY[l]], from: (l) => [DATE[l]],
  body: (l) => [H, DATE[l]], upTo: () => [5], within: () => [25], asks: () => ["B−", H], turn: (l) => [DATE[l], H],
  unclear: () => ["City Hospital"], youSaid: () => ["City Hospital"], stillToChoose: (l) => [FAMILY[l].words.date], notHeard: (l) => [FAMILY[l].words.units],
  confirmedBy: () => [H], "family.need": (l) => [2, BY[l]], needPlanned: (l) => [2, DATE[l], l === "en" ? "2 January 2027" : "2 जनवरी 2027"],
  rings: () => [2, 3, 10], waitingFor: () => [3], askMore: () => [15], demoWait: () => [20], stopped: () => [2], noneLeftMore: () => [H, "98765 00000"],
  far: () => ["Sir Ganga Ram Hospital"], example: () => ["Sir Ganga Ram Hospital"], setIn: (l) => [l === "en" ? "Delhi" : "दिल्ली"], cityCount: () => [401, 34],
  stockWait: () => [H], fromStock: () => ["Civic Blood Centre", "555 0170"], reminder: (l) => [DATE[l], false, true], offline: () => ["7:15 pm"],
  "proof.lead": () => [300, 1500], "proof.percent": () => [30], "proof.summary": () => [93, 19.9, 292.7], "proof.faster": () => [15.1, 2.2],
  "proof.none": () => [3], "proof.rules": () => [5, 8, 2],
  gave: () => [2], away: () => [3], counts: () => [6, 1], toCancel: () => [H, "98765 00000"], cancelSure: () => ["B−"], toAnswer: () => [3], see: (l) => [FAMILY[l].status.asking.toLowerCase(), 1, 3],
};
const STATES = ["yes", "no", "resting", "late", "ended", "donated", "withdrew", "no-show"];
function pairs(en, hi, where, key = "") {
  if (key === "locale" || key === "seeBefore") return [];
  if (key === "error") return [["(shown when something goes wrong)", hi("")]];
  if (key === "settled" && typeof en === "function") {
    return STATES.flatMap((s) => {
      const [a, b] = [["en", en], ["hi", hi]].map(([l, f]) => f(s, "Asha", H, BY[l], DATE[l]));
      return a.map((x, i) => [x, b[i]]);
    });
  }
  if (where === "family" && key === "title") {
    return ["waiting", "stock", "from_stock", "asking", "enough", "none_left", "closed", "cancelled"].map((s) => [en, hi].map((f) => f(s, { hospital: H, accepted: s === "asking" ? 1 : 0, target: 3 })));
  }
  if (typeof en === "function") {
    const sample = samples[`${where}.${key}`] ?? samples[key];
    if (!sample) throw new Error(`Add a sample for "${key}"`);
    const [a, b] = [en(...sample("en", where)), hi(...sample("hi", where))];
    return Array.isArray(a) ? a.map((x, i) => [x, b[i]]) : [[a, b]];
  }
  if (typeof en === "string") return [[en, hi]];
  return Object.keys(en).flatMap((k) => pairs(en[k], hi[k], where, Array.isArray(en) ? key : k));
}

const history = [
  `Request sent to ${H} to check`, `${H} confirmed this request`, "Asked 4 donors within 10 km. 1 number did not work", "Asked 2 O− donors within 25 km, kept until last because O− is scarce",
  "Asha said yes (1 of 3)", "Enough donors. Asking has stopped", "Not enough donors now. Asking again", "Asha is on the way", "Asha donated and is now resting", "Asha did not come",
  "Civic Blood Centre reports enough stock, about 3.1 km away. No donor asked yet", "No blood centre within 25 km reports enough stock. Asking donors",
  `${H} chose to ask donors`, "Blood reserved from Civic Blood Centre. Request closed", "Lab confirmed the Bombay (Oh) group. Only Bombay donors will be asked",
  "Asha can no longer come", "Asha could not be told by Telegram that this has ended", "All donations recorded. Request closed", "No more suitable donors to ask. Call the blood centre", "Request cancelled. No more donors will be asked",
].map((line) => [line, eventInHindi(line)]);

async function telegramPairs() {
  const base = {
    ...chat, neededBy: "2027-01-05T02:30:00.000Z", giveBy: null, restDays: 120, haemoglobin: null, restUntil: "2027-01-04", end: null, state: "open",
  };
  const cases = [
    ...["start", "group", "weight", "recent", "illness", "levels", "certificate"].map((step) => ({ step })),
    { state: "yes", haemoglobin: 11.9 }, { state: "resting" }, { state: "no", end: "private" }, { state: "no", end: "group" },
    { state: "no", end: "weight" }, { state: "no" }, { state: "late" }, { state: "donated" }, { state: "ended" }, { state: "withdrew" },
  ];
  const out = [];
  const split = (text) => {
    const parts = text.split("\n\n"), first = parts.findIndex((p) => /[\u0900-\u097F]/.test(p));
    out.push([parts.slice(0, first).join("\n\n"), parts.slice(first).join("\n\n")]);
  };
  // Connecting and stopping, when it works and when it does not.
  for (const works of [true, false]) {
    const say = createTelegram({ service: { linkChat: async () => works && "Tara", unlinkChat: async () => works }, store: {} });
    for (const text of ["/start sample-link", "/stop"]) split((await say({ chat: 1, text })).text);
  }
  split(ON_WAY);
  const sure = await createTelegram({ service: { getChat: async () => ({ ...base, step: "end", state: "yes" }), mayAnswer: async () => true }, store: {} })({ chat: 1, data: "w:ask:x" });
  split(sure.text);
  for (const b of sure.buttons) out.push(b.text.split(" / "));
  for (const saidYes of [true, false]) split(notice({ saidYes, group: "B-", hospital: H }));
  split(notice({ again: "2027-03-31" }));
  for (const c of cases) {
    const view = async () => ({ ...base, step: "end", ...c });
    const service = { getChat: view, chat: view, mayAnswer: async () => true };
    const say = createTelegram({ service, store: { get: async () => ({ code: "x" }), putMany: async () => {} } });
    const { text, buttons } = await say({ chat: 1, data: "", text: "" });
    split(text);
    for (const b of buttons) if (b.text.includes(" / ")) out.push(b.text.split(" / "));
  }
  return out;
}

// ---- The pages ----
const font = (name, file) => `@font-face{font-family:"${name}";font-weight:100 800;src:url("${pathToFileURL(join(web, "node_modules/@fontsource-variable", file)).href}")}`;
const page = (lang, title, body) => `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>${title}</title><style>
${font("Latin", "anek-latin/files/anek-latin-latin-wght-normal.woff2")}${font("Deva", "anek-devanagari/files/anek-devanagari-devanagari-wght-normal.woff2")}
@page{size:A4;margin:14mm 14mm 16mm}*{box-sizing:border-box}body{margin:0;font:400 11pt/1.4 Latin,Deva,"Nirmala UI",sans-serif;color:#17181c}
h1{font-size:23pt;line-height:1.1;margin:0 0 3mm}h2{font-size:14.5pt;margin:7mm 0 2mm;break-after:avoid}p{margin:0 0 3mm}
.note{border:.5mm solid #17181c;border-radius:3mm;padding:3mm 4mm}table{width:100%;border-collapse:collapse}thead{display:table-header-group}
th,td{border:.25mm solid #9a9eab;padding:2mm 2.5mm;text-align:left;vertical-align:top}th{background:#eef0f5}tr{break-inside:avoid}
.line td{height:13mm}.tight td{height:11mm;padding:1.4mm 2.5mm}.tight+h2,h2:has(+.tight){margin-top:4mm}li{margin-bottom:1.5mm}.sign{margin-top:8mm;break-inside:avoid}</style><body>${body}`;
const table = (heads, widths, rows, cls = "") => `<table class="${cls}"><thead><tr>${heads.map((h, i) => `<th style="width:${widths[i]}%">${h}</th>`).join("")}</tr></thead>
${rows.map((r) => `<tr>${heads.map((_, i) => `<td>${esc(r[i] ?? "")}</td>`).join("")}</tr>`).join("")}</table>`;
const R = rules;
const groups = Object.entries(R.CAN_ASK).map(([p, d]) => [p.replace("-", "−"), d.map((g) => g.replace("-", "−")).join(", ")]);

const doctor = page("en", "For a blood bank doctor", `<h1>Rakt Radar: questions for a blood bank doctor</h1>
<p>Rakt Radar is a student demo website. It helps a hospital choose which nearby donors to ask. It uses invented people and has not been used with real patients. <b>The blood centre always tests the blood and decides who can donate.</b></p>
<p class="note"><b>Please tell us what is wrong or unsafe.</b> We are students, not doctors. This takes about 15 minutes. Demo: ${site}</p>
<h2>1. Who we ask or leave out</h2>${table(["Our rule now", "Correct?", "What should change"], [50, 13, 37], [
  [`Men rest ${R.restDays("M")} days after giving blood. Women and everyone else rest ${R.restDays("F")} days.`],
  ["Donors must be 18 or older. The upper limit is 60 for a first donation and 65 for others. We know only the birth year."],
  ["Donors must weigh at least 45 kg."],
  [`For a planned treatment, donors give at least ${R.LAB_DAYS} days before, to leave time for testing.`],
  ["We ask for one more donor than the units needed, as a spare."],
  ["For a regular patient, up to 10 donors take turns. A turn is planned every 15, 20 or 30 days."],
], "line")}
<h2>2. Health questions</h2>${table(["What happens now", "Correct?", "What should change"], [50, 13, 37], [
  ["We ask one general question about illness of the blood, or one that can spread through blood. If the donor says yes, we tell them not to come and pause messages."],
  ["If a donor reports haemoglobin below 12.5 g/dL, we still keep their place, but tell them to call the centre before they travel."],
  ["We accept optional haemoglobin, platelets and WBC numbers. Staff see them marked “not checked”. They do not change who is asked."],
  ["We do not ask about pregnancy, recent illness, medicines, surgery, tattoos or travel. Should we ask, or leave it to the centre?"],
], "line")}
<h2>3. Blood groups for red cells</h2><p>This only chooses who to ask. O− donors are asked last, unless the patient is O−.</p>
${table(["Patient", "Donors we may ask", "Correct?", "What should change"], [13, 40, 13, 34], groups)}
<h2>4. Blood centre stock, rare blood and reminders</h2>${table(["Our rule now", "Correct?", "What should change"], [50, 13, 37], [
  [`For an urgent request, we first look for blood centres within ${R.STOCK_KM} km that report enough red cells of a group the patient can receive (the table above). The hospital still calls to confirm, and can ask donors instead.`],
  [`A stock figure older than ${R.STOCK_OLD_HOURS} hours is shown as “old, call to check” and never counts as enough.`],
  ["Bombay (Oh) patients: only Bombay donors are asked, Oh− for Oh− patients. Only the hospital can mark a patient as Bombay, after its lab confirms it, because a routine test can show group O. Bombay donors are never asked for other patients."],
  [`For Bombay, we ask every Bombay donor up to ${R.RARE_RADII.at(-1)} km at once, and tell the hospital to call the regional blood centre and a rare donor registry. Is this the right advice?`],
  ["After a donation, the donor gets one message saying the date their rest ends. Is anything missing from that message, such as iron or food advice?"],
], "line")}
<h2>5. Anything unsafe or missing?</h2>${table(["Your notes"], [100], [[""], [""], [""]], "line")}
<p class="sign">Name and role: ______________________________ &nbsp; Date: ______________<br><br>May we say that you reviewed this version? &nbsp; Yes / No<br><br>These are comments on a student demo. They do not approve it for use with patients.</p>`);

const HEAD = ["#", "English meaning", "Hindi on the website", "Better Hindi, or ✓"], WIDE = [6, 32, 35, 27];
let count = 0;
const seen = new Set(); // the same words are checked once
const once = (rows) => rows.filter(([a, b]) => { const k = `${a}|${b}`; return !seen.has(k) && seen.add(k); });
const section = (title, rows) => `<h2>${title}</h2>${table(HEAD, WIDE, rows.map((r) => [++count, ...r]))}`;
const parts = [["Donor questions (WhatsApp preview)", pairs(CHAT.en, CHAT.hi, "chat")], ["Questions inside Telegram", await telegramPairs()],
  ["Donor message pages and certificate", pairs(TEXT.en, TEXT.hi, "donor")], ["Becoming a donor", pairs(JOIN.en, JOIN.hi, "join")],
  ["First page, menu and donor list", pairs(START.en, START.hi, "start")],
  ["Family pages", pairs(FAMILY.en, FAMILY.hi, "family")], ["Rakt Radar against calling everyone", pairs(PROOF_TEXT.en, PROOF_TEXT.hi, "proof")], ["What has happened (family page)", history]];
for (const [title, rows] of parts) for (const [a, b] of rows) if (!a || !b) throw new Error(`Missing text in ${title}: ${a} / ${b}`);
const hindi = page("en", "For a fluent Hindi speaker", `<h1>Rakt Radar: Hindi check</h1>
<p>Please check that the Hindi is <b>correct, polite and easy</b> for someone who does not read much. Put ✓ if a line is good, or write a better one. Names, dates and numbers are samples.</p>
<p class="note"><b>Please look hardest at the health questions.</b> They must not sound rude or frightening, and must not mean something different from the English.</p>
${parts.map(([t, r]) => section(t, once(r))).join("")}
<p class="sign">Name: ______________________________ &nbsp; Date: ______________</p>`);

const testers = page("en", "For people testing the website", `<h1>Rakt Radar: try it and tell us</h1>
<p class="note"><b>For the person running the test:</b> use one sheet for each person. Ask someone who has never seen the website, on their own phone. Read out one task at a time, then stay quiet. Do not help for the first minute. Write what they do, not what you expected. Do not write their full name, phone number or health details.</p>
<p>Tester number: ______ &nbsp; Phone type: ______________ &nbsp; Language used: ______________ &nbsp; Date: ______________</p>
<p>Say this first: “We are testing the website, not you. All the people in it are invented. The hospitals are real places, but nothing is sent to them. You can stop at any time.”</p>
<p>Open <b>${site}</b> and press <b>Try the demo</b>. Let the tester choose their own city.</p>
${table(["Task to read out", "Done alone?", "Time", "Where they stopped or looked confused"], [44, 12, 10, 34], [
  ["1. A patient needs 2 units of B negative blood. Ask for it."], ["2. You now work at the hospital. Confirm the request."],
  ["3. You are now Asha, a donor. Say you can help, and answer the questions. Use made-up answers."], ["4. Change the page to Hindi, then back to English."],
  ["5. You are still Asha. You cannot come any more. Tell the hospital."], ["6. Find out how many donors are coming."],
  ["7. Start a new request for O+ blood and confirm it as the hospital. Where can the blood come from?"],
], "tight")}
<h2>Questions to ask at the end</h2>${table(["Question", "Their words"], [44, 56], [
  ["What do you think this website does?"], ["Was any word or question hard to understand?"], ["Did any question feel too private?"],
  ["Who decides if a person can give blood?"], ["Would you answer a message like this? Why, or why not?"],
], "tight")}`);

// ---- Print with Edge or Chrome ----
const browser = process.env.BROWSER_PATH ?? ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find(existsSync);
if (!browser) throw new Error("Edge or Chrome was not found. Set BROWSER_PATH.");
const temp = mkdtempSync(join(tmpdir(), "rakt-review-"));
try {
  for (const [name, html] of [["for-a-doctor", doctor], ["for-a-hindi-speaker", hindi], ["for-testers", testers]]) {
    const file = join(temp, `${name}.html`), pdf = join(here, `${name}.pdf`);
    writeFileSync(file, html);
    if (process.env.REVIEW_HTML) writeFileSync(join(process.env.REVIEW_HTML, `${name}.html`), html); // to look at the pages
    spawnSync(browser, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--allow-file-access-from-files", `--user-data-dir=${join(temp, "browser")}`, `--print-to-pdf=${pdf}`, pathToFileURL(file).href], { stdio: "ignore", timeout: 40000 });
    console.log(name, (readFileSync(pdf, "latin1").match(/\/Type\s*\/Page\b/g) ?? []).length, "pages");
  }
} finally { rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
console.log(count, "Hindi lines");
