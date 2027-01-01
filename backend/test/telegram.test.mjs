// The questions inside Telegram, played through the n8n workflow file itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRouter } from "../src/http.mjs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { createTelegram, notice, tap, typed } from "../src/telegram.mjs";

const flow = JSON.parse(readFileSync(new URL("../../n8n/rakt-radar-questions.json", import.meta.url)));
const node = (name) => flow.nodes.find((n) => n.name === name);
/** Works out one n8n field, such as "={{ $json.text }}". */
const field = (value, $json) => {
  const code = typeof value === "string" && /^=\{\{([\s\S]*)\}\}$/.exec(value)?.[1];
  return code ? new Function("$json", `return (${code})`)($json) : value;
};

/** The trigger must not use its own chat filter: before version 1.4 that filter drops every button tap. */
function letsIn(update) {
  assert.deepEqual(node("Reply in Telegram").parameters.additionalFields, {});
  assert.deepEqual(flow.connections["Reply in Telegram"].main[0].map((c) => c.node), ["Private chats only"]);
  const [rule, ...more] = node("Private chats only").parameters.conditions.conditions;
  assert.deepEqual([more.length, rule.operator.operation, rule.rightValue], [0, "equals", "private"]);
  return field(rule.leftValue, update) === rule.rightValue;
}

async function start() {
  const store = memoryStore(), sent = [];
  const service = createService({ store, teamKey: "k", startWaves: async () => {}, notify: async (m) => { sent.push(m); } });
  const route = createRouter(service, { telegram: createTelegram({ service, store, webUrl: "https://web.test" }), key: "secret" });
  const { run } = await service.createDemo({ key: "k" });
  const { id } = await service.createRequest(run, { group: "B-", units: 2, hospitalId: "city", hours: 12 });
  await service.confirmRequest(run, id);
  await service.ask({ run, requestId: id, wave: 1, starts: 1 });
  const post = (body, key = "secret") => route({ method: "POST", path: "/telegram", body, headers: { "x-rakt-key": key } });

  /** Does what n8n does with one Telegram update, and returns the message it would send. */
  async function n8n(update) {
    assert.ok(letsIn(update), "taps and typed words both get in");
    const out = await post(field(node("Ask Rakt Radar").parameters.jsonBody, update));
    assert.equal(out.status, 200, JSON.stringify(out.body));
    const next = field(node("Which buttons").parameters.output, out.body);
    const send = node(flow.connections["Which buttons"].main[next][0].node).parameters;
    const buttons = (send.inlineKeyboard?.rows ?? []).flatMap((r) => r.row.buttons).map((b) => ({
      text: field(b.text, out.body), data: field(b.additionalFields.callback_data, out.body), url: field(b.additionalFields.url, out.body),
    }));
    assert.equal(buttons.length, out.body.buttons.length, "every button is shown");
    for (const b of buttons) assert.ok(b.text && (b.url || Buffer.byteLength(b.data) <= 64), JSON.stringify(b));
    return { chat: field(send.chatId, out.body), text: field(send.text, out.body), buttons };
  }
  const type = (text, chat = 77) => n8n({ message: { chat: { id: chat, type: "private" }, text } });
  const press = (data, chat = 77) => n8n({ callback_query: { id: "1", data, message: { chat: { id: chat, type: "private" } } } });
  const view = () => service.getRequest(run, id, { hospitals: ["city"] });
  return { store, service, run, post, type, press, view, code: sent[0].code, sent };
}
const pick = (m, words) => m.buttons.find((b) => b.text.startsWith(words)).data;

test("Telegram: a donor answers every question in the chat, and staff see the result", async () => {
  const { code, press, type, view } = await start();
  let m = await press(tap("start", "yes", code));
  assert.match(m.text, /blood group/);
  assert.equal(m.buttons.length, 9);
  m = await press(pick(m, "B−"));
  assert.match(m.text, /weigh/);
  m = await type("sixty");
  assert.match(m.text, /could not use[\s\S]*weigh/);
  m = await type("६२ किलो");
  m = await press(pick(m, "No"));
  assert.match(m.text, /illness/);
  assert.match((await type("something private")).text, /Please do not name it/);
  assert.equal((await view()).accepted, 0);
  m = await press(pick(m, "No"));
  assert.match(m.text, /place is saved/);
  m = await type("11.9 2,50,000 7000");
  m = await press(pick(m, "Yes"));
  assert.match(m.text, /below 12.5/);
  assert.ok(m.text.endsWith(`https://web.test/#/a/${code}`), "directions are a link in the text");
  assert.deepEqual(m.buttons.map((b) => b.text.split(" / ")[0]), ["I am on the way", "I can no longer come"]);
  assert.equal(m.chat, "77");
  const [c] = (await view()).coming;
  assert.deepEqual([c.levels, c.certificate], [{ haemoglobin: 11.9, platelets: 250000, wbc: 7000 }, true]);
});

