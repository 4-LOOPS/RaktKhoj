import { notice, tap } from "./telegram.mjs";

// The website and backend never need a sandbox phone number or a Twilio token.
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
  return res;
}

// Seeded roles are stable across team demos. A joined donor must be scoped to
// one run, since the same registration details may occur in another demo.
export function sandboxIds(value = "") {
  if (!value || value === "off") return new Set();
  const ids = value.split(":");
  if (ids.some(id => !/^(d\d{2,3}|[\w-]{16}~j[a-zA-Z0-9]{8})$/.test(id))) {
    throw new Error("TWILIO_SANDBOX_DONORS must contain colon-separated demo donor IDs.");
  }
  return new Set(ids);
}

export function twilioSandbox({ donors, url, key, webUrl, timeoutMs = 7500 }) {
  const ids = sandboxIds(donors);
  if (!ids.size) return;
  if (!key || !/^https:\/\/[^?#]+$/.test(url) || !/^https:\/\/[\w.-]+$/.test(webUrl)) {
    throw new Error("Twilio Sandbox requires an HTTPS n8n webhook, its key and an HTTPS website.");
  }
  return {
    ids,
    async send(recipient, message) {
      if (!ids.has(recipient)) throw new Error("Unknown sandbox recipient");
      const text = message.code
        ? [
            "Rakt Radar DEMO • Sample request only. Do not travel.",
            `${message.group} • ${message.units} unit(s) • ${message.hospital} • ~${message.km} km`,
            message.giveBy ? `Donation deadline: ${message.giveBy} (India)` : `By ${time.format(new Date(message.neededBy))} IST`,
            "", "Respond privately on the website. Do not forward this link:",
            `${webUrl}/#/a/${message.code}/chat`,
          ].join("\n")
        : `Rakt Radar DEMO • ${notice(message)}`;
      const response = await post(`${url}-twilio`, key, { recipient, text }, timeoutMs);
      // Do not treat a test webhook, generic 200, or failed Twilio response as acceptance.
      if ((await response.json().catch(() => null))?.accepted !== true) {
        throw new Error("Twilio Sandbox did not acknowledge the message");
      }
    },
  };
}

/** Tells a connected donor they are no longer needed. Its workflow has the same address with "-notice" at the end. */
export const n8nNotice = ({ url, key, timeoutMs = 5000 }) => ({ chat, ...what }) => post(`${url}-notice`, key, { chat, text: what.text ?? notice(what) }, timeoutMs);

export const n8nSender = ({ url, key, webUrl, timeoutMs = 10_000 }) => async (message) => {
  const { chat = "", code, name, group, units, hospital, km, neededBy } = message;
  await post(url, key, {
    chat, // the donor's own chat, or empty for the team's chat set in n8n
    name, group, units, hospital, km, neededBy: time.format(new Date(neededBy)), link: `${webUrl}/#/a/${code}/chat`,
    willing: tap("start", "yes", code), notNow: tap("start", "no", code), // for buttons inside Telegram
  }, timeoutMs);
};
