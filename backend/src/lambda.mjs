import { CreateScheduleCommand, DeleteScheduleCommand, SchedulerClient } from "@aws-sdk/client-scheduler";
import { SFNClient, StartExecutionCommand } from "@aws-sdk/client-sfn";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import { createRouter } from "./http.mjs";
import { createService } from "./service.mjs";
import { n8nNotice, n8nSender, twilioSandbox } from "./n8n.mjs";
import { dynamoStore } from "./store-dynamo.mjs";
import { createTelegram } from "./telegram.mjs";
import { createPush } from "./push.mjs";
import { createLive } from "./live.mjs";

const {
  TABLE, WORKFLOW, TOPIC, WEB_URL = "", TEAM_KEY = "", WAIT_SECONDS = "20", N8N_URL = "", N8N_KEY = "", TELEGRAM_BOT = "",
  REMINDERS = "", REMINDER_ARN = "", REMINDER_ROLE = "", LIVE_OUTREACH = "off", STAFF_POOL = "",
} = process.env;
const sfn = new SFNClient({});
const scheduler = new SchedulerClient({});
// Schedule names allow letters, digits, - and _ only, up to 64 characters.
const scheduleName = ({ run, donorId }) => `remind-${run}-${donorId}`.replace(/[^\w-]/g, "_").slice(0, 64);
const sns = new SNSClient({});

const store = dynamoStore(TABLE);

const service = createService({
  store,
  // Real donor accounts that chose to appear on new sample desks. `live` is made below; this runs only later.
  realDonors: { list: () => live.sampleDeskDonors(), copied: (items) => live.sampleDeskCopied(items) },
  push: WEB_URL.startsWith("https://") ? createPush(store, WEB_URL) : undefined,
  waitSeconds: Number(WAIT_SECONDS),
  teamKey: TEAM_KEY,
  sandbox: twilioSandbox({ donors: process.env.TWILIO_SANDBOX_DONORS, url: N8N_URL, key: N8N_KEY, webUrl: WEB_URL }),
  botUrl: TELEGRAM_BOT && `https://t.me/${TELEGRAM_BOT}`,
  ...(N8N_URL && { tell: n8nNotice({ url: N8N_URL, key: N8N_KEY }) }),
  ...(REMINDERS && {
    schedule: async ({ run, donorId, at }) => {
      try {
        await scheduler.send(new CreateScheduleCommand({
          GroupName: REMINDERS, Name: scheduleName({ run, donorId }),
          ScheduleExpression: `at(${at.slice(0, 19)})`, ScheduleExpressionTimezone: "UTC", FlexibleTimeWindow: { Mode: "OFF" },
          ActionAfterCompletion: "DELETE",
          Target: { Arn: REMINDER_ARN, RoleArn: REMINDER_ROLE, Input: JSON.stringify({ run, donorId }) },
        }));
      } catch (error) {
        if (error.name !== "ConflictException") throw error; // already planned
      }
    },
    unschedule: async (input) => {
      try {
        await scheduler.send(new DeleteScheduleCommand({ GroupName: REMINDERS, Name: scheduleName(input) }));
      } catch (error) {
        if (error.name !== "ResourceNotFoundException") throw error; // already sent and deleted
      }
    },
  }),
  startWaves: (input) => sfn.send(new StartExecutionCommand({
    stateMachineArn: WORKFLOW,
    name: `${input.run}-${input.requestId}-${input.starts}`,
    input: JSON.stringify(input),
  })),
  // n8n if it is set up, otherwise the team email.
  notify: N8N_URL ? n8nSender({ url: N8N_URL, key: N8N_KEY, webUrl: WEB_URL }) : ({ code, group, hospital }) => sns.send(new PublishCommand({
    TopicArn: TOPIC,
    Subject: `${group} blood needed`,
    Message: `Rakt Radar test: ${group} blood needed at ${hospital}. Can you help? ${WEB_URL}/#/a/${code}/chat`,
  })),
});
// Live mode: permanent donors and real requests. Demo runs never reach it.
// The admin page approves staff by adding them to their place's group. Loaded only when used.
async function grant({ username, group, description }) {
  if (!STAFF_POOL || group === "admins") throw new Error("Not allowed.");
  const { AdminAddUserToGroupCommand, CognitoIdentityProviderClient, CreateGroupCommand } = await import("@aws-sdk/client-cognito-identity-provider");
  const cognito = new CognitoIdentityProviderClient({});
  try { await cognito.send(new CreateGroupCommand({ UserPoolId: STAFF_POOL, GroupName: group, Description: String(description).slice(0, 2048) })); }
  catch (e) { if (e.name !== "GroupExistsException") throw e; }
  await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: STAFF_POOL, Username: username, GroupName: group }));
}
const live = createLive({
  store, outreach: LIVE_OUTREACH, waitSeconds: 300, grant, botUrl: TELEGRAM_BOT && `https://t.me/${TELEGRAM_BOT}`, webUrl: WEB_URL,
  ...(N8N_URL && { tell: n8nNotice({ url: N8N_URL, key: N8N_KEY }) }), // the donor's own connected Telegram chat
  push: WEB_URL.startsWith("https://") ? createPush(store, WEB_URL) : undefined,
  startWaves: (input) => sfn.send(new StartExecutionCommand({
    stateMachineArn: WORKFLOW, name: `live-${input.requestId}-${input.starts}`, input: JSON.stringify(input),
  })),
});
const route = createRouter(service, { telegram: createTelegram({ service, store, webUrl: WEB_URL, live }), key: N8N_KEY, live });

export async function api(event) {
  const body = event.isBase64Encoded ? Buffer.from(event.body ?? "", "base64").toString() : event.body;
  const res = await route({
    method: event.requestContext.http.method, path: event.rawPath, query: event.queryStringParameters, body, headers: event.headers,
    claims: event.requestContext.authorizer?.jwt?.claims, // only set after API Gateway checks the sign-in
    ip: event.requestContext.http.sourceIp,
  });
  return {
    statusCode: res.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
    body: JSON.stringify(res.body),
  };
}

export const ask = (input) => (input.live ? live.ask(input) : service.ask(input));
export const check = (input) => (input.live ? live.check(input) : service.check(input));
export const remind = (input) => service.remind(input);
