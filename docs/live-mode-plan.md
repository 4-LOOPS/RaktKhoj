# Live mode: plan and progress

Started 1 January 2027. This file is the checklist, so work can continue across sessions.
Tick a box only when the feature works end to end and has a test.

## Where the project stood (audit, 1 January 2027)

- **Frontend:** React 19, TypeScript, Vite, hash routes, plain CSS. English and Hindi for the homepage and the demo.
- **Backend:** one Node service (`backend/src/service.mjs`) on Lambda behind an HTTP API, one DynamoDB table (`pk`, `sk`, TTL on `expires`), Step Functions for alert waves, EventBridge Scheduler for "you can give again", SNS for the team email, Cognito for hospital staff (admin-created accounts with MFA), n8n for Telegram.
- **Data:** every record lives inside a 24-hour workspace ("run"). A run is the public demo, a team demo (`meta.real`) or a role workspace. Donors, requests, stock and alerts all expire with it.
- **Real places:** 2,675 hospitals and 909 blood banks in 401 cities, from OpenStreetMap (`backend/src/places.json`). Phone numbers and stock are invented samples.
- **Bug found:** `askOne` returns `"sent"` for a donor with no outside channel, and also when push and the Telegram backup both fail. The wave text then says "Asked N donors" when nobody outside the website was told.
- **Not there:** permanent donors, donor sign-in, a real inventory, real location search, hospital rejection or "needs more information", private tracking links, contact exchange, referrals.

## Decisions

