// The proof page: Rakt Radar against calling everyone, with the same invented donors and answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRouter } from "../src/http.mjs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { readFileSync } from "node:fs";
import { DEFAULTS, LIMITS, PAGE, pageKey, readChoices, simulate } from "../src/simulate.mjs";

const small = { requests: 100, donors: 500 };

test("the same choices always give the same result, and a new seed gives another", () => {
  assert.deepEqual(simulate(small), simulate(small));
  assert.notDeepEqual(simulate({ ...small, seed: 2 }).waves, simulate(small).waves);
});

test("asking a few at a time never disturbs more donors than calling everyone", () => {
  for (const [yes, miss] of [[10, 50], [30, 20], [80, 0]]) {
    const { waves, everyone } = simulate({ ...small, yes, miss });
    assert.ok(waves.disturbed <= everyone.disturbed, `${yes} ${miss}`);
    assert.ok(waves.notNeeded <= everyone.notNeeded, `${yes} ${miss}`);
    assert.equal(waves.noneShare, everyone.noneShare); // the same people answer the same way, so neither finds more
    assert.ok(waves.minutes >= everyone.minutes); // the honest cost: waves take longer
  }
});

test("choices outside the limits are kept inside them, so the work stays small", () => {
  assert.deepEqual(readChoices({ requests: "999999", donors: "1", yes: "-5", miss: "abc", seed: "0" }),
    { requests: LIMITS.requests[1], donors: LIMITS.donors[0], yes: LIMITS.yes[0], miss: DEFAULTS.miss, seed: 1 });
  assert.deepEqual(readChoices({}), DEFAULTS);
});

test("the page's saved answers are exactly what the simulation gives today", () => {
  const saved = JSON.parse(readFileSync(new URL("../src/proof-results.json", import.meta.url), "utf8"));
  assert.equal(Object.keys(saved).length, PAGE.yes.length * PAGE.miss.length);
  for (const yes of PAGE.yes) for (const miss of PAGE.miss) {
    assert.deepEqual(saved[pageKey(yes, miss)], simulate({ yes, miss }), `${yes}-${miss}: run "node src/simulate.mjs" to remake the file`);
  }
});

test("the page's address answers without signing in, using only the page's choices", async () => {
  const route = createRouter(createService({ store: memoryStore(), startWaves: async () => {} }));
  const ask = async (query) => (await route({ method: "GET", path: "/simulate", query })).body.choices;
  const out = await route({ method: "GET", path: "/simulate", query: { yes: "50", miss: "0" } });
  assert.equal(out.status, 200);
  assert.ok(out.body.waves.disturbed > 0);
  assert.deepEqual([(await ask({ yes: "40", miss: "45" })).yes, (await ask({ yes: "40", miss: "45" })).miss], [30, 50]); // the nearest choice
  assert.deepEqual(await ask({ yes: "abc", requests: "99999" }), DEFAULTS); // nothing else can be changed
});
