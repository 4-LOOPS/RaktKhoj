# Rakt Radar: Health Hacks implementation plan

> **Status, December 30, 2026:** building started today, by the team's choice. Under the event rules, a project begun before 8 AM IST on January 7 does not qualify, so this version cannot be entered in Health Hacks. All eight "must work" items below are built. The [website](https://main.d2hrnj0vplm7sv.amplifyapp.com) and backend are live on AWS in Sydney, because this account cannot use Mumbai. See the [README](../README.md).

Updated December 30, 2026 for [Health Hacks](https://www.wemakedevs.org/aws/health), January 7 to 10, 2027.

## Summary

Build one thing that works: **a hospital confirms a blood request, the app asks suitable donors nearby in small waves, and it stops asking as soon as enough people say yes.** It runs on AWS, uses sample data only, and is shown in a video of under three minutes.

**Decision:** we are building [Rakt Radar](https://www.wemakedevs.org/aws/health#ideas), one of the organisers' six project ideas. It is a suggested idea, not a separate track: it competes for the main prizes under the same five criteria. "Rakt Radar" is our working title.

| The organisers' brief | How we meet it |
| --- | --- |
| A hospital needs two units of B negative tonight | This exact case is the demo story |
| Find willing donors nearby | Only donors who agreed to alerts, within 5 km first |
| Ask them in order | Best matches first, in small ranked waves |
| Stop once enough people say yes | A stop rule that holds even when two people accept at once |
| **Hard part:** someone who donated last month cannot donate yet | Automatic rest periods, updated by hospital staff |
| **Hard part:** an old phone number may never answer | Failed and unanswered alerts lower or pause a donor |
| Suggested AWS: Amplify, Lambda, DynamoDB, SNS | We use all four, plus API Gateway and Step Functions |

Other teams may pick the same idea, so solving the hard part well is how this project stands out.

The earlier 12-week plan needed government approval, a partner blood centre and WhatsApp verification. None of that fits in four days. It is kept in the [after-hackathon plan](after-hackathon-plan.md).

### Three things to settle before January 7

1. **Build from the Rakt Radar brief, not from RaktKhoj.** RaktKhoj is an existing project by Sanan Goyal and Gurjot Singh Ahluwalia that already won a pitch. The rules disqualify a team for copying someone else's work. Do not use its name, logo, text or screens, and credit it as inspiration. If anyone on the team worked on RaktKhoj, ask the organisers before entering, because old projects do not count.
2. **Start a new repository after 8 AM IST on January 7.** The rules disqualify a repository whose history does not match the event dates. This one has commits from December 30, including HTML screens.
3. **Verify every member's student status before the event.** Prizes allow this before or after submission, but the fast-track rules say it must be done *before* the hackathon.

Email contact@wemakedevs.org now with this question: "We are building your Rakt Radar idea. We made a written plan and screen mock-ups before the event, partly inspired by an existing project called RaktKhoj. May we rebuild those screens from scratch in a new repository after the start?" The rules allow planning but do not mention mock-ups.

## What the hackathon requires

| Requirement | What we do |
| --- | --- |
| University students in India, 18 or older | Every member checks this for themselves |
| Team of 1 to 4; one team per person; one submission per team | Agree the final team before January 7 |
| Every member registers with their own account | Each person registers for the tour and checks in |
| AWS Builder Center profile with verified enrolment | Verify early; also add a photo and bio, which the organisers ask for |
| Health and wellbeing theme | Finding a blood donor in time, an example given in the brief |
| New project, started after the clock starts | New repository, no old code, regular commits |
| Must use AWS, and **the video must show it** | Show the live AWS workflow and database on screen |
| Sample data, never real medical records | Invented donors, patients and hospitals, labelled "Sample data" |
| Not presented as a replacement for a doctor | Every flow says that the blood centre decides who can donate |
| Other people's work credited and properly licensed | Credits section in the README |
| AI coding tools listed | List every tool used in the writeup |
| Public repository, YouTube video under 3 minutes, short writeup | Final checklist below |
| Form closes at midnight IST on Sunday, January 10 | Submit by **6 PM** |

### How each judging criterion is met

The site lists five criteria and gives no weights.

| Criterion | What the judges ask | Our answer |
| --- | --- | --- |
| Idea and impact | Who is it for, what gets better, would they keep using it? | A hospital desk that needs two units of B negative tonight, and donors who are not asked needlessly |
| Built on AWS | Is it built with AWS services or open-source tools? | AWS runs the waves, the stop rule and the messages |
| Design and usability | Would a stranger know what to do? | One question per screen, and a "Try the demo" button with no sign-up |
| Execution | Does it work? "One feature that runs beats five that almost do" | One complete flow, tested end to end |
| Demo video | What it does, who it is for, where AWS fits | Scripted below; anything not in the video does not count |

## Scope

### Must work

1. **Ask:** choose blood group, units, hospital and time needed. The demo covers red cells only.
2. **Confirm:** hospital staff approve the request. No donor is contacted before this.
3. **Match:** choose suitable donors and show why others were skipped.
4. **Alert in waves:** ask a few donors, wait, then widen the distance if too few accept.
5. **Reply:** a donor opens a link, answers one donation-date question, and says yes or no.
6. **Stop:** when enough have accepted, stop asking and tell late donors they are not needed.
7. **Follow live:** the request screen shows who is coming and what happens next.
8. **Record arrival:** staff mark a donor as donated, and the app rests that donor automatically.

### Add only if all eight work by Saturday noon

Do these in order:

1. Hindi for the donor page
2. One Firedrill test, fix and retest (optional side track)
3. Speaking a request in Hindi or Hinglish with Amazon Transcribe, with a read-back before saving

### Not in the hackathon

WhatsApp, the government stock feed, blood camps, organisation sign-up, masked calls, slip photos, forecasts, badges, and platelets or plasma. In the video, mention at most one as a next step.

## The hard part: an honest donor list

Give this the most care, and show it in the video.

| Problem | Rule | What the user sees |
| --- | --- | --- |
| Donated recently | Rest for 90 days (men) or 120 days (women) after the last donation | "Resting until March 14" |
| Donated somewhere else | Ask for the last donation date before accepting a yes, then update the record | "Thank you. You can donate again from..." |
| Donated through this app | Staff mark "donated", which starts the rest period | Donor leaves the matching list at once |
| Number does not work | A failed delivery pauses the donor until the number is confirmed | "Number not working" |
| Never replies | Two missed alerts lower the rank; three pause the donor | "Not confirmed lately" |
| Asked too often | At most one open request at a time, and a gap between alerts | "Asked recently" |

The missed-alert limits are starting values, not medical rules. The rest periods come from the [2020 blood centre rules](https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2018/UploadBloodBank/Guidelines_for_blood_bank-merged-with-GSR-166E-dated-11.03.2020.pdf).

A donor must also be 18 to 65 (first-time donors up to 60), weigh at least 45 kg, have agreed to alerts, and be within range. Rank by same blood group, then recent replies, then distance. Use O- donors last unless the patient is O-.

**Red cell matches**

| Patient | Donors who can be asked |
| --- | --- |
| O- | O- |
| O+ | O+, O- |
| A- | A-, O- |
| A+ | A+, A-, O+, O- |
| B- | B-, O- |
| B+ | B+, B-, O+, O- |
| AB- | AB-, A-, B-, O- |
| AB+ | All groups |

This table chooses whom to ask. The blood centre tests the blood and decides what the patient receives.

## AWS design

```mermaid
flowchart LR
  family["Family<br/>phone web page"] --> web["Amplify Hosting<br/>React website"]
  staff["Hospital staff<br/>web page"] --> web
  donor["Donor<br/>link on phone"] --> web
  web --> api["API Gateway"]
  api --> fn["Lambda<br/>requests, replies, staff"]
  fn <--> db[("DynamoDB<br/>donors, requests, alerts")]
  fn -->|staff confirm| sf["Step Functions<br/>alert waves"]
  sf --> match["Lambda<br/>choose next donors"]
  match <--> db
  match --> sns["SNS<br/>message to phone"]
  sns --> donor
```

| Service | Job | Why it fits |
| --- | --- | --- |
| Amplify Hosting | React and TypeScript website | A public link to share |
| API Gateway and Lambda | All server actions | No server to manage |
| DynamoDB | Donors, requests, alerts and replies | A conditional write prevents too many acceptances |
| Step Functions | Send, wait, check, widen or stop | Its live graph shows AWS doing the work in the video |
| SNS | A real message to a team phone | Shows the alert reaching a donor |
| SAM | One file defines the backend | An AWS open-source tool; easy to redeploy |

Use the Mumbai region. Do not add a database server, map service or container. The distance rings can be drawn directly on the page.

### Wave rules

1. Donors needed = units + 1 spare. Two units means three acceptances.
2. Each wave asks about three donors for every acceptance still missing.
3. Wait 5 minutes, then check. If short, widen the distance: 5, 10, 25, then 50 km.
4. Stop when the target is reached, the request is cancelled, or no donors remain.
5. If nobody remains, show the hospital number and next steps, never an empty screen.

Demo mode waits 20 seconds instead of 5 minutes. Say so on screen and in the video.

**Two people accept the last place at once:** one DynamoDB transaction adds the pledge only if the request is still open, the count is below target, and this donor has not already replied. The other donor sees "Enough donors have said yes. Thank you."

### Data

One table is enough. Every record belongs to a demo run, so judges and testers cannot disturb each other.

| Record | Main fields |
| --- | --- |
| Donor | first name, group, sex, birth year, weight check, rough position, last donation, rest until, missed alerts, status |
| Request | group, units, hospital, needed by, status, target, accepted count, current distance |
| Alert | request, donor, wave, sent time, reply, secret link code |
| Event | time and plain-language description, for the live timeline |

Request status: `waiting for hospital` → `asking donors` → `enough donors` → `closed`, or `cancelled` / `no donors left`.

### API

| Route | Purpose |
| --- | --- |
| `POST /demo` | Create a private demo run with about 60 sample donors |
| `POST /requests` | Create a request |
| `POST /requests/{id}/confirm` | Staff confirm it, which starts the waves |
| `POST /requests/{id}/cancel` | Cancel it and stop alerts |
| `GET /requests/{id}` | Live status; the page checks every 2 seconds |
| `GET /alerts/{code}` | What the donor sees |
| `POST /alerts/{code}/reply` | Yes or no, with last donation date |
| `POST /requests/{id}/arrivals` | Staff record a donation or no-show |

### Messages, cost and safety limits

- A new AWS account can text only [verified numbers, up to 10](https://docs.aws.amazon.com/sns/latest/dg/sns-sms-sandbox.html). Text team phones only. Other sample donors reply in an on-screen inbox, clearly labelled as simulated.
- Test one SMS to an Indian number before January 7. If it does not arrive, use an SNS email instead.
- The public demo never sends real messages. Only the team's private run can.
- Step Functions includes [4,000 free steps a month](https://aws.amazon.com/step-functions/pricing/). At roughly 20 steps a request, that is about 200 runs.
- Set an AWS budget alert, limit API traffic, and keep keys out of the repository.
- For a real launch, staff would need proper sign-in. The demo uses a labelled sample staff role; say so in the writeup.

### Screens

Rebuild these from scratch. Do not paste HTML or CSS from [`design/`](../design/README.md).

| Screen | Purpose |
| --- | --- |
| Start | "Try the demo", then choose Family, Hospital or Donor |
| Request | Group, units, hospital, time |
| Hospital desk | Confirm a request, record arrivals |
| Donor list | Who is ready, who is resting, and why |
| Live request | Accepted count, distance rings, timeline |
| Donor reply | Need, distance, yes or no, donation date, next steps |

Every contact screen says "Never pay a donor." Donor positions are approximate, and only a first name is shown after a yes.

## Before January 7

Learning, planning and practice are allowed. Project code is not.

- [ ] Agree the team, and pick a final name if you want one more distinctive than Rakt Radar
- [ ] Email the organisers about the mock-ups
- [ ] Every member: register, check in, verify student status, add profile photo and bio
- [ ] Join the WeMakeDevs Discord
- [ ] Open the AWS account, claim credits, set a budget alert and secure the main login
- [ ] Practise with throwaway samples: a SAM deployment, a Step Functions wait and an SNS message
- [ ] Install Node.js 22 or later, AWS CLI and SAM CLI
- [ ] Agree the rules, data fields and API above
- [ ] Optional: ask a doctor or blood centre worker to check the matching rules

Do not create the project repository, write project code or generate the sample data yet.

## Four-day schedule

All times are IST. The lanes assume four people. A smaller team should drop the extras, not the tests.

| Lane | Owns |
| --- | --- |
| A | AWS setup, API, database |
| B | Matching, waves, stop rule, tests |
| C | Family and live request screens |
| D | Donor and hospital screens, sample data, video, writeup |

### Thursday, January 7: one thin path

- [ ] After 8 AM: create the public repository, add a licence, make the first commit
- [ ] Deploy an empty website and API to AWS
- [ ] Add sample donors, matching rules and their tests
- [ ] Create a request and confirm it

**Done when:** on the public link, a confirmed request shows the correct first group of donors.

### Friday, January 8: the full loop

- [ ] Step Functions waves, replies and the stop rule
- [ ] Donor reply page and live request screen
- [ ] Send one real message to a team phone

**Done when:** a request goes from "waiting" to "enough donors" on the public link with no manual database changes.

### Saturday, January 9: make it reliable

- [ ] Morning: donor rest periods, dead numbers, arrivals and skip reasons
- [ ] Noon: decide on extras. If any must-work item fails, build no extras
- [ ] Afternoon: ask three people outside the team to use it without help, and fix what stops them
- [ ] Optional: first Firedrill test, fix, and second test
- [ ] 8 PM: stop adding features. Record a rough video

**Done when:** three people finish the flow without help, and all tests below pass.

### Sunday, January 10: show it and submit

- [ ] 9 AM: fix serious bugs only
- [ ] 11 AM: record the final video
- [ ] 2 PM: upload to YouTube and finish the README and writeup
- [ ] 4 PM: run the submission checklist
- [ ] **6 PM: submit.** The remaining six hours are for emergencies only

Commit small pieces throughout, so the history shows real work during the event.

### If time runs short, cut in this order

1. Extras
2. Distance rings; use a simple list
3. Real SMS; use SNS email
4. Arrival screen; keep the rest-period rule

Never cut hospital confirmation, the waves, the stop rule or the donor skip reasons.

## Tests

- [ ] All 64 patient and donor blood group pairs
- [ ] The day before, of and after the 90 and 120 day limits
- [ ] Two donors accept the last place at the same moment: only one is counted
- [ ] The same reply sent twice is counted once
- [ ] No alert before hospital confirmation, or after stopping or cancelling
- [ ] A failed number pauses that donor
- [ ] No donors left shows a useful next step
- [ ] Two demo runs do not affect each other
- [ ] The flow works on a small phone, on slow data and with a keyboard

## Demo video

Aim for 2 minutes 45 seconds. There is no live demo, so the video is what the judges see.

| Time | Show | Say |
| --- | --- | --- |
| 0:00 to 0:20 | One person's problem | A hospital needs two units of B negative tonight, and the family is calling strangers |
| 0:20 to 0:45 | Request, then hospital confirmation | Nobody is contacted until the hospital confirms |
| 0:45 to 1:10 | Donor list with skip reasons | This donor gave last month; this number does not work |
| 1:10 to 1:50 | Real phone message, replies, second wave | Ask a few, wait, then widen the distance |
| 1:50 to 2:05 | Third yes, and a late donor being thanked | The app stops the moment enough people agree |
| 2:05 to 2:30 | Step Functions graph and DynamoDB record | Where AWS fits, and how it prevents too many acceptances |
| 2:30 to 2:45 | Donation recorded; donor now resting | The list stays honest for the next family |

Say that the data is sample data, the waiting time is shortened and the blood centre makes the medical decision. Do not say "blood in minutes": donated blood must be tested first.

## Firedrill side track (optional)

It is judged separately and does not affect the main score. It offers $1,000 in cash prizes and a call with the Firedrill team for the top team.

1. Create one team workspace and claim the event credits through the [organisers' link](https://app.firedrill.run/redeem/WEMAKEDEVS-JAN27).
2. Start with two or three AI users on a phone screen. Ask: "Can someone in a hurry request blood and see when enough donors are coming?"
3. Save the replay of a real problem, fix it, and run the same test again.
4. Add the shared results link to the submission. Check it shows sample data only.

Report the exact result, such as "2 of 3 AI users finished". Do not describe AI users as real people.

## Submission checklist

**Repository**

- [ ] Public, with a first commit after 8 AM IST on January 7
- [ ] README covers the problem, live link, screenshots, setup, AWS diagram and tests
- [ ] Credits, licences, inspiration and AI tools listed
- [ ] No keys, phone numbers or real people's data

**Video**

- [ ] Under 3 minutes, on YouTube, public or unlisted
- [ ] Shows the working app **and** AWS
- [ ] Opens in a signed-out browser

**Writeup**

- [ ] The problem and who it is for
- [ ] What was built during the event, and the hard part
- [ ] Where AWS fits
- [ ] Known limits: sample donors, simulated replies, sample staff role
- [ ] AI tools used

**Form**

- [ ] One submission for the team, on the Health Hacks form
- [ ] Links tested in a signed-out browser
- [ ] Every member's registration details correct and student status verified
- [ ] Confirmation saved

## Main risks

| Risk | Response |
| --- | --- |
| Seen as a copy of RaktKhoj or an old project | Follow the Rakt Radar brief; new repository, screens and code; clear credit |
| Many teams build Rakt Radar | Lead with the honest donor list and the stop rule |
| SMS does not reach Indian phones | Test early; SNS email as backup |
| AWS setup takes too long | Practise before the event; deploy on day one |
| Too many features | Saturday noon decision and 8 PM feature stop |
| Video left too late | Rough version on Saturday night |
| Judges read it as medical advice | Blood centre decides; no health claims |

## Prizes, for reference

- $1,000 in AWS credits for each of the top 10 teams
- Up to 10 fast-track interviews at Amazon, for students graduating in 2027 or 2028. These are decided separately from prizes and are not guaranteed
- A certificate for everyone who submits

## Open questions

- Did anyone on the team work on RaktKhoj? If so, ask the organisers before entering.
- Keep Rakt Radar as the final name, or pick a more distinctive one?
- How many people are on the team, and is each one an eligible student?
- Does anyone already have an AWS account with credits left?

## Sources

Read on December 30, 2026:

- [Health Hacks overview and FAQ](https://www.wemakedevs.org/aws/health), [rules](https://www.wemakedevs.org/aws/health/rules) (last updated December 16, 2026) and [resources](https://www.wemakedevs.org/aws/health/resources)
- [Firedrill hackathon guide](https://firedrill.run/hacker-docs)
- [SNS text message limits](https://docs.aws.amazon.com/sns/latest/dg/sns-sms-sandbox.html) and [Step Functions pricing](https://aws.amazon.com/step-functions/pricing/)

Carried over from the earlier plan and not checked again: donor eligibility rules and RaktKhoj's background. SMS delivery to Indian numbers is untested. The submission form was not visible, so check it for extra fields when it opens.