1. **Demo stays as it is.** Everything under `#/d/...`, `#/roles/...` and `#/dashboards` keeps working, with its sample data and 24-hour expiry.
2. **Live mode is a separate area of the same table.** Keys start with `LIVE#` and have no `expires`, except for short-lived things (tracking tokens, request rows after closing, rate-limit counters). Demo code never reads `LIVE#` keys, and live code never reads `RUN#` keys. It's a new module, `backend/src/live.mjs`, so the demo service is untouched.
3. **No new paid services.** DynamoDB on-demand, Cognito Lite with email codes (Cognito's own email: 50 a day), Lambda, Step Functions, Scheduler, OpenStreetMap data already in the repo, the free India Post PIN code service, Nominatim reverse geocoding (1 request a second, fine for a friends-only site). No SMS, because Cognito SMS costs money.
4. **Donor accounts:** a second Cognito user pool, `DonorPool`, with self sign-up and an email code. Hospital staff keep their own pool with admin-only accounts and MFA.
5. **Outreach switch.** `LIVE_OUTREACH` is `off` (default), `inbox` or `on`:
   - `off`: requests can be made and verified; nobody is matched or told.
   - `inbox`: matched donors see the request on their own page, and its status says "Dashboard only".
   - `on`: also Web Push, then Telegram as a backup.

   Only the project owner changes it, after onboarding, consent, security and operations are ready.
6. **No invented stock in live mode.** A blood centre shows "Availability unknown: call to confirm" until its signed-in staff enter figures. Figures older than 6 hours show "Information outdated", and older than 24 hours aren't counted.
7. **Medical rules are configurable and not final.** `backend/src/rules.mjs` holds the gaps, ages and weights, with their source and a `reviewed: false` flag. The screens say the blood centre decides.
8. **Hospital verification is never automatic.** A request waits for staff. Families get blood centres, hospital details and clear status while they wait.

## Checklist

### Phase 1: Audit and separation
- [x] Audit code, data, APIs and AWS (above)
- [x] Live data area with `LIVE#` keys, separate from demo runs
- [x] Tests showing demo and live never read each other's records

### Phase 2: Donor accounts
- [x] DonorPool in the template (self sign-up, email code, recovery by email)
- [x] Permanent donor profile: name, birth date, group, weight declaration, last donation, city, locality, PIN, approximate location, radius, preferred hospitals, channels, regular-donor wish
- [x] Edit profile, export my data, delete account, consent record and withdrawal
- [x] Availability: now, today, this week, dates, until a date, paused; last confirmed time; temporary availability expires

### Phase 3: Homepage and family journey
- [x] Homepage: "Find blood when every second matters.", Find Blood Now, Become a Donor, and links to Track Request, Blood Banks, Hospital Login, Donor Login, How It Works, Demo Mode, language
- [x] Intro drop only on the first visit, skippable, never on deep links
- [x] Step 1: blood group (8 groups, I don't know, rare or Bombay)
- [x] Step 2: location (current location after a tap, PIN code, city, hospital name, pin on a map, denied-permission fallback)
- [x] Step 3: hospital list with distance, directions, verification status, "hospital not listed"
- [x] Step 4: blood centres with the six availability states, list and map, filters, "Search Donors Near Me"
- [x] Step 5: patient needs (initials, age, group, component, units, date and time, urgency, hospital reference, family contact, consent)
- [x] Step 6: request preview and compatible groups per component
- [x] Step 7: request ID, private tracking link, status page inside the family part

### Phase 4: Location and places
- [x] Nearest hospitals and blood banks from real coordinates (all 401 cities)
- [x] PIN code lookup and reverse geocoding, with fallbacks when the service is down

### Phase 5: Hospital verification and inventory
- [x] Pending queue sorted by urgency, with waiting time
- [x] Acknowledge, approve, reject with reason, ask for more information, correct requirements
- [x] Audit trail for every staff action
- [x] Inventory per centre: component, group, units, reserved units, updated time and staff, history, mark unavailable
- [x] Hospital-specific access: staff see only their own hospital's records

### Phase 6: Matching and alerts
- [x] Geo index (geohash cells) for donors, no full scans
- [x] Matching on component, compatibility, eligibility, consent, availability, distance, radius, commitments, recent asks, channels
- [x] Waves with growing radius and batch size, stop when enough
- [ ] (Mostly) Notification states kept separately: matched, dashboard only, queued, sending, provider accepted, display confirmed, viewed, accepted, declined, expired, failed, cancelled
- [x] Fix the demo "sent" bug (outside delivery counted only when it happened)
- [ ] (Partly) Push to every device a donor has, then Telegram backup; quiet hours; stand-down message. Push to every device, quiet hours and stand-down are built; Telegram backup for live donors is not

### Phase 7: Tracking and contact
- [x] Donor response page: I Can Donate, Not Available, Decide Later; short screening; estimated arrival
- [x] On my way, directions, contact hospital, can't come, arrived
- [x] Family live page: counts, donor cards without names or exact places, cancel, report
- [x] Read-only share link that can be revoked
- [x] In-platform messages after both sides agree; optional number sharing; report and block

### Phase 8: Retention
- [ ] (Partly) Invite link and QR code, referral count. Link, WhatsApp share and count are built; no QR code yet
- [x] Certificates and milestones from recorded donations only

### Phase 9: Design and access
- [x] New screens in the existing design language, at every screen size
- [ ] Keyboard, contrast, reduced motion, slow connections

### Phase 10: Testing and release
- [x] Backend tests for every item above
- [x] Browser checks at 320 to 2560 px
- [ ] Deploy (needs the owner's OK), live checks, BookLoop recheck

## Compared with the pitch video

| In the pitch | Now |
|---|---|
| Emergency "Find blood now" button at the top | Built, on the homepage |
| Step 1: the patient's blood group | Built, with "I don't know" and Bombay |
| Confirm the hospital the patient is at | Built, from 2,675 real hospitals |
| Blood banks on a map and in a list, with filters | Built. Stock only from the bank's own staff |
| "Banks too far? Search donors near you" | Built ("Search Donors Near Me") |
| Patient details, then a ready-made request message | Built, with a preview. The hospital checks it before any donor sees it |
| Donor gets "Accept / Ignore", then "donated in the last 3 months?" | Built as I Can Donate / Not Available / Decide Later, then 5 screening questions |
| Donors who gave in the last 3 months are not notified | Built (3 months for men, 4 for women) |
| Accepted donors with call and WhatsApp buttons | Donor cards without names; number only if the donor allows it; in-site messages |
| Share with another family member | Built: a read-only link that can be revoked |
| Judges: donors won't install an app; message them on WhatsApp | No app to install: web push from the website. WhatsApp needs a paid business account, so it is not used. Telegram works in the demo |
| Judges: should it be paid? | Kept free, as the team answered |

## The family part was removed (1 January 2027)

The brief asks for this: a hospital needs blood, willing donors nearby are asked in order, and asking stops the moment enough say yes. So the family pages (Find Blood, Track Request, the public Blood Banks search, shared links and the family sign-in) are gone.

- **Live mode:** hospital staff make the request on the desk (`POST /staff/live/desk`). Making it is the confirmation, so asking starts at once (or nothing is sent while outreach is off). Donors who said yes and allowed it can message the hospital, and the hospital can answer.
- **Demo Mode:** the backend is unchanged. The request form is now the hospital's ("New request"); after making it, the hospital confirms it on its desk as before. The demo dashboards have Hospital and Donor only.
- The checklist below still lists the family steps as they were built; they describe removed pages.

## Accounts (changed 1 January 2027)


- **Staff:** anyone can make a staff account (email, password and an authenticator app). It opens nothing until the team adds it to a place's group. After signing in, a new account sees "Ask to join your hospital" and picks the place. The team checks by calling the place's own number, then runs `node backend/dev/staff-requests.mjs list`, `approve <number>` or `reject <number> "reason"`. The script uses the owner's AWS CLI sign-in; the website has no power to grant access. The two demo hospitals can be asked for too.
- **Admin page (`#/admin`, "Admin Login" on the homepage):** the team approves or refuses join requests there instead of in the terminal. Only staff accounts in the `admins` group can open it; the backend checks every call. Approving adds the person to that place's group (the API function may create groups and add users in the staff pool, nothing else), and it never gives the `admins` group. The owner adds themselves once, from the terminal: `node backend/dev/staff-requests.mjs make-admin <email>`, then signs out and in again. The terminal commands still work.

## Backups

DynamoDB point-in-time recovery is off, because it is not free. A wrong write or a deleted table cannot be rolled back. Before real use, either turn recovery on (a small monthly cost) or export the table by hand from time to time.

## Known limits (1 January 2027)

- Live donor and staff pages are in English only. The homepage and the demo request form are in English and Hindi.
- Voice filling is in the demo only, not in Find Blood Now.
- Live donors can get web push only. Telegram linking for live donors is not built.
- No escalation to another staff member, and no reminder when a request waits too long. The queue shows the waiting time.
- Matching, waves and stock have only been tried on this computer. Nothing here has been published to AWS yet.
- Stock shows only what a blood bank's own staff entered. No bank has joined, so every bank shows "Availability unknown" on the real site until one does.
- `LIVE_OUTREACH` is off on AWS: a confirmed request asks no donor until the owner turns it on.

## Needs the owner

- Turning `LIVE_OUTREACH` on.
- Creating staff accounts for real hospitals and blood centres, and checking their phone numbers.
- Clinical review of `backend/src/rules.mjs` by a transfusion specialist.
- Legal review of privacy wording (India's data protection rules, main duties from May 2027).
- An official stock feed (UHI / e-RaktKosh) needs an application and approval. None is connected.
