# Plan for five new features

Dec 31, 2026

This plan adds five features to Rakt Radar, one at a time. Each one is built and tested on a computer first, published to AWS only after the team agrees, then saved to GitHub by the team.

Rakt Radar was started on Dec 30, 2026, before Health Hacks opens (Jan 7, 2027), so it cannot be entered there. These features are for the portfolio, interviews and competitions that accept existing projects.

## Order and size

| # | Feature | What it proves | New AWS part | Work |
| --- | --- | --- | --- | --- |
| 1 | Blood centre stock check | Real-world sense: stock first, donors second | None (DynamoDB and Lambda) | 2 days |
| 2 | "You can give again" reminder | The donor list stays honest over time | EventBridge Scheduler | 1.5 days |
| 3 | Proof page | Evidence of impact, not a claim | None (Lambda) | 1.5 days |
| 4 | Rare blood: Bombay group | Careful matching for an Indian case | None | 1 day |
| 5 | Weak or no connection | Works where networks drop | None | 1.5 days |

Total: about 7.5 working days, plus a day for the guides, the review sheets and a new demo video.

Everything stays within AWS's free limits: no paid service, no SMS, no maps, and nothing that uses paid credits.

## Rules that apply to every feature

- Every person, hospital and blood centre is invented. Real data is never used.
- Every new sentence the website shows exists in English and Hindi. Every new line in a request's history gets a Hindi pattern in `web/src/family-text.ts`, or the existing test fails.
- New buttons are at least 44 pixels, work with a keyboard, and pass the same checks as now: contrast, phone width, double-size text and Hindi.
- Telegram messages go only to donors who connected Telegram themselves. Nothing is sent to anyone else.
- The 24-hour deletion stays. Nothing new keeps personal data longer.
- No feature replaces the blood centre's or the doctor's decision.

## 1. Blood centre stock check

**The idea.** When a hospital confirms a request, Rakt Radar first looks for nearby blood centres that report enough stock. Donors are asked only when no centre has enough, or when the hospital chooses to ask anyway.

**How it works**

1. Sample blood centres are added to the demo, each with:
   - a name, a phone number and a place;
   - units of red cells for each blood group;
   - the time the stock was last updated.
2. The stock is set up so that the demo tells both stories:
   - B− (the main demo story) has no centre with enough stock, so donors are asked as now.
   - O+ has one centre with enough stock, so no donor is disturbed.
3. After the hospital confirms, it sees a short list within 25 km:
   - each centre's name and distance;
   - its units of the groups that can be asked for this patient (the same `CAN_ASK` rule as now);
   - how old the figure is.
4. The hospital chooses one of two buttons:
   - **Get it from this blood centre:** the request ends as "found in stock", and no donor is asked.
   - **Ask donors anyway:** asking starts as now. This is for stock that is too far away, too old, or not confirmed by phone.
5. If no centre has enough, asking starts by itself, and the history says "No blood centre within 25 km has enough. Asking donors".
6. The family's page shows "Found at Lakeside Blood Centre" when stock was used.
7. Stock older than 6 hours is marked "old, call to check". Old stock never counts as enough by itself.

**Code**

- `backend/src/domain.mjs`: a pure `stockNearby(centres, request)` function, which finds compatible stock within 25 km, sorted by distance, with old figures marked.
- `backend/src/seed.mjs`: about 4 sample centres with stock.
- `backend/src/service.mjs`:
  - `confirmRequest` checks stock before starting the asking waves;
  - a new `useStock(run, requestId, centreId)` action;
  - an "ask anyway" action.
- `backend/src/http.mjs`: 2 new routes, for staff only.
- `web/src/hospital.tsx`: the stock list and the two buttons on the desk.
- `web/src/family.tsx`: the family page's status and history for "found in stock".
- Later, a real feed (the e-RaktKosh or UHI blood bank search, which needs approval) could replace the sample stock behind the same function.

**Tests:** the stock finder (distance, compatible groups, old figures); both buttons; that no donor is asked when stock is used; that the B− demo still asks donors.

## 2. "You can give again" reminder

**The idea.** When a donation is recorded, Rakt Radar plans one reminder for the day the donor's rest period ends: 90 days for men and 120 for women, as the matching rule already uses.

**The problem with the real date.** Demo data is deleted after 24 hours, so a reminder set for March would find nothing to remind. Keeping the data longer would break the deletion promise.

**How it works**

1. When the hospital marks "Donated", the donor's page and chat show "We will remind you on 30 March".
2. AWS EventBridge Scheduler creates a one-time schedule that runs 2 minutes later in the demo. It stands in for the real date, the same way asking waves wait 20 seconds instead of 5 minutes.
3. When the schedule runs, a small Lambda function:
   - checks that the donor still exists and hasn't paused or deleted themselves;
   - adds "You can give blood again" to the simulated chat;
   - sends it on Telegram, only if that donor connected Telegram.
4. Each schedule deletes itself after it runs. Deleting a donor deletes their schedule.
5. Locally, without AWS, the reminder is logged instead, as the "not needed" message is now.

**Code**

- `backend/template.yaml`:
  - a `ReminderFunction`;
  - a schedule group;
  - a role that lets the scheduler start the function;
  - permission for the API to create and delete schedules.
