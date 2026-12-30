import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { n8nNotice, n8nSender } from "../src/n8n.mjs";

const message = {
  code: "run~req~d01~secret", name: "Asha", group: "B-", units: 2, hospital: "City Hospital", km: 2,
  neededBy: "2026-12-30T18:29:00.000Z",
};

async function withServer(answer, run) {
  const seen = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    seen.push({ path: req.url, headers: req.headers, body: JSON.parse(body) });
    answer(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  try { await run(n8nSender({ url, key: "k", webUrl: "https://web.test", timeoutMs: 200 }), seen, url); } finally {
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

test("a notice goes to its own workflow, with the key and ready words", () => withServer((res) => res.end("{}"), async (_, seen, url) => {
  await n8nNotice({ url: `${url}hook`, key: "k" })({ chat: "501", saidYes: true, group: "B-", hospital: "City Hospital" });
  assert.deepEqual([seen[0].path, seen[0].headers["x-rakt-key"], seen[0].body.chat], ["/hook-notice", "k", "501"]);
  assert.match(seen[0].body.text, /Please do not come[\s\S]*City Hospital[\s\S]*न आएँ/);
  const flow = JSON.parse(readFileSync(new URL("../../n8n/rakt-radar-notice.json", import.meta.url)));
  const first = JSON.parse(readFileSync(new URL("../../n8n/rakt-radar-messages.json", import.meta.url)));
  assert.equal(flow.nodes[0].parameters.path, `${first.nodes[0].parameters.path}-notice`);
  assert.equal(flow.nodes[0].parameters.authentication, "headerAuth");
}));

test("a refusal, a redirect and silence all count as not sent", async () => {
  await withServer((res) => res.writeHead(500).end(), (send) => assert.rejects(send(message), /500/));
  await withServer((res) => res.writeHead(302, { location: "/other" }).end(), (send) => assert.rejects(send(message)));
  await withServer(() => {}, (send) => assert.rejects(send(message)));
});
