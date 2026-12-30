import { notice, tap } from "./telegram.mjs";

// Hands one message to n8n, which sends it by Telegram.
const time = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit",
});

async function post(url, key, body, timeoutMs) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-rakt-key": key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "error", // never pass the key to another address
  });
  if (!res.ok) throw new Error(`n8n answered ${res.status}`);
}

/** Tells a connected donor they are no longer needed. Its workflow has the same address with "-notice" at the end. */
export const n8nNotice = ({ url, key, timeoutMs = 5000 }) => ({ chat, ...what }) => post(`${url}-notice`, key, { chat, text: notice(what) }, timeoutMs);

export const n8nSender = ({ url, key, webUrl, timeoutMs = 10_000 }) => async (message) => {
  const { chat = "", code, name, group, units, hospital, km, neededBy } = message;
  await post(url, key, {
    chat, // the donor's own chat, or empty for the team's chat set in n8n
    name, group, units, hospital, km, neededBy: time.format(new Date(neededBy)), link: `${webUrl}/#/a/${code}/chat`,
    willing: tap("start", "yes", code), notNow: tap("start", "no", code), // for buttons inside Telegram
  }, timeoutMs);
};