test("Telegram: after a yes, the donor can say they are on the way, or cancel after a check", async () => {
  const { code, press, type, view } = await start();
  await press(tap("start", "yes", code));
  let m = await press(tap("group", "B-", code));
  m = await type("62");
  m = await press(pick(m, "No"));
  m = await press(pick(m, "No"));
  m = await press(pick(m, "Skip"));
  m = await press(pick(m, "Skip"));
  const way = pick(m, "I am on the way"), leave = pick(m, "I can no longer come");
  m = await press(way);
  assert.match(m.text, /^The hospital knows you are on the way/);
  assert.deepEqual(m.buttons.map((b) => b.text.split(" / ")[0]), ["I can no longer come"]);
  await press(way);
  assert.equal((await view()).events.filter((e) => e.text === "Asha is on the way").length, 1, "pressed twice counts once");
  assert.equal((await view()).coming[0].onWay, true);
  m = await press(leave);
  assert.match(m.text, /You cannot undo this/);
  m = await press(pick(m, "No, I will come"));
  assert.equal((await view()).accepted, 1, "nothing changed");
  m = await press(pick(await press(leave), "Yes, tell the hospital"));
  assert.match(m.text, /The hospital knows you cannot come/);
  assert.deepEqual(m.buttons, []);
  const v = await view();
  assert.equal(v.accepted, 0);
  assert.ok(v.events.some((e) => e.text === "Asha can no longer come"));
  assert.match((await press(way)).text, /cannot come/, "an old button changes nothing");
});

test("Telegram: an illness is never kept, and an old button changes nothing", async () => {
  const { code, press, type, store, run } = await start();
  const first = await press(tap("start", "yes", code));
  let m = await press(pick(first, "B−"));
  assert.match((await press(pick(first, "A+"))).text, /weigh/, "an old button shows the current question");
  m = await type("62 kg");
  m = await press(pick(m, "No"));
  assert.match((await press(pick(m, "Yes"))).text, /being honest/);
  assert.ok(!/private|illness"?,"said/.test(JSON.stringify(await store.list(`RUN#${run}`))));
});

test("Telegram: strangers, wrong keys and wrong codes get nothing", async () => {
  const { code, post, type, press } = await start();
  assert.equal((await post("{}", "wrong")).status, 403);
  assert.equal((await post("{}")).status, 400);
  assert.equal((await post(JSON.stringify({ chat: 77, text: "x".repeat(10_000) }))).status, 413);
  assert.match((await type("hello")).text, /no request for you/);
  assert.match((await press("s:yes:nothing")).text, /no request for you/);
  assert.match((await press("bad")).text, /no request for you/);
  await press(tap("start", "yes", code));
  assert.match((await type("62", 99)).text, /no request for you/, "another chat cannot answer for this donor");
  const closed = createRouter({}, { telegram: () => ({}), key: "" });
  assert.equal((await closed({ method: "POST", path: "/telegram", body: "{}", headers: {} })).status, 404, "off until a key is set");
});

test("typed dates and numbers", () => {
  assert.equal(typed("recent", "5/11/2026"), "2026-11-05");
  assert.equal(typed("recent", "०५-११-२०२६"), "2026-11-05");
  assert.equal(typed("weight", "62.5 kg"), 62.5);
  assert.ok(Number.isNaN(typed("weight", "a lot")));
  assert.deepEqual(typed("levels", "13.2"), { haemoglobin: 13.2, platelets: null, wbc: null });
});

test("n8n is told not to keep answers", () => {
  assert.equal(flow.settings.saveDataSuccessExecution, "none");
  assert.equal(flow.settings.saveDataErrorExecution, "none");
});

test("only private chats get in, for taps and typed words", () => {
  for (const [type, allowed] of [["private", true], ["group", false], ["supergroup", false]]) {
    assert.equal(letsIn({ message: { chat: { id: 7, type }, text: "62" } }), allowed);
    assert.equal(letsIn({ callback_query: { id: "1", data: "s:yes:x", message: { chat: { id: 7, type } } } }), allowed);
  }
  assert.equal(letsIn({ callback_query: { id: "1", data: "s:yes:x" } }), false);
});

