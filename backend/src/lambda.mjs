import { CreateScheduleCommand, DeleteScheduleCommand, SchedulerClient } from "@aws-sdk/client-scheduler";
import { SFNClient, StartExecutionCommand } from "@aws-sdk/client-sfn";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import { createRouter } from "./http.mjs";
import { createService } from "./service.mjs";
import { n8nNotice, n8nSender } from "./n8n.mjs";
import { dynamoStore } from "./store-dynamo.mjs";
import { createTelegram } from "./telegram.mjs";

const {
  TABLE, WORKFLOW, TOPIC, WEB_URL = "", TEAM_KEY = "", WAIT_SECONDS = "20", N8N_URL = "", N8N_KEY = "", TELEGRAM_BOT = "",
  REMINDERS = "", REMINDER_ARN = "", REMINDER_ROLE = "",
} = process.env;
const sfn = new SFNClient({});
const scheduler = new SchedulerClient({});
// Schedule names allow letters, digits, - and _ only, up to 64 characters.
const scheduleName = ({ run, donorId }) => `remind-${run}-${donorId}`.replace(/[^\w-]/g, "_").slice(0, 64);
const sns = new SNSClient({});

const store = dynamoStore(TABLE);

const service = createService({
  store,
  waitSeconds: Number(WAIT_SECONDS),
  teamKey: TEAM_KEY,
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
const route = createRouter(service, { telegram: createTelegram({ service, store, webUrl: WEB_URL }), key: N8N_KEY });

export async function api(event) {
  const body = event.isBase64Encoded ? Buffer.from(event.body ?? "", "base64").toString() : event.body;
  const res = await route({
    method: event.requestContext.http.method, path: event.rawPath, query: event.queryStringParameters, body, headers: event.headers,
    claims: event.requestContext.authorizer?.jwt?.claims, // only set after API Gateway checks the sign-in
  });
  return {
    statusCode: res.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
    body: JSON.stringify(res.body),
  };
}

export const ask = (input) => service.ask(input);
export const check = (input) => service.check(input);
export const remind = (input) => service.remind(input);
