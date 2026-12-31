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

## WhatsApp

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
