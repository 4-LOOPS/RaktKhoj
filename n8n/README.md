# Real messages with n8n

Rakt Radar on AWS chooses the donor and calls n8n. n8n sends one message by Telegram or WhatsApp. The person answers inside Telegram, or taps the link and answers on the website.

Only a team demo sends to the chat or number you put in the workflow. In any demo, including the public one, a donor who joined and connected their own Telegram gets their own message. Everyone else stays simulated. **Never put these in a chat, an email or GitHub:** the Telegram token, the WhatsApp token, or the file `backend/.env.deploy`.

## Telegram

1. **Make a bot.** In Telegram, open **@BotFather**, send `/newbot` and follow the steps. Keep the token private.
2. **Start a chat with your new bot** and press **Start**. A bot cannot message you until you do this.
3. **Find your chat ID.** Send any message to **@userinfobot** in Telegram. It replies with your ID, which is a number.
4. **Import the workflow.** In n8n, create a new workflow, open the **⋯** menu, choose **Import from file** and pick `rakt-radar-messages.json`.
5. **Set the webhook key.** Open **Message from Rakt Radar**. Under **Credential for Header Auth**, create a credential:
   - Name: `x-rakt-key`
   - Value: the `N8N_KEY` from `backend/.env.deploy`
6. **Set up Telegram.** Open **Send by Telegram**. Create a Telegram credential with your bot token, and replace `PUT_YOUR_CHAT_ID_HERE` in **Chat ID** with your chat ID. Keep the quotes and the rest of the line.
7. **Turn the workflow on** with **Publish** (called **Active** in older versions).
8. **Copy the Production URL** from **Message from Rakt Radar** into `backend/.env.deploy`, after `N8N_URL=`.
9. **Deploy.** From the main folder:

   ```powershell
   node backend/deploy.mjs
   ```

10. **Test.** Open `https://main.d2hrnj0vplm7sv.amplifyapp.com/#/team/YOUR_TEAM_KEY`, using the `TEAM_KEY` from the same file. Start a demo, ask for B− and confirm as the hospital. The message arrives on your phone.

## Questions inside Telegram

After **Willing**, the bot asks the short questions in the chat: blood group, weight, last donation and any blood illness, then the optional ones. Rakt Radar decides each question. n8n only passes messages on.

**Before you start:** the backend must be deployed with this version, and the Telegram steps above must already work.

1. **Import the second workflow.** In n8n, create a new workflow, open the **⋯** menu, choose **Import from file** and pick `rakt-radar-questions.json`.
2. **Leave Private chats only as it is.** It lets in private chats and ignores groups. Rakt Radar then checks who may answer. Leave **Restrict to Chat IDs** in **Reply in Telegram** unused: in this version of the step it also blocks button taps.
3. **Choose the Telegram credential** you already have in every Telegram step: **Reply in Telegram**, **Stop the button spinning** and the six **Send** steps.
4. **Choose the Header Auth credential** you already have (`x-rakt-key`) in **Ask Rakt Radar**.
5. **Publish** this workflow.
6. **Add two buttons to the first message.** In the first workflow, open **Send by Telegram** and add two button rows. For each, add the **Callback Data** field and set it as an expression:

   | Button text | Callback Data |
   | --- | --- |
   | `Willing / हाँ, मैं तैयार हूँ` | `{{ $json.body.willing }}` |
   | `Not this time / इस बार नहीं` | `{{ $json.body.notNow }}` |

   Keep the website button, then publish again.

Telegram allows one trigger for each bot, so do not use this bot in another n8n trigger.

## Each teammate gets their own message

In any demo, someone joins on the website, presses **Connect Telegram** and presses **Start** in the bot. If Rakt Radar chooses them, the message goes to their phone, and only their chat can answer it. This worked with our real bot on 31 December 2026.

**Before you start:** the steps above must work.

1. Add your bot's username, without @, to `backend/.env.deploy`:

   ```text
   TELEGRAM_BOT=your_bot_name
   ```

2. Deploy the backend and the website.
3. **If you set up n8n before this feature,** change two fields and publish both workflows:

   | Workflow and step | Field | New value, as an expression |
   | --- | --- | --- |
   | Send a donor message, **Send by Telegram** | **Chat ID** | `{{ $json.body.chat \|\| 'YOUR_CHAT_ID' }}` |
   | Questions in Telegram, **Only my chat** | first field | `{{ ($json.callback_query?.message ?? $json.message)?.chat?.type }}` |

   In **Only my chat**, also change the last field from your chat ID to `private`.
4. **Test.** Start a team demo and send its page to your teammate, **not** the link with the team key. They choose **Become a donor**, with a made-up name, **B−** and **About 2 km**, then connect. Now ask for B− blood and confirm as the hospital.

**Tell donors when they are not needed.** If a request is cancelled or finished, or enough people said yes, the bot tells connected donors not to come or that they need not answer.

