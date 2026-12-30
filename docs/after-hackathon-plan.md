# After the hackathon: 12-week pilot plan

> This is the original long-term plan, kept unchanged below. It is **not** the hackathon scope. For January 7 to 10, follow the [hackathon implementation plan](implementation-plan.md).

Dec 30, 2026

## Summary

Build RaktKhoj as a mobile website plus a WhatsApp bot, and prove it in one district with one partner blood centre before going wider. A team of 3 to 4 people can reach that pilot in about 12 weeks. That is a planning estimate and assumes most of their working time.

The pitch won first place because it was useful and quick to put into practice. Keep its core idea: one question at a time, blood banks first, nearby donors second, and no app to install.

Four decisions shape everything else:

1. **Use the official stock feed.** The government’s Unified Health Interface (UHI) has an open blood bank search service, backed by e-RaktKosh. Apply in week 1, because approval has prerequisites.
2. **Send donors to a licensed blood centre, never to the patient.** Blood must be tested before use, so a new donor cannot supply blood “in minutes”.
3. **Verify each request before alerting donors.** Fake requests and fake donors are the biggest threat to trust.
4. **Reward referrals with recognition, not cash.** Indian rules define a donor as someone who takes no payment in cash or kind.

RaktKhoj is the work of Sanan Goyal and Gurjot Singh Ahluwalia, who have a live demo at [raktkhoj.vercel.app](https://raktkhoj.vercel.app/). A separate team should get their agreement or use its own name, logo and screens.

## Features shown in the video

Pitch 2 runs from 7:15 to 13:46. Phase numbers refer to the build phases below.

### Person looking for blood

| Time | Screen | What to build | Phase |
| --- | --- | --- | --- |
| 8:25 | Home | “Need blood right now?” card with one large Find Blood Now button | 1 |
| 8:25 | Home | Become a Donor and Find Blood Camps cards, totals strip, awareness banner, EN language button, menu | 1 |
| 8:32 | Step 1 of 5 | Eight blood group buttons marked Common or Rare, plus “Not sure which group?” help | 1 |
| 8:43 | Step 2 of 5 | Patient location from GPS, or state and district lists | 1 |
| 8:47 | Step 3 of 5 | Confirm the hospital: name search and nearest list with distances | 1 |
| 8:51 | Blood banks | Map with Best match, Has stock and No stock pins; 25, 50 and 100 km filters | 1 |
| 8:51 | Blood banks | Cards with bank type, units, groups held, distance, and Share, Directions and Call buttons | 1 |
| 9:03 | No stock | Clear “none within 50 km” message, then “Search Donors Near You” | 1 |
| 9:13 | Patient details | Name, age, gender, units needed | 2 |
| 9:19 | Send request | Message written automatically with compatible groups, and a listen button | 2 |
| 9:22 | Send request | Extra note by typing, photo or voice; Accident, Disease, Critical, Surgery and Childbirth chips | 2 |
| 9:25 | Send request | Button shows how many donors will be alerted (“Send to 14 donors”) | 2 |
| 9:33 | Request sent | Live map, acceptance counter, pop-up as each donor accepts | 2 |
| 9:55 | Accepted donor | Name, group, distance, age, gender; Call, WhatsApp and Share with family | 2 |

### Donor

| Time | Screen | What to build | Phase |
| --- | --- | --- | --- |
| 9:42 | WhatsApp | Request with group and units, and Accept or Ignore buttons | 2 |
| 9:50 | WhatsApp | Short eligibility check (“Have you donated in the last 3 months?”) | 2 |
| 9:58 | WhatsApp | Contact details shared only after accepting | 2 |
| 10:07 | Registration form | Health declarations, contact choice (Call, SMS and others), distance slider from 10 km, consent box | 2 |
| 10:10 | Matching | Recent donors are not alerted | 2 |
| 11:57 | Judges’ questions | Referral programme (an idea only, not shown on screen) | 4 |
| 13:10 | Judges’ questions | Phone-friendly website with WhatsApp alerts, no app download | 1 |

### Seen only on the live demo

The public site also has these parts, and the plan covers them:

- Hindi, phone-number sign-in by one-time code, and a donor profile (phases 1 and 2)
- Blood compatibility table and a 9-question eligibility check (phase 1)
- Blood bank directory, camp list with week and month filters, and camp alerts (phases 1 and 3)
- Organisation sign-in by email code, and forms to register a blood bank or camp (phase 3)
- FAQs, awareness stories, notifications, contact and legal pages (phase 3)
- A thalassemia and recurring-requests section, currently an empty link on the home page (phase 4)

## Corrections before real use

The demo is a strong prototype, but these points would cause harm or fail a review if copied as they are.

| In the pitch or demo | Problem | Build this instead |
| --- | --- | --- |
| Three-month gap for every donor | The [2020 rules](https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2018/UploadBloodBank/Guidelines_for_blood_bank-merged-with-GSR-166E-dated-11.03.2020.pdf) say 90 days for men and 120 days for women | Store sex and last donation date, and work out the next eligible date |
| Blood “in minutes” | Donated blood must be tested for infections before use | Promise fast contact; send urgent cases to stock first |
| One compatibility list for “whole blood” | The list shown applies to red cells; plasma and platelets follow different rules | Ask which component the doctor ordered; have a transfusion doctor approve each table |
| AB+ request alerts every group, O- included | It uses up scarce O- donors when others can help | Alert the same group first, and O- last |
| 7 units needed, but the counter stops at 3 donors | One donor normally gives one unit | Set the target from units needed, plus spare donors for no-shows |
| Paid referrals | A donor may not accept payment in cash or kind; badges, certificates and small gifts are allowed | Thank-you badges and certificates |
| 28 lakh donors on stage, 56 lakh on the home page | The two figures conflict, and no public access to those donors was found | Show only your own verified donor count |
| Government logos and the Prime Minister’s banner | They suggest official approval that the demo itself says it does not have | Leave them out until there is a written agreement |

The supply figures also need updating. The pitch says 11 million units are collected against a need of 16 million. A [November 2026 review](https://bharatnama.substack.com/p/160-why-do-10-of-districts-still) of official figures gives 14.6 million collected in 2024-25 against a stated need of 14.6 million. Critics say that need is out of date. The stronger argument is access: about 10% of districts still have no blood centre.

## Architecture and stack

One website, one background worker and one database are enough for the pilot. Avoid microservices.

```mermaid
flowchart TB
  family["Patient family<br/>Mobile website, no install"]
  staff["Blood centre staff<br/>Dashboard on phone or desktop"]
  donor["Donor<br/>WhatsApp, with SMS as backup"]
  subgraph platform["RaktKhoj platform"]
    api["Website and API<br/>Screens, sign-in, live status"]
    match["Matching engine<br/>Eligible, compatible, nearby"]
    worker["Message worker<br/>Alert waves, retries, replies"]
    db[("Database<br/>Donors, requests, consent, log")]
  end
  uhi["Government UHI gateway<br/>Stock from e-RaktKosh"]
  family -->|search, track| api
  staff -->|verify, confirm arrival| api
  api --> match --> worker
  worker <-->|alert, accept| donor
  api --> db
  match --> db
  worker --> db
  api <-->|signed stock search| uhi
```

Families and staff use the website, donors stay in WhatsApp, and stock comes from the government gateway.

| Part | Choice | Why |
| --- | --- | --- |
| Website and API | Next.js with TypeScript, installable as a web app | One codebase for all screens; matches the “no app” promise |
| Database | PostgreSQL with PostGIS, hosted in Mumbai | Fast “donors within 10 km” searches; data stays in India |
| Background jobs | A small Node.js worker using pg-boss | Alert waves need reliable timers; no extra queue server |
| Donor messages | WhatsApp Cloud API from Meta | Accept and Ignore buttons with instant replies |
| Backup messages | SMS through an Indian provider | Covers donors without WhatsApp; sender and templates must be registered under telecom rules |
| Maps | MapLibre or Mapbox | The demo’s request map uses Mapbox |
| Live updates | Server-sent events | Acceptances appear without a refresh |
| Languages | next-intl | English and Hindi first, then the pilot region’s language |
| Monitoring | Sentry and uptime alerts | A silent failure here can cost a life |

### Getting blood stock data

The [UHI blood bank service](https://docs.abdm.gov.in/docs/uhi/v1/services/blood-bank) is open to search apps, and e-RaktKosh is the registered source today.

- **Search by** GPS and radius, or state and district, with blood group and component.
- **Returns** bank name, type, units, address, map position, phone and email.
- **Cannot do** bookings. Some banks update in real time and others daily, so every result needs a “call to confirm” note.
- **Technical needs:** a public callback address, an Ed25519 signature on every call, and a 10 to 15 second wait for results.
- **Main hurdle:** the app must first complete Milestone 2 of the government’s health-record programme (HIE-CM), then sandbox testing and sign-off.

If approval is late, start with stock entered by partner blood centres, plus a directory with call buttons. An approved intermediary such as [Eka Care](https://developer.eka.care/api-sdk/uhi/blood-bank/get-blood-banks) also offers this search by API. Several student projects copy data from the e-RaktKosh website; do not depend on that without permission from C-DAC, which runs it.

## Data and matching rules

### Main tables

| Table | Key fields |
| --- | --- |
| users | phone (encrypted), language, role, verified time |
| donors | blood group and how it was confirmed, birth date, sex, weight band, approximate location, radius, contact choices, next eligible date, paused until |
| consents | user, purpose, wording version, given time, withdrawn time |
| blood\_centres | licence number, type, map position, phone, source, last verified |
| stock | centre, group, component, units, source, updated time |
| requests | patient group, component, units, hospital, needed by, status, verified by, expiry time |
| alerts | request, donor, wave, sent, delivered, reply, reply time |
| pledges | request, donor, blood centre, expected arrival, outcome |
| camps | organiser, blood centre, place, start, end, approval status |
| organisations and members | type, verification status, staff roles |
| reports and audit\_log | who reported or changed what, and when |

### Life of a request

1. **Draft:** the family enters group, component, hospital, units and time needed.
2. **Stock search:** nearby centres with stock are shown first.
3. **Verification:** hospital or blood centre staff confirm the request. In the pilot, a trained volunteer can phone the hospital instead.
4. **Alerting:** donors are contacted in waves.
5. **Pledged:** enough donors have accepted, so alerts stop.
6. **Fulfilled:** the blood centre records arrivals and donations.
7. **Closed:** the request is met, cancelled or expired, and contact sharing ends.

### Who gets alerted

A donor must pass every check:

- Compatible for the requested component
- Past the 90 or 120 day gap, aged 18 to 65 (first-time donors up to 60), and at least 45 kg
- Inside both the request radius and the donor’s own distance limit
- Opted in, not paused, and not alerted too often recently

Then rank by same blood group first, then distance, then past reliability. Hold O- donors until last unless the patient is O-.

### Alert waves

1. Wave 1 goes to about three donors for each unit still needed.
2. If too few accept in 5 minutes, widen the radius and alert the next group.
3. Stop as soon as pledges reach the units needed plus one or two spares.
4. Tell donors who reply late that the need is met, and thank them.
5. If all waves fail, show centres farther away and a helpline. Never end on an empty screen.

The wave size and 5-minute wait are starting values. Adjust them with pilot data.

### Main API routes

| Route | Purpose |
| --- | --- |
| POST /auth/otp and /auth/verify | Phone sign-in |
| GET /blood-centres/search | Stock by group, component, place and radius |
| POST /requests | Create a request |
| POST /requests/:id/verify | Staff confirmation |
| GET /requests/:id/live | Live acceptances |
| PUT /donors/me | Profile, radius, pause, consent |
| POST /webhooks/whatsapp | Donor replies and delivery status |
| POST /webhooks/uhi/on\_search | Stock results from the gateway |
| POST /pledges/:id/outcome | Arrived, donated, deferred or no-show |
| GET and POST /camps | List and submit camps |

## Build phases

Each phase ends with a test. Do not start the next phase until it passes. Weeks assume 3 to 4 people: one on screens, one on the server, one on WhatsApp and data, and one on partners and testing.

### Phase 0: Foundations (weeks 1 and 2)

- [ ] Agree name and ownership with the original creators, if you are a separate team
- [ ] Sign up one partner blood centre and one transfusion doctor as adviser
- [ ] Register for the government sandbox and start Milestone 2
- [ ] Start Meta business verification, with billing in rupees
- [ ] Set up code, database, test site and automatic checks
- [ ] Test the screens on paper with 5 families and 5 donors

**Exit test:** the partner has agreed in writing, and the adviser has approved the eligibility and compatibility rules.

### Phase 1: Find blood (weeks 3 to 5)

- [ ] Home page, blood group, location and hospital steps
- [ ] Results map, radius filters, and cards with Call, Directions and Share
- [ ] Stock from UHI, or the partner-entered fallback
- [ ] “Last updated” time and “call to confirm” on every result
- [ ] Compatibility table, eligibility check and Hindi

**Exit test:** a first-time user on a basic Android phone reaches a callable blood centre in under 60 seconds.

### Phase 2: Find donors (weeks 6 to 8)

- [ ] Phone sign-in, donor form, consent, pause and delete
- [ ] Patient details and automatic message, with listen, voice and photo options
- [ ] Request verification queue
- [ ] Matching engine and alert waves
- [ ] WhatsApp Accept and Ignore, eligibility questions, and contact exchange
- [ ] Live acceptance screen

**Exit test:** 50 test donors and 20 mock requests run with no wrong-group alert, no duplicate alert, and no contact shared before acceptance.

### Phase 3: Organisations (weeks 9 and 10)

- [ ] Organisation sign-in, staff roles, and blood bank registration with licence check
- [ ] Stock entry and donor arrival recording
- [ ] Camp submission, approval, listing and alerts
- [ ] Admin tools for reports, blocks and the audit log
- [ ] FAQs, privacy policy, terms, and accessibility fixes

**Exit test:** centre staff complete a full request without help.

### Phase 4: Pilot and growth (from week 11)

- [ ] Security review and a load test
- [ ] Two-week pilot in one district, with a team member on call
- [ ] Weekly review of failures with the blood centre
- [ ] Referral badges and the first extra features below

**Exit test:** at least 20 real verified requests handled, with no safety incident and the partner willing to continue.

### Testing that must not be skipped

- Automatic tests for every blood group and component pair, checked against the adviser’s signed table
- Date tests for the 90 and 120 day gaps
- Failure tests: UHI down, WhatsApp down, two donors accepting at once, message delivered twice
- Tests on slow mobile data, small screens and a screen reader

## Extra features that strengthen the project

Build the first five. They fix the pitch’s weakest points: trust, donor fatigue and repeat need. Effort is a rough guess for the same team.

| Rank | Feature | Why it matters | Effort |
| --- | --- | --- | --- |
| 1 | **Verified request badge.** Staff confirm against the hospital’s blood request slip | Fake donors and middlemen [target families who post publicly](https://assamblooddonor.org/resources/blood-donation-scams-india) | Medium |
| 2 | **Hidden phone numbers.** Calls go through a masked number that expires when the request closes | A [Friends2Support reviewer](https://play.google.com/store/apps/details?id=com.alen&hl=en_IN) reported late-night calls and a number listed without consent | Medium |
| 3 | **Blood Bridge for thalassemia.** A fixed group of 8 to 10 donors takes turns for one patient | These patients need blood every 15 to 20 days; [Blood Warriors](https://svpindia.org/investees/blood-warriors/) already runs this model and could be a partner | Medium |
| 4 | **Stock confidence label.** Fresh, Today, Old or Confirmed by phone, improved by “Did they have it?” feedback | Official counts can lag, and a wasted trip costs hours | Small |
| 5 | **Component choice.** Red cells, platelets, plasma or whole blood, plus the Bombay group | The official feed already supports these codes | Small |
| 6 | **Plan ahead.** Book donors days before a surgery or delivery | Turns panic into a schedule and leaves time for testing | Small |
| 7 | **“Your blood was used” message** | In a [trial of 20,365 donors](https://pubmed.ncbi.nlm.nih.gov/31837032), such texts raised later donations by 3.6%; the gain was in plasma donors, not whole-blood donors | Small |
| 8 | **Ask by WhatsApp or voice.** Speak the need in a local language; the bot fills the form and reads it back | Helps people who struggle with forms | Medium |
| 9 | **Read the request slip by photo.** AI suggests group, component and units; a person confirms | Faster and fewer typing mistakes | Medium |
| 10 | **Donor arrival tracking.** On the way, arrived, donated, plus automatic backup for no-shows | Shows how many donors really come | Small |
| 11 | **Shortage map and forecast** for centres and camp organisers | Puts camps where blood will run short | Large |
| 12 | **Rare donor link** to the national rare donor registry | Bombay group patients cannot use ordinary matching | Large; needs a partnership |
| 13 | **College and company donor clubs** with badges and leaderboards | Grows donors without cash rewards | Small |
| 14 | **UMANG or state health app version** | The team listed the project as “on UMANG”; it would bring wide reach | Large; needs approval |

**Best demo story:** a voice request in Hindi, a verified badge, donors alerted in waves, a masked call, and arrival recorded at the centre.

**Leave out:** selling or delivering blood, cash rewards, blockchain records, and any AI that decides medical eligibility.

## Safety, privacy and law

Have a lawyer and the transfusion adviser review this section before the pilot.

### Medical safety

- RaktKhoj connects people. The blood centre decides who may donate and what blood is given.
- Pre-screening asks only simple questions: last donation, age, weight, illness, medicines, recent surgery, tattoo, pregnancy or breastfeeding.
- Give the waiting time where the 2020 rules set one: 12 months after a tattoo, major surgery or delivery, and 6 months after a tooth extraction.
- Leave sexual history and infection questions to the centre’s private interview. Do not collect or store them.
- Every screen in the blood search shows the hospital and emergency numbers.

### Privacy

India’s data protection rules were notified in November 2025. The main duties on notice, consent, security and breach reporting [apply from May 2027](https://www.india-briefing.com/news/dpdp-rules-2025-india-data-protection-law-compliance-40769.html). Build for them now.

- Separate consent for matching, WhatsApp messages and sharing contact details
- Approximate donor location only; never show a donor’s home on the map
- Patient name and photo hidden from donors until they accept, and shared only with the family’s consent
- One-tap pause, stop and delete
- Patient details deleted soon after a request closes, except records the law requires
- Donors must be 18 or older; patients may be children, so a parent or guardian submits the request

### No payment for blood

The [National Blood Policy](https://cdn.who.int/media/docs/default-source/biologicals/blood-products/document-migration/indianationalbloodpolicy2007.pdf) prohibits buying and selling blood. Show “Never pay a donor” on every contact screen, with a report button and the 1930 cybercrime helpline.

### WhatsApp rules

- [Meta’s policy](https://whatsappbusiness.com/policy/) requires opt-in, and approved templates for messages the business starts.
- The policy lists “body parts or fluids” among prohibited goods. RaktKhoj sells nothing, but get Meta’s written view early.
- A new account may start chats with only [250 people in 24 hours](https://developers.facebook.com/docs/whatsapp/messaging-limits). At 30 donors a request, that is about 8 requests a day. Business verification raises it to 2,000 people.

## Costs, measures and risks

### Message cost

Alerting 30 donors costs about ₹4 to ₹31 per request, including 18% GST. The spread depends on how Meta classifies the message, so budget for the higher figure.

| Message type | Rate each, before GST | 30 donors, with GST | 1,000 requests, with GST |
| --- | --- | --- | --- |
| Utility | ₹0.115 | ₹4.07 | ₹4,071 |
| Marketing | ₹0.8631 | ₹30.55 | ₹30,554 |

Rates come from a [vendor guide dated October 2026](https://www.linkubit.com/guides/whatsapp-business-api-pricing-india); check Meta’s own rate card before budgeting. Hosting, maps, SMS and sign-in codes are extra and need quotes.

### Paying for it

Keep it free for families and donors. Realistic sources are company social-responsibility grants, hospital or state subscriptions for the staff dashboard, and health foundations.

### What to measure

| Measure | Pilot target |
| --- | --- |
| Time from verified request to first acceptance | Under 10 minutes for half of requests |
| Requests with enough donors pledged | 60% |
| Pledged donors who arrive | 60% |
| Stock results confirmed correct by phone | 80% |
| Donors who opt out after an alert | Under 2% |
| Wrong-group alerts, or contacts leaked | Zero |

The targets are proposals. Reset them after the first two weeks of real data.

### Main risks

| Risk | Response |
| --- | --- |
| Government approval is slow | Launch with partner-entered stock and the directory |
| Too few donors nearby | One district first; recruit through colleges and camps before opening requests |
| Fake requests or paid donors | Verification, reports, blocks, and no public phone numbers |
| WhatsApp suspends the account | SMS backup, and opt-in records kept as proof |
| Donors tire of alerts | Small waves, a monthly limit, and quiet hours unless critical |
| Someone relies on wrong stock | Update time and “call to confirm” on every result |

## Open questions

- Is this the original RaktKhoj team, or a separate project inspired by it?
- Is the goal a hackathon demo, a college project or a real public launch? A demo can use sample data and skip government sign-off.
- Which district and blood centre come first?
- How many people can work on it, and for how many hours a week?

## Sources and limits

**Read directly**

- [Pitch video](https://www.youtube.com/watch?v=okJqVvkQTQ8), transcript and screens from 7:15 to 13:46
- [RaktKhoj live demo](https://raktkhoj.vercel.app/), public pages only; nothing was submitted
- [UHI blood bank documentation](https://docs.abdm.gov.in/docs/uhi/v1/services/blood-bank)
- [Blood centre rules with the 2020 amendment](https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2018/UploadBloodBank/Guidelines_for_blood_bank-merged-with-GSR-166E-dated-11.03.2020.pdf)
- [National Blood Policy](https://cdn.who.int/media/docs/default-source/biologicals/blood-products/document-migration/indianationalbloodpolicy2007.pdf)
- [WhatsApp messaging limits](https://developers.facebook.com/docs/whatsapp/messaging-limits) and [policy](https://whatsappbusiness.com/policy/)
- [Supply and district figures](https://bharatnama.substack.com/p/160-why-do-10-of-districts-still), [scam patterns](https://assamblooddonor.org/resources/blood-donation-scams-india) and [WhatsApp rates](https://www.linkubit.com/guides/whatsapp-business-api-pricing-india), all secondary sources

**Seen only as search summaries, so check before quoting**

- The donor text-message trial, Blood Warriors details, the Friends2Support review and the May 2027 privacy date
- [Rare donor registry](https://www.drishtiias.com/daily-updates/daily-news-analysis/rare-donor-registry-integrated-with-e-rakt-kosh): its link with e-RaktKosh was announced in June 2025; whether it is live was not confirmed

**Not confirmed**

- The pitch’s claim that 12% of districts are over 100 km from a blood bank
- Compatibility rules for whole blood, plasma and platelets; these need the adviser’s signed table