/** A team demo where some people joined. Nobody has been asked yet. */
async function team(...names) {
  const store = memoryStore(), sent = [], told = [];
  const line = { broken: false };
  let time = Date.now();
  const service = createService({ store, teamKey: "k", botUrl: "https://t.me/test_bot", now: () => time, startWaves: async () => {}, notify: async (m) => { sent.push(m); },
    tell: async (m) => { if (line.broken) throw new Error("n8n is down"); told.push(m); } });
  const telegram = createTelegram({ service, store, webUrl: "https://web.test", now: () => time });
  const { run } = await service.createDemo({ key: "k" });
  const me = {};
  for (const name of names) {
    me[name] = (await service.join(run, { name, group: "B-", sex: "F", birthYear: 1995, km: 2, maxKm: 25, weightOk: true, consent: true })).code;
  }
  const link = async (name) => new URL((await service.connectTelegram(me[name])).url).searchParams.get("start");
  const press = (token, chat) => telegram({ chat, text: `/start ${token}` });
  const connect = async (name, chat) => press(await link(name), chat);
  const ask = async () => {
    const { id } = await service.createRequest(run, { group: "B-", units: 2, hospitalId: "city", hours: 12 });
    await service.confirmRequest(run, id);
    await service.ask({ run, requestId: id, wave: 1, starts: 1 });
    return id;
  };
  const status = async (name) => (await service.getMe(me[name])).telegram;
  /** This donor answers every question with a yes, inside Telegram. */
  const sayYes = async (name) => {
    const { chat, code } = sent.findLast((m) => m.name === name);
    await telegram({ chat, data: tap("start", "yes", code) });
    await telegram({ chat, data: tap("group", "B-", code) });
    await telegram({ chat, text: "60" });
    await telegram({ chat, data: tap("recent", "no", code) });
    return telegram({ chat, data: tap("illness", "no", code) });
  };
  return { told, line, sayYes, store, service, telegram, run, me, sent, link, press, connect, ask, status, later: (ms) => { time += ms; } };
}

test("Connect Telegram: each chosen donor gets their own message, and only their chat can answer it", async () => {
  const { service, telegram, run, sent, connect, ask, status } = await team("Tara", "Ravina");
  assert.equal(await status("Tara"), "off");
  assert.match((await connect("Tara", 501)).text, /You are connected, Tara/);
  await connect("Ravina", 502);
  assert.equal(await status("Tara"), "on");
  const id = await ask();
  assert.deepEqual(sent.map((m) => [m.name, m.chat]).sort(), [["Ravina", "502"], ["Tara", "501"]], "invented donors send nothing");
  const { code } = sent.find((m) => m.name === "Tara");
  assert.match((await telegram({ chat: 502, data: tap("start", "yes", code) })).text, /no request for you/);
  assert.match((await telegram({ chat: 501, data: tap("start", "yes", code) })).text, /blood group/);
  await telegram({ chat: 501, data: tap("group", "B-", code) });
  await telegram({ chat: 501, text: "60" });
  await telegram({ chat: 501, data: tap("recent", "no", code) });
  await telegram({ chat: 501, data: tap("illness", "no", code) });
  assert.deepEqual((await service.getRequest(run, id, { hospitals: ["city"] })).coming.map((c) => c.name), ["Tara"]);
});

test("Connect Telegram: a link works once, for 15 minutes, and not in a group", async () => {
  const { link, press, status, later } = await team("Tara");
  const used = await link("Tara");
  assert.match((await press(used, -900)).text, /old or already used/);
  assert.equal(await status("Tara"), "off");
  const both = await Promise.all([press(used, 501), press(used, 502)]);
  assert.equal(both.filter((m) => /You are connected/.test(m.text)).length, 1);
  assert.match((await press(used, 503)).text, /old or already used/);
  const old = await link("Tara");
  later(16 * 60_000);
  assert.match((await press(old, 501)).text, /old or already used/);
  assert.match((await press("x".repeat(24), 501)).text, /old or already used/);
});

test("Connect Telegram: stopping, disconnecting and deleting all end the messages", async () => {
  const { store, service, telegram, run, me, sent, connect, ask, status } = await team("Tara", "Ravina", "Mina");
  await connect("Tara", 501);
  assert.match((await telegram({ chat: 501, text: "/stop" })).text, /disconnected/);
  assert.match((await telegram({ chat: 501, text: "/stop" })).text, /not connected/);
  assert.equal(await status("Tara"), "off");
  await connect("Ravina", 502);
  assert.equal((await service.disconnectTelegram(me.Ravina)).telegram, "off");
  await connect("Mina", 9876501230);
  await service.deleteMe(me.Mina);
  assert.ok(!JSON.stringify(await store.list(`RUN#${run}`)).includes("9876501230"), "the chat number is gone");
  await ask();
  assert.deepEqual(sent.map((m) => m.chat), [""], "only the team's own chat is used again");
});

test("Connect Telegram: one chat speaks for one donor", async () => {
  const { connect, status } = await team("Tara", "Ravina");
  await connect("Tara", 501);
  await connect("Ravina", 501);
  assert.deepEqual([await status("Tara"), await status("Ravina")], ["off", "on"]);
});