1. In n8n, create a new workflow, open the **⋯** menu, choose **Import from file** and pick `rakt-radar-notice.json`.
2. In **Notice from Rakt Radar**, choose the Header Auth credential you already have (`x-rakt-key`).
3. In **Send the notice**, choose the Telegram credential you already have.
4. **Publish.** There is nothing to copy: Rakt Radar uses your first address with `-notice` at the end.

If this workflow is off, everything else still works, and the request's history says who could not be told. A cancelled request gave "Please do not come" with our real bot on 31 December 2026.

- Once anyone has connected, your own chat gets a message only if you joined and connected too.
- To stop, a teammate sends `/stop` to the bot, presses **Disconnect Telegram**, or deletes themselves.
- Rakt Radar saves the chat number with the demo, for about 24 hours.
- Each new demo needs a new connection.

**Privacy:** answers typed or tapped here pass through Telegram and n8n. The workflow tells n8n not to save them, and Rakt Radar does not keep the weight or the illness answer. A typed weight, date or test result stays in the Telegram chat until the person deletes it. Use this only with your own team.

## Web Push with Telegram backup

The role-based Donor dashboard supports one active browser per profile in the existing 24-hour city workspace. Demo Mode is unchanged. After staff confirmation and the stock check, the existing Step Functions wave asks matched donors. Lambda sends encrypted Web Push first. The existing authenticated **Rakt Radar: send a donor message** workflow handles Telegram when push is off, unavailable or rejected. Only a linked donor chat gets that backup. Keep the Telegram reply and notice workflows published too. There is no new webhook to import and no push signing key or device URL goes to n8n.

Use the existing HTTPS website address, Telegram bot and n8n settings in the private deployment file. Run `npm --prefix backend/src ci` for local dependencies. Deploy the backend with `node backend/deploy.mjs` and publish the production web build including `sw.js`, the manifest and both PNGs. Each deployment shares the VAPID signing pair in the existing DynamoDB table under `SYSTEM#PUSH` / `VAPID`. Restrict table and backup access. Changing or deleting that row requires browsers to resubscribe.

To test, register a B− donor in Delhi, connect their Telegram chat and select **Enable alerts**. In Safari on iPhone or iPad, first add the app to the Home Screen and open the donor dashboard there. In the same city, create a sample B− request at the first hospital and confirm it as authorized staff. Tap the notification to open the existing private response flow. Turn off alerts and repeat with a fresh eligible donor to check Telegram. Local development simulates messages by default. To test real browser push locally, set `LOCAL_PUSH_SUBJECT` to a valid contact URI such as `mailto:admin@example.org` using your own address before starting the backend. Local signing keys reset on restart.

Push acceptance does not confirm device delivery. An accepted push suppresses the Telegram copy. Network timeouts can result in both channels arriving. Pending notifications expire after at most 60 seconds. A cancellation or stand-down uses the same notification tag. Turning off alerts removes the server mapping for that profile. The browser permission remains under the device owner's control.

### Check a single device without creating a request

