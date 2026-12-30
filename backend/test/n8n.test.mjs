import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { n8nSender } from "../src/n8n.mjs";

const message = {
  code: "run~req~d01~secret", name: "Asha", group: "B-", units: 2, hospital: "City Hospital", km: 2,
  neededBy: "2026-12-30T18:29:00.000Z",
};

async function withServer(answer, run) {
  const seen = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    seen.push({ headers: req.headers, body: JSON.parse(body) });
    answer(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  try { await run(n8nSender({ url, key: "k", webUrl: "https://web.test", timeoutMs: 200 }), seen); } finally {
    server.closeAllConnections();
    server.close();
  }
}

test("n8n gets the key, the link and Indian time", () => withServer((res) => res.end("{}"), async (send, seen) => {
  await send(message);
  assert.equal(seen[0].headers["x-rakt-key"], "k");
  const { neededBy, ...rest } = seen[0].body;
  assert.deepEqual(rest, {
    chat: "", name: "Asha", group: "B-", units: 2, hospital: "City Hospital", km: 2, link: "https://web.test/#/a/run~req~d01~secret/chat",
    willing: "s:yes:run~req~d01~secret", notNow: "s:no:run~req~d01~secret",
  });
  assert.match(neededBy, /Wednesday.*11:59/);
}));

test("a refusal, a redirect and silence all count as not sent", async () => {
  await withServer((res) => res.writeHead(500).end(), (send) => assert.rejects(send(message), /500/));
  await withServer((res) => res.writeHead(302, { location: "/other" }).end(), (send) => assert.rejects(send(message)));
  await withServer(() => {}, (send) => assert.rejects(send(message)));
});
