// The local server simulates messaging unless explicitly enabled for push testing.
import { createServer } from "node:http";
import { localSignIn } from "../dev/signin.mjs";
import { createRouter } from "./http.mjs";
import { createService } from "./service.mjs";
import { memoryStore } from "./store-memory.mjs";
import { createPush } from "./push.mjs";
import { createTelegram, notice } from "./telegram.mjs";
import { createLive } from "./live.mjs";

const PORT = Number(process.env.PORT ?? 3001);
const waitSeconds = Number(process.env.WAIT_SECONDS ?? 20);

const store = memoryStore();
const timers = new Map();

const service = createService({
  store,
  // Real donor accounts that chose to appear on new sample desks. `live` is made below; this runs only later.
  realDonors: { list: () => live.sampleDeskDonors(), copied: (items) => live.sampleDeskCopied(items) },
  push: process.env.LOCAL_PUSH_SUBJECT ? createPush(store, process.env.LOCAL_PUSH_SUBJECT) : undefined,
  waitSeconds,
  reminderSeconds: Number(process.env.REMINDER_SECONDS ?? 120), // how long after a donation the "you can give again" message comes
  teamKey: "local", // open #/team/local to try the version that needs staff to sign in
  botUrl: `http://localhost:${PORT}/telegram-test`, // stands in for the bot
  notify: async ({ name, chat }) => console.log(`A real message would go to ${chat ? `${name}'s own Telegram` : `the team's chat, for ${name}`}.`),
  tell: async (what) => console.log(`This would go to chat ${what.chat}: ${notice(what).split("\n")[0]}`),
  // Stands in for EventBridge Scheduler.
  schedule: async (input) => { timers.set(`${input.run}~${input.donorId}`, setTimeout(() => service.remind(input).catch(console.error), Date.parse(input.at) - Date.now())); },
  unschedule: async (input) => clearTimeout(timers.get(`${input.run}~${input.donorId}`)),
  // Stands in for Step Functions: ask, wait, check, repeat.
  startWaves: async (input) => {
    const step = async (state) => {
      const asked = await service.ask(state);
      if (asked.done) return;
      setTimeout(async () => {
        const checked = await service.check(asked);
        if (!checked.done) await step(checked);
      }, waitSeconds * 1000);
    };
    setImmediate(() => step(input).catch(console.error));
  },
});
// Live mode on this computer: outreach "inbox" by default, so nothing leaves the machine.
const live = createLive({
  store, outreach: process.env.LIVE_OUTREACH ?? "inbox", waitSeconds,
  // Practice accounts have fixed groups, so approving here only records the decision.
  grant: async ({ username, group }) => console.log(`(practice) would add ${username} to ${group}`),
  botUrl: `http://localhost:${PORT}/telegram-test`, // the same stand-in bot as the sample donors
  tell: async ({ chat, text }) => console.log(`This would go to chat ${chat}: ${text}`),
  push: process.env.LOCAL_PUSH_SUBJECT ? createPush(store, process.env.LOCAL_PUSH_SUBJECT) : undefined,
  startWaves: async (input) => {
    const step = async (state) => {
      const asked = await live.ask(state);
      if (asked.done) return;
      setTimeout(async () => {
        const checked = await live.check(asked);
        if (!checked.done) await step(checked);
      }, waitSeconds * 1000);
    };
    setImmediate(() => step(input).catch(console.error));
  },
});
// On this computer, Sir Ganga Ram Hospital and one Delhi blood bank act as places that have joined,
// so their practice staff accounts can be tried. No phone numbers are set.
await live.setPlace("h-way-158038115", { staffed: true });
await live.setPlace("b-node-6888422313", { staffed: true });
const telegram = createTelegram({ service, store, webUrl: "http://localhost:5173", live });
const route = createRouter(service, { telegram, key: "local", live });
const signIn = localSignIn();

createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) return res.writeHead(413).end();
  }
  const url = new URL(req.url, "http://localhost");
  if (signIn.handle(req, url, body, res)) return;
  if (url.pathname === "/telegram-test") { // the same as pressing Start in Telegram, from chat 1001
    const { text } = await telegram({ chat: "1001", text: `/start ${url.searchParams.get("start")}` });
    return res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end(`Test page. Nothing was sent.\n\n${text}`);
  }
  // Stands in for API Gateway, which refuses /staff paths without a valid sign-in.
  const claims = /^\/(staff|donor)\//.test(url.pathname) ? signIn.claims(req.headers.authorization) : undefined;
  if (claims === null) return res.writeHead(401, { "content-type": "application/json" }).end('{"message":"Unauthorized"}');
  const out = await route({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, claims, headers: req.headers, ip: req.socket.remoteAddress });
  res.writeHead(out.status, { "content-type": "application/json" }).end(JSON.stringify(out.body));
}).listen(PORT, "127.0.0.1", () => console.log(`Rakt Radar backend: http://localhost:${PORT}`));