Open the [Donor dashboard](https://main.d2hrnj0vplm7sv.amplifyapp.com/#/choose/donor) in a regular Chrome tab on Android. Choose a city and open or create a sample donor profile. In **Donor alerts**, select **Enable alerts**, allow notifications, then select **Send test alert**. Leave the page open to see the confirmation. This private test uses the deployed API and browser push service. It never calls n8n, starts matching or contacts another donor.

**Test accepted** means the push provider accepted the message. **Test alert received on this device** means the service worker successfully requested display. Check the Android notification shade to confirm visibility. If necessary, check both Chrome's site permission and Android's notification permission for Chrome. Wait one minute between tests. Use **Turn off alerts** if you only wanted to test.

## Twilio WhatsApp Sandbox

**Check your account before enabling alerts.** The [Twilio WhatsApp trial](https://www.twilio.com/docs/usage/trials/try-out-whatsapp) that requires a Twilio-provided `ContentSid` rejects this workflow's custom `Body` and `ValidityPeriod`. Joining the sandbox does not remove that restriction. Use the Twilio console for a sample delivery check only. Leave `TWILIO_SANDBOX_DONORS` empty until the account supports both fields. A sample template cannot verify a donor alert or its response link.

This is an optional delivery path in [rakt-radar-messages.json](rakt-radar-messages.json). It uses the existing hospital approval, stock check, donor selection and website chat. Only mapped testers in a **team demo** receive WhatsApp alerts. A connected Telegram donor still gets Telegram. When there are mapped donors in the run, the generic team notification is suppressed. The public demo and local development server never send WhatsApp messages.

### One-time setup

1. Activate the [Twilio Sandbox](https://www.twilio.com/docs/whatsapp/sandbox). Each consenting tester must text the sandbox's displayed `join …` phrase from their WhatsApp number. Verify trial recipients in Twilio if required. Have everyone send a fresh inbound message before testing. The join expires after three days and custom text requires an open 24-hour customer service window. This workflow deliberately does not repurpose Twilio's unrelated templates.
2. In the existing n8n workflow, copy the four nodes starting at **Sandbox alert from Rakt Radar** from the updated export. Keep the four nodes connected only to one another. For a new installation, import the entire file. Keep the original Telegram path and leave **Send by WhatsApp** (Meta) disabled.
3. Set the new webhook's **Header Auth** credential to the existing `x-rakt-key` credential. The production route must be the original `N8N_URL` with `-twilio` appended. Keep `N8N_URL` itself ending in `/rakt-radar`.
4. In **Twilio WhatsApp Sandbox**, replace `PUT_YOUR_ACCOUNT_SID_HERE` in the URL with the Twilio account SID. Select an n8n HTTP Basic Auth credential with that SID as username and the Auth Token as password. Confirm **From** matches the sandbox number in Twilio, including the `whatsapp:+` prefix. Keep the token in n8n credentials only.
5. In a private n8n project, set the variable `RAKT_SANDBOX_PHONES` to a JSON string mapping each role to one distinct opted-in number in E.164 format. Replace the fictional values below. If your n8n plan lacks variables, use a private, access-controlled copy of **Resolve sandbox recipient** and replace the entire `JSON.parse(...)` expression with the object below. Never share that modified export. Disable saving successful and failed execution data and progress for this workflow. Phone numbers and private answer links appear in execution data.

   ```json
   {"d01":"+15555550100","d02":"+15555550101"}
   ```

6. Publish the workflow. In the private `backend/.env.deploy` file, set `TWILIO_SANDBOX_DONORS=d01:d02` using only the matching IDs. Deploy with `node backend/deploy.mjs` from the repository root. The existing workflow URL, key and HTTPS website address are required. Keep these settings out of source control.

### Test a request

Open a team demo using the team link above. Choose Delhi, B negative, two units and the first hospital. Confirm at the hospital desk. The selected testers playing Asha (`d01`) and Ravi (`d02`) should each get their own link. Meera (`d03`) remains simulated unless explicitly mapped. The tester answers on the website, not in WhatsApp. Cancelling the request also sends a stand-down notice to mapped donors still booked or waiting.

For a donor who registered in a team demo, use `RUN~DONOR` in both maps instead of a seeded role. These are the first two parts of their private `#/me/RUN~DONOR~SECRET` link. **Never copy the secret.** Joined IDs apply only to that run. Seeded roles apply across team demos, so do not reassign a role while a request is open. Remove a tester's mapping immediately if they opt out.

The [Twilio Messages API](https://www.twilio.com/docs/messaging/api/message-resource) can queue a message before delivery. The sandbox sends at most one every three seconds. Keep test batches small. The workflow limits queue lifetime to 60 seconds and acknowledges only accepted API responses. Check Twilio messaging logs for final delivery and window errors. A webhook refusal or missing acknowledgement uses the existing failed-message handling without marking the donor's phone bad. There is no automatic cross-channel resend.

To switch off, clear `TWILIO_SANDBOX_DONORS` and redeploy. Remove the private number map in n8n. Run `node --test backend/test/twilio.test.mjs` for a local check with no external messages.

## WhatsApp via Meta

WhatsApp only lets a business start a chat with a message template that Meta has approved.

1. Create a business app with WhatsApp at [developers.facebook.com](https://developers.facebook.com/). Meta gives you a test number, and you add your own phone as an allowed recipient.
2. In WhatsApp Manager, create a template named `rakt_radar_request`, language **English**, category **Utility**, with this text:

   ```text
   Hello {{1}}. {{2}} blood is needed about {{3}} km away at {{4}}, by {{5}}. Can you help? Answer here: {{6}} This is a test with sample data. Never pay a donor.
   ```

3. Wait for Meta to approve it. Meta may refuse it or change its category. Its policy lists "body parts or fluids" among prohibited goods, so explain that nothing is sold.
4. In n8n, open **Send by WhatsApp**. Create a WhatsApp credential, put your **phone number ID** in the address and your own number, with country code and no plus sign, in the JSON.
5. Switch on **Send by WhatsApp** and switch off **Send by Telegram**, then publish. Use one at a time: if either fails, Rakt Radar treats the message as not sent.

## If no message arrives

The live request shows "The real message could not be sent" if n8n or the channel refused it. In n8n, open **Executions** to see why.

| What you see | Likely cause |
| --- | --- |
| No execution in n8n | Wrong address, workflow not published, or a different `x-rakt-key` |
| Tapping **Willing** does nothing | The second workflow is not published, or **Private chats only** was changed |
| "This link is old or already used" | Press **Connect Telegram** again. A link works once, for 15 minutes |
| Telegram: "chat not found" | You have not pressed **Start** in the bot's chat, or the chat ID is wrong |
| Demo page: "That team key is not right" | The key in the link differs from the deployed `TEAM_KEY` |