- `backend/src/service.mjs`: `settleYes` asks for a reminder when the outcome is "donated"; `deleteMe` removes it; a new `remind()` step.
- `backend/src/lambda.mjs`: the scheduler client and the reminder handler.
- `backend/src/telegram.mjs` and the n8n notice workflow: reuse the existing notice message. No n8n change is needed.
- `web/src/donor.tsx`, `web/src/join.tsx` and `web/src/chat.tsx`: "We will remind you on …".

**Tests:** the reminder date for men and women; nothing is sent to a paused, deleted or unconnected donor; Telegram only for connected donors; deleting a donor removes their schedule.

**Free limit:** EventBridge Scheduler's free tier is millions of schedules a month. The demo uses a handful.

## 3. Proof page: Rakt Radar versus calling everyone

**The idea.** Run many invented requests two ways, and show the difference with a clear chart:

- **Rakt Radar:** ask a few donors at a time, widen the distance step by step, and stop when enough say yes.
- **Calling everyone:** ask every suitable donor within 50 km at once.

**What is measured, for each way**

- donors disturbed for each request;
- time until enough said yes;
- donors who said yes but were not needed;
- requests that found nobody.

**How it works**

1. A simulation uses the real matching rules in `domain.mjs`, so it can't drift from the product.
2. It runs 1,000 invented requests, with a random mix of blood groups and units, on an invented city of about 2,000 donors.
3. The assumptions are written on the page and can be changed:
   - how many donors say yes (default 30%);
   - how fast they answer (most within 10 minutes);
   - how many miss the message.
4. The same starting number always gives the same result, so anyone can check it.
5. The page shows bars for the two ways, a table with the same numbers for screen readers, and one plain sentence such as "Rakt Radar disturbed 80% fewer donors and found enough 4 minutes later on average".
6. If the result is less flattering under some assumptions, the page shows that too.

**Code**

- `backend/src/simulate.mjs`: the simulation, pure and seeded.
- `backend/src/http.mjs`: `GET /simulate`, with limits on its inputs so it can't be made slow.
- `web/src/proof.tsx`: the page, linked from "More to try" and from Results.

**Tests:** the same seed gives the same result; calling everyone never disturbs fewer donors than the waves; inputs outside the limits are refused.

## 4. Rare blood: Bombay group

**The idea.** Bombay blood (the hh or Oh group) is rare and found more often in India. These patients can only receive Bombay blood, so ordinary O donors must not be asked. A normal blood test can report it as O by mistake, which is why the lab must confirm it.

**How it works**

1. Donors can tick "My blood group report says Bombay (Oh)" when they join, with Rh+ or Rh−.
2. A hospital can mark a request as Bombay only after its lab has confirmed it. The family's own form doesn't offer it.
3. For a Bombay request:
   - only Bombay donors are asked;
   - the search starts at the widest distance straight away;
   - every Bombay donor found is asked at once, because there are so few.
4. The hospital is told to contact the regional blood centre and a rare donor registry at the same time.
5. Bombay donors are never asked for ordinary requests in the demo. That keeps them for the patients who need them.
6. The demo gets 2 invented Bombay donors, about 60 and 140 km away.

**Code**

- `backend/src/domain.mjs`: `CAN_ASK` for Bombay, and the widest-distance rule.
- `backend/src/seed.mjs`, `backend/src/service.mjs`, `web/src/join.tsx` and `web/src/hospital.tsx`: the tick box, the hospital's marking and the extra advice.

**Check:** a doctor reviews the rule and wording, using the doctor's review sheet, before it is published.

**Tests:** Bombay requests ask only Bombay donors; ordinary requests never ask them; the widest distance is used straight away.

## 5. Weak or no connection

**The idea.** The website opens and shows the last known state when the network drops, and says clearly that it is offline.

**How it works**

1. A small service worker keeps the website's own files, so the site opens without a network after one visit.
2. A banner shows when the device is offline: "No connection. Showing what we last saw at 12:30".
3. Pages that update by themselves keep the last answer and show its time.
4. Buttons that need the server explain "Needs a connection" instead of failing.
5. A blood request typed offline is **not** sent by itself later. A request sent hours late could ask donors for a need that has already ended. The form keeps what was typed, and the person presses Send again when back online.
6. The site can be added to a phone's home screen, through a manifest with the existing drop icon.

**Code**

- `web/public/sw.js`, `web/public/manifest.webmanifest`, and a small registration in `web/src/main.tsx`.
- `web/headers.yml`: allow the service worker and manifest with `worker-src 'self'; manifest-src 'self'`. Today's strict protection would block them.
- `web/src/ui.tsx`: the offline banner.
- `web/src/api.ts`: keep the last answers, and say "Needs a connection".

**Tests:** the service worker never keeps server answers that contain personal data, only the website's files; the banner shows when offline; an offline request isn't sent later.

## Finishing

After the five features:

1. Update `README.md`, `n8n/README.md` (if the reminder needs a note), `docs/demo-script.md` and the one-page summary (still one page).
2. Remake the three review sheets with `node docs/review/make.mjs`, and check the Hindi lines.
3. Run all checks: backend tests, website tests, DynamoDB tests, build, and the accessibility checks at phone and desktop sizes in English and Hindi.
4. Publish to AWS once the team agrees. Check that BookLoop is untouched.
5. Record a new demo video under 3 minutes that shows the stock check, the reminder arriving and the proof page.