test("in the public demo, only a donor who connected their own Telegram gets a real message", async () => {
  const { service, sent, store } = await team();
  const telegram = createTelegram({ service, store: memoryStore(), webUrl: "https://web.test" });
  const { run } = await service.createDemo();
  const join = (name) => service.join(run, { name, group: "B-", sex: "F", birthYear: 1995, km: 2, maxKm: 25, weightOk: true, consent: true });
  const { code } = await join("Tara");
  await join("Mina"); // never connects
  assert.equal((await service.getMe(code)).telegram, "off");
  const token = new URL((await service.connectTelegram(code)).url).searchParams.get("start");
  await telegram({ chat: 601, text: `/start ${token}` });
  assert.equal((await service.getMe(code)).telegram, "on");
  const { id } = await service.createRequest(run, { group: "B-", units: 2, hospitalId: "city", hours: 12 });
  await service.confirmRequest(run, id);
  await service.ask({ run, requestId: id, wave: 1, starts: 1 });
  assert.deepEqual(sent.map((m) => [m.chat, m.name]), [["601", "Tara"]], "no team chat, no invented donor, nobody who did not connect");
  // Mina was asked only on the website, and the record says so instead of "sent".
  const rows = await store.list(`RUN#${run}`);
  const via = Object.fromEntries(rows.filter((r) => r.sk.startsWith(`ALERT#${id}#`)).map((r) => [r.name, r.delivery]));
  assert.equal(via.Tara, "telegram-sent");
  assert.equal(via.Mina, "dashboard");
  const v = await service.getRequest(run, id);
  assert.ok(v.events.some((e) => /only on the website/.test(e.text)), "staff can see who was not told outside the website");
});

test("if a request is cancelled, connected donors are told once, in the right words", async () => {
  const { service, run, told, sayYes, connect, ask } = await team("Tara", "Ravina", "Mina");
  await connect("Tara", 501);
  await connect("Ravina", 502); // Mina never connects
  const id = await ask();
  await sayYes("Tara");
  assert.deepEqual(told, []);
  await service.cancelRequest(run, id);
  await assert.rejects(service.cancelRequest(run, id), { status: 409 });
  assert.deepEqual(told.map((m) => [m.chat, m.saidYes]).sort(), [["501", true], ["502", false]]);
  assert.match(notice(told.find((m) => m.saidYes)), /Please do not come/);
  assert.match(notice(told.find((m) => !m.saidYes)), /do not need to answer/);
});

test("when enough donors say yes, only those still waiting are told. The spare is told when the request closes", async () => {
  const { service, run, me, told, sayYes, connect } = await team("Tara", "Ravina", "Mina");
  for (const [i, name] of ["Tara", "Ravina", "Mina"].entries()) await connect(name, 501 + i);
  const { id } = await service.createRequest(run, { group: "B-", units: 1, hospitalId: "city", hours: 12 });
  await service.confirmRequest(run, id);
  let state = await service.ask({ run, requestId: id, wave: 1, starts: 1 });
  for (let i = 0; i < 3 && (await service.getMe(me.Mina)).messages.length === 0; i++) state = await service.ask(await service.check(state));
  await sayYes("Tara");
  await sayYes("Ravina");
  assert.deepEqual(told.map((m) => [m.chat, m.saidYes]), [["503", false]]);
  await service.recordArrival(run, id, { donorId: me.Tara.split("~")[1], outcome: "donated" });
  assert.deepEqual(told.slice(1).map((m) => [m.chat, m.saidYes]), [["502", true]], "the donor who gave blood is not told to stay away");
});

test("if the notice fails, cancelling still works and staff can see who was not told", async () => {
  const { service, run, line, sayYes, connect, ask } = await team("Tara", "Ravina");
  await connect("Tara", 501);
  await connect("Ravina", 502);
  const id = await ask();
  await sayYes("Tara");
  line.broken = true;
  await service.cancelRequest(run, id);
  const { status, events } = await service.getRequest(run, id, { hospitals: ["city"] });
  assert.equal(status, "cancelled");
  assert.deepEqual(events.filter((e) => /could not be told/.test(e.text)).map((e) => e.text), ["Tara could not be told by Telegram that this has ended"]);
});

test("the first message goes to the donor's own chat, or to the team's", () => {
  const messages = JSON.parse(readFileSync(new URL("../../n8n/rakt-radar-messages.json", import.meta.url)));
  const { chatId } = messages.nodes.find((n) => n.name === "Send by Telegram").parameters;
  assert.equal(field(chatId, { body: { chat: "501" } }), "501");
  assert.equal(field(chatId, { body: { chat: "" } }), "PUT_YOUR_CHAT_ID_HERE");
});
