import { test } from "node:test";
import assert from "node:assert/strict";
import { understand } from "../src/heard.ts";

const is = (speech, group, units, hours, hospitalId) =>
  assert.deepEqual(understand(speech), { group, units, hours, hospitalId }, speech);

test("full requests in Hindi, Hinglish and English", () => {
  is("मुझे सिटी हॉस्पिटल में दो यूनिट बी नेगेटिव खून चाहिए 12 घंटे में", "B-", 2, 12, "city");
  is("लेकसाइड क्लिनिक में कल तक तीन यूनिट ओ पॉज़िटिव ब्लड चाहिए", "O+", 3, 24, "lakeside");
  is("City Hospital mein do unit B negative chahiye kal tak", "B-", 2, 24, "city");
  is("We need four units of AB positive at Lakeside Clinic in two days.", "AB+", 4, 48, "lakeside");
});

test("all eight groups, in every way speech software writes them", () => {
  for (const [letter, hindi] of [["A", "ए"], ["B", "बी"], ["AB", "एबी"], ["O", "ओ"]]) {
    for (const [sign, word, hindiWord] of [["+", "positive", "पॉजिटिव"], ["-", "negative", "नेगेटिव"]]) {
      for (const said of [`${letter} ${word}`, `${letter}${sign}`, `${letter} ${sign}`, `${letter}${sign}ve`, `${hindi} ${hindiWord}`]) {
        assert.equal(understand(`need ${said} blood`).group, letter + sign, said);
      }
    }
  }
  assert.equal(understand("a b negative").group, "AB-");
  assert.equal(understand("ए बी पॉज़िटिव").group, "AB+");
  assert.equal(understand("B−").group, "B-");
});

test("unclear words are left empty, never guessed", () => {
  is("", null, null, null, null);
  is("blood chahiye", null, null, null, null);
  assert.equal(understand("B blood chahiye").group, null); // no positive or negative
  assert.equal(understand("I am positive we need blood").group, null);
  assert.equal(understand("A positive nahi B negative chahiye").group, null); // two groups
  assert.equal(understand("B negative, haan negative").group, null);
  assert.equal(understand("ek do unit").units, null); // one or two
  assert.equal(understand("10 unit").units, null); // more than the form allows
  assert.equal(understand("0 unit").units, null);
  assert.equal(understand("2 unit nahi 3 unit").units, null);
  assert.equal(understand("unit chahiye").units, null);
  assert.equal(understand("do patients").units, null);
  assert.equal(understand("City ya Lakeside").hospitalId, null);
  assert.equal(understand("electricity problem").hospitalId, null);
});

test("times are rounded to sooner, never later", () => {
  const hours = (s) => understand(s).hours;
  assert.deepEqual(["6 ghante", "8 hours", "18 घंटे", "30 hours", "100 hours"].map(hours), [6, 6, 12, 24, 48]);
  assert.deepEqual(["1 din", "दो दिन", "5 days", "parso", "day after tomorrow"].map(hours), [24, 48, 48, 48, 48]);
  assert.deepEqual(["abhi chahiye", "आज", "urgent"].map(hours), [6, 6, 6]);
  assert.equal(hours("3 hours"), null); // sooner than the form allows
  assert.equal(hours("urgent, 12 hours"), 12);
  assert.equal(hours("abhi nahi, kal"), 24);
  assert.equal(hours("6 hours or tomorrow"), null);
  assert.equal(hours("aaj ya kal"), null);
});
