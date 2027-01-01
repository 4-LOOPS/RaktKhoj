# Rakt Radar

A website that helps a hospital find blood donors nearby. The hospital confirms a request, nearby blood centres are checked first, then a few suitable donors are asked at a time, and asking stops as soon as enough say yes. If too few answer, it asks farther away.

**Every person here is invented.** The hospitals and blood banks are real places in about 400 Indian cities, from OpenStreetMap, but their blood stock and phone numbers are samples. This is a demo, not a medical service. The blood centre decides who can donate and what a patient receives.

**Live demo:** <https://main.d2hrnj0vplm7sv.amplifyapp.com>

## Run it on your computer

You need Node.js 22.18 or later. In PowerShell, from this folder:

```powershell
npm --prefix backend install
npm --prefix backend/src ci
```

```powershell
npm --prefix web install
```

Start the backend and leave it open:

```powershell
npm --prefix backend run dev
```

In a second terminal, start the website:

```powershell
npm --prefix web run dev
```

Open <http://localhost:5173>. No AWS account is needed, and nothing is sent to anyone. Demo data is lost when the backend stops.

## Try the story

1. Press **Try the demo** and choose a city, then **Family**. Choose B−, 2 units and the first hospital.
2. As **Hospital**, press **Confirm and find blood**. No blood centre nearby has enough B−, so three donors within 5 km are asked, and one phone number fails.
3. As **Donors**, open two of them, press **Willing** and answer the short WhatsApp questions. More donors may be asked after 20 seconds. That is fine.
4. Wait. Three more donors are asked, now within 10 km. Do the same for one.
5. Asking stops at three: two units plus one spare donor.
6. As **Hospital**, mark a donor as **Donated**, then open the donor list. That donor is now resting. Open that donor's message again: about 2 minutes later it says the "you can give again" reminder was sent.

To see the other stories:

- **Blood in stock:** ask for O+ instead. After the hospital confirms, the nearest blood bank, about 3 km away, reports enough (sample stock), and no donor is disturbed. The hospital can press **Get it here** or **Ask donors instead**.
- **Rare blood:** ask for O+, then as **Hospital** press **Lab confirmed Bombay (Oh) blood group** before confirming. Only the two Bombay donors, 60 and 140 km away, are asked, both at once.
- **The proof:** on the demo's first page, open **Rakt Radar against calling everyone**.

**The cities:** 401 cities in all 34 states and union territories that have them: every city of over 1 lakh people that OpenStreetMap lists, plus every state capital. The website's city list has a search box and groups cities by state. Each city has every big hospital within 10 km of its first one (medical colleges, government, district and civil hospitals, multi-speciality hospitals and large chains), up to 40, and smaller cities fill up to 4 with other general hospitals. Each has up to 4 real blood banks; 19 small cities have none near, so there every request goes to donors. Everything is saved in [backend/src/places.json](backend/src/places.json) with OpenStreetMap IDs. The first 10 cities' first 6 hospitals were chosen by hand; the rest were picked by rules, so a few may be smaller than they sound. Clinics, eye, dental and maternity centres and nursing homes are left out, and so is any hospital the voice form could not tell apart by its name. They were fetched once, on 31 December 2026, so a place may since have moved or closed. Places © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The invented donors are placed around the city's first hospital, at the same distances in every city, so a hospital farther away finds fewer of them nearby. Staff can sign in at only the first 2 hospitals, so a team demo offers just those; the public demo offers all of them, with a search box when there are more than 9. The proof page still uses an invented city of 1,500 people.

## How it works

| Part | On AWS | On your computer |
| --- | --- | --- |
| Website (`web/`) | Amplify Hosting | Vite |
| Actions (`backend/src/service.mjs`) | API Gateway and Lambda | A small Node.js server |
| Records | DynamoDB | Memory |
| Ask, wait, check, repeat (`workflow.asl.json`) | Step Functions | A timer |
| "You can give again" reminder | EventBridge Scheduler | A timer |
| Staff sign-in | Amazon Cognito, checked by API Gateway | A practice page with no passwords |
| Messages | n8n and Telegram, optional Twilio WhatsApp Sandbox for team demos | Simulated phones |

**Who needs to sign in:** the public demo is open to everyone and uses only invented people. A demo that sends a real message is protected. Only signed-in staff of the right hospital can confirm or cancel its requests, record arrivals, or see donors. Families and donors never sign in. To try it on your computer, open <http://localhost:5173/#/team/local> and start a demo.

