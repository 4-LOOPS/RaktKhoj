// The questions inside Telegram, played through the n8n workflow file itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRouter } from "../src/http.mjs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { createTelegram, tap, typed } from "../src/telegram.mjs";

const flow = JSON.parse(readFileSync(new URL("../../n8n/rakt-radar-questions.json", import.meta.url)));
const node = (name) => flow.nodes.find((n) => n.name === name);
/** Works out one n8n field, such as "={{ $json.text }}". */
const field = (value, $json) => {
  const code = typeof value === "string" && /^=\{\{([\s\S]*)\}\}$/.exec(value)?.[1];
  return code ? new Function("$json", `return (${code})`)($json) : value;
};

/** The trigger must not use its own chat filter: before version 1.4 that filter drops every button tap. */
function letsIn(update, myChat) {
  assert.deepEqual(node("Reply in Telegram").parameters.additionalFields, {});
  assert.deepEqual(flow.connections["Reply in Telegram"].main[0].map((c) => c.node), ["Only my chat"]);
  const [rule, ...more] = node("Only my chat").parameters.conditions.conditions;
  assert.deepEqual([more.length, rule.operator.operation, rule.rightValue], [0, "equals", "PUT_YOUR_CHAT_ID_HERE"]);
  return field(rule.leftValue, update) === String(myChat);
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
    assert.ok(letsIn(update, (update.callback_query?.message ?? update.message).chat.id), "taps and typed words both get in");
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
  const type = (text, chat = 77) => n8n({ message: { chat: { id: chat }, text } });
  const press = (data, chat = 77) => n8n({ callback_query: { id: "1", data, message: { chat: { id: chat } } } });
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
  assert.equal(m.buttons[0].url, `https://web.test/#/a/${code}`);
  assert.equal(m.chat, "77");
  const [c] = (await view()).coming;
  assert.deepEqual([c.levels, c.certificate], [{ haemoglobin: 11.9, platelets: 250000, wbc: 7000 }, true]);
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

test("only the team's own chat gets in, for taps and typed words", () => {
  for (const [chat, allowed] of [[77, true], [78, false]]) {
    assert.equal(letsIn({ message: { chat: { id: chat }, text: "62" } }, 77), allowed);
    assert.equal(letsIn({ callback_query: { id: "1", data: "s:yes:x", message: { chat: { id: chat } } } }, 77), allowed);
  }
  assert.equal(letsIn({ callback_query: { id: "1", data: "s:yes:x" } }, 77), false);
});
