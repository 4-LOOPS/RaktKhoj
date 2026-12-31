// The proof page: Rakt Radar against calling everyone, with the same invented donors and answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRouter } from "../src/http.mjs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { DEFAULTS, LIMITS, readChoices, simulate } from "../src/simulate.mjs";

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

test("the page's address answers without signing in", async () => {
  const route = createRouter(createService({ store: memoryStore(), startWaves: async () => {} }));
  const out = await route({ method: "GET", path: "/simulate", query: { ...small, yes: "40" } });
  assert.equal(out.status, 200);
  assert.equal(out.body.choices.yes, 40);
  assert.ok(out.body.waves.disturbed > 0);
});