**The WhatsApp questions** run in a simulated chat on the website. A willing donor is asked for their blood group, weight, last donation and any blood illness, one question at a time. Their place is saved after that. Haemoglobin, platelets, WBC and an old donation certificate are optional. The weight and the illness answer are not saved, and a chosen certificate stays on the donor's phone.

**Automatic WhatsApp alerts** are off by default. Follow the [Twilio Sandbox setup](n8n/README.md#twilio-whatsapp-sandbox) to send opted-in team testers individual website response links and stand-down notices. The direct Meta integration remains disabled.

**Plan ahead:** a family can choose a treatment date 3 to 30 days away. Donors give at least 2 days before, and people whose rest ends in time can be asked too.

**Blood Bridge:** up to 10 donors take turns for one patient who needs blood regularly. The plan respects rest times and names a backup. If the whole group is out, an ordinary request asks others. Members with a turn soon are not used for emergencies.

**Joining as a donor:** works in every demo, with a made-up name and no phone number or address. In any demo, including the public one, a donor can also connect their own Telegram. If they are chosen, the message goes to their phone and only their chat can answer it. Donors can pause or delete themselves. Deleting removes their name and details everywhere in that demo.

**Blood centre stock:** when the hospital confirms an urgent request, blood centres within 25 km are checked first, for every group the patient can safely receive. Stock last updated more than 6 hours ago is marked "old, call to check" and never counts as enough. If a centre has enough, no donor is asked until the hospital chooses. Planned requests skip this. The stock in the demo is invented, and a real blood centre would have to report it.

**"You can give again" reminder:** after a donor gives blood, Rakt Radar plans one message, using EventBridge Scheduler, saying the date their rest ends. In real use it would come on that day; in the demo it comes 2 minutes after the donation. A donor who connected Telegram gets it there; the others see it on their page. Paused or deleted donors get nothing, and deleting yourself cancels it.

**Rare blood (Bombay, or Oh):** these patients can only be given Bombay blood, and an ordinary test can report it as O. So only the hospital can mark a request as Bombay, once its lab has confirmed it, and only before confirming. Then only Bombay donors are asked, all at once, as far as 300 km away. Bombay donors are never asked for anyone else. Donors who know they have it can say so when they join.

**The proof page:** 300 invented requests on an invented city of 1,500 donors, run two ways with the same people giving the same answers: Rakt Radar's waves, and calling every suitable donor within 50 km at once. It uses the real matching rules from [backend/src/domain.mjs](backend/src/domain.mjs), and the same settings always give the same result. You can change how many donors say yes and how many never answer. It also shows the cost: calling everyone finds enough sooner. The work is in [backend/src/simulate.mjs](backend/src/simulate.mjs).

**Results:** counted only from what happened in that demo, including requests found in stock.

**Speaking a request:** a family can say the request in Hindi, Hinglish or English. The browser turns the speech into text, and fixed rules in [web/src/heard.ts](web/src/heard.ts) pick out the details. Anything unclear is left empty, never guessed, and the family checks every detail before sending. The button is hidden in browsers without speech recognition.

**On weak internet:** after one visit, the website opens even with no connection, because [web/public/sw.js](web/public/sw.js) keeps its own files. It never keeps answers from the server, which can hold names. When the connection drops, a bar says so and shows when the page was last updated. Nothing waits to be sent later: a request sent hours late could ask donors for a need that has ended, so the form keeps what was typed and the person presses Send again. The website stops waiting after 20 seconds and lets people try again. Sending the same request twice from one form makes only one request. The site can be added to a phone's home screen. The whole story also works with only a keyboard.

The matching rules are in [backend/src/domain.mjs](backend/src/domain.mjs). DynamoDB transactions make sure that two people cannot take the last place, and that nobody is asked after the request stops.

## Test

```powershell
npm --prefix backend test
```

```powershell
npm --prefix web test
```

To run the backend tests on a real DynamoDB engine, start Docker, then:

```powershell
docker run -d --rm --name rakt-radar-test-db -p 127.0.0.1:8123:8000 amazon/dynamodb-local
```

```powershell
$env:DYNAMO_ENDPOINT = "http://127.0.0.1:8123"; npm --prefix backend test
```

```powershell
docker stop rakt-radar-test-db
```

GitHub also runs every test after each push. Open the **Actions** tab to see the result. It never publishes the website.

## Put it on AWS

This creates resources in your AWS account and can cost money. Set a budget alert first.

1. Put the backend online:

   ```powershell
   cd backend
   ```

   ```powershell
   sam build
   ```

   ```powershell
   sam deploy --guided --stack-name rakt-radar --region ap-southeast-2 --capabilities CAPABILITY_IAM
   ```

   If you see "The security token included in the request is invalid", run `aws login` and try again.

   Press Enter to accept the defaults. Answer **y** if asked about functions without authentication: the public demo has no sign-in. Set `WebUrl` to your website address, because staff return there after signing in.

   To try your local website with this live backend, put `VITE_API_URL=` and the `ApiUrl` in `web/.env.aws.local`, then run `npm --prefix web run dev -- --mode aws --port 5174` from the main folder.

2. Copy the `ApiUrl` it prints into a new file, `web/.env.production.local`:

   ```text
   VITE_API_URL=https://YOUR-API-URL
   VITE_SIGNIN_URL=https://YOUR-SIGN-IN-URL
   VITE_SIGNIN_CLIENT=YOUR-SIGN-IN-CLIENT
   ```

   Use the `SignInUrl` and `SignInClient` it prints for the last two. They are not secret.

3. Build the website:

   ```powershell
   cd ..
   ```

   ```powershell
   npm --prefix web run build
   ```

4. In the AWS console, open **Amplify**, create an app, choose **Deploy without Git**, and drag in the `web/dist` folder. To update the website later, build it again and drag the new folder into the same app.

5. Turn on the browser protections. First put your own backend and sign-in addresses in `web/headers.yml`, or the website cannot reach them:

   ```powershell
   aws amplify update-app --app-id YOUR-APP-ID --region ap-southeast-2 --custom-headers file://web/headers.yml
   ```

**To add a staff member,** open **Amazon Cognito** in the AWS console, Sydney region, and choose the user pool whose ID matches `StaffPoolId`. Create a user with their email address and let Cognito send the invitation. Then add the user to the group `city` or `lakeside`. Without a group, they can sign in but see nothing. Nobody can create their own account.

**The phone code:** at their next sign-in, each person scans a QR code with an authenticator app, such as Google Authenticator. After that, every sign-in needs their password and the app's 6-digit code. **If someone loses their phone,** check that it is really them, delete their user, then add them again.

**To remove a staff member,** disable the user there. A page they already have open can keep working for up to one hour.

**To send one real message** by Telegram, follow [n8n/README.md](n8n/README.md). Only a team demo sends to the team's chat. In the public demo, the only real messages go to a donor who connected their own Telegram. The same guide shows how the bot can ask the donor questions inside Telegram, and how teammates can connect their own Telegram to get their own message. We tested both with our real bot on 31 December 2026. If a request ends, the bot also tells connected donors that they are not needed.

**To remove the backend:** `sam delete --stack-name rakt-radar --region ap-southeast-2`. Delete the Amplify app in the console.

## Limits

- In a protected demo, only staff see donors' first names. Anyone with the link to a request can still see its blood group, hospital and progress, and each donor's blood group and rough distance.
- Red cells only.
- The blood centres and their stock are invented. Real stock would have to come from each centre, and the hospital still calls to confirm.
- A doctor must check the Bombay rule and its wording before real use.
- The proof page is a simulation with stated guesses, not a study of real donors. Each request is counted on its own, so the city's donors are never used up.
- The donors in a Blood Bridge group agree at once, because they are invented. A doctor must decide who suits a regular patient.
- The 2 days for testing and the haemoglobin warning below 12.5 g/dL are demo settings for a blood centre to check.
- Nobody outside the team has checked it yet. [docs/review](docs/review) has sheets to print for a blood bank doctor, a Hindi speaker and testers.
- The hospital, Blood Bridge and results pages are in English only. The other pages also have Hindi. A Hindi speaker still needs to check the wording.
- Speech can be misheard, and some browsers send the sound to their maker, such as Google, to turn it into text.
- Each demo's link works for about a day. Anyone with the link can use that demo.
- A doctor or blood centre has not reviewed the matching rules.

## Credits

Inspired by "Rakt Radar", a project idea from [WeMakeDevs Health Hacks](https://www.wemakedevs.org/aws/health), and by RaktKhoj, by Sanan Goyal and Gurjot Singh Ahluwalia. Uses React, Vite, the AWS SDK and the Anek Latin and Anek Devanagari fonts.

## More

- [One-page summary](docs/rakt-radar-summary.pdf), made from [docs/summary/index.html](docs/summary/index.html)
- [Demo script](docs/demo-script.md)
- [Original hackathon plan](docs/implementation-plan.md)
- [Longer pilot plan](docs/after-hackathon-plan.md)
- [Early screen designs](design/README.md)
