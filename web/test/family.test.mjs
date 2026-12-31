// The family pages in Hindi. The history sentences come from the real backend, so new ones cannot be missed.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createService } from "../../backend/src/service.mjs";
import { memoryStore } from "../../backend/src/store-memory.mjs";
import { FAMILY, eventInHindi } from "../src/family-text.ts";
import { START } from "../src/start-text.ts";
import { understand } from "../src/heard.ts";

const hindi = /[\u0900-\u097F]/;

test("every history line of a real request has Hindi", async () => {
  const s = createService({ store: memoryStore(), startWaves: async () => {} });
  const { run } = await s.createDemo();
  const make = async (units) => (await s.createRequest(run, { group: "B-", units, hospitalId: "city", hours: 12, key: `k${units}` })).id;
  const id = await make(1);
  await s.confirmRequest(run, id);
  for (let wave = 1; wave < 12; wave++) {
    const { done } = await s.ask({ run, requestId: id, wave, starts: 1 });
    if (done) break;
  }
  const other = await make(2);
  await s.cancelRequest(run, other);
  const lines = [...(await s.getRequest(run, id)).events, ...(await s.getRequest(run, other)).events].map((e) => e.text);
  assert.ok(lines.length >= 5, lines.join("\n"));
  for (const line of lines) assert.match(eventInHindi(line) ?? "", hindi, line);
});

test("every sentence the backend can write has Hindi", () => {
  const code = readFileSync(new URL("../../backend/src/service.mjs", import.meta.url), "utf8");
  const calls = code.split("\n").filter((l) => /rowEvent\(|begin\(/.test(l))
    .flatMap((l) => l.match(/`[^`]*`|"[^"]*"/g) ?? []).map((q) => q.slice(1, -1)).filter((q) => /^([A-Z]|\$\{).* /.test(q));
  assert.ok(calls.length >= 9, `found ${calls.length}`);
  const samples = [
    "Asha donated and is now resting", "Asha did not come", "Asha can no longer come", "A donor is on the way", "Former donor said yes (2 of 3)",
    "Asked 1 donor within 5 km", "Asked 2 O− donors within 25 km, kept until last because O− is scarce. 1 number did not work",
    "Asked 4 donors within 10 km. 2 numbers did not work. The real message could not be sent",
  ];
  const filled = calls.filter((c) => !c.startsWith("Asked ")).map((c) => c.replace("${accepted}", "1").replace("${request.target}", "3").replace(/\$\{[^}]+\}/g, "Asha"))
    .filter((c) => c !== "Asha Asha"); // the three outcomes, listed in the samples
  for (const line of [...filled, ...samples]) assert.match(eventInHindi(line) ?? "", hindi, line);
  assert.equal(eventInHindi("Something new"), null); // the page then shows the English
});

test("both languages have the same words, and Hindi is really Hindi", () => {
  const sameName = ["seeBefore", "bridge"]; // empty in Hindi, and a name
  for (const { en, hi } of [FAMILY, START]) {
    assert.deepEqual(Object.keys(hi), Object.keys(en));
    for (const [key, value] of Object.entries(hi)) if (typeof value === "string" && !sameName.includes(key)) assert.match(value, hindi, key);
  }
  assert.equal(eventInHindi("Asha said yes (1 of 3)"), "Asha ने हाँ कहा (3 में से 1)");
});

test("the spoken examples on the page are understood, in the sample city and in every real one", () => {
  const sample = [{ id: "city", name: "City Hospital" }, { id: "lakeside", name: "Lakeside Clinic" }];
  const ids = ["city", "lakeside", "h3", "h4", "h5", "h6"];
  const cities = JSON.parse(readFileSync(new URL("../../backend/src/places.json", import.meta.url))).cities
    .map((c) => c.hospitals.map((h, i) => ({ id: ids[i], name: h.name })));
  for (const hospitals of [sample, ...cities]) {
    for (const { example } of Object.values(FAMILY)) {
      const said = example(hospitals[0].name).match(/“(.+?)”/)[1];
      assert.deepEqual(understand(said, hospitals), { group: "B-", units: 2, hours: 24, hospitalId: "city" }, said);
      // Naming another hospital of the city chooses that one instead.
      for (const h of hospitals.slice(1)) assert.equal(understand(said.replace(hospitals[0].name, h.name), hospitals).hospitalId, h.id, h.name);
    }
  }
});
