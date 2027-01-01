// Deploys the backend to Sydney with the private settings in backend/.env.deploy.
// First run: creates that file with new random keys, then stops so you can fill it in.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sandboxIds } from "./src/n8n.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const file = `${here}.env.deploy`;
if (!existsSync(file)) {
  const key = () => randomBytes(24).toString("hex");
  writeFileSync(file, `# Private. Never share or commit this file.
# The Production URL of the webhook in n8n (not the Test URL):
N8N_URL=
# Optional team-only Twilio Sandbox IDs, for example d01:d02. See n8n/README.md.
TWILIO_SANDBOX_DONORS=
# Copy this value into the Header Auth credential in n8n:
N8N_KEY=${key()}
# Opens a team demo that sends one real message: WEB_URL/#/team/TEAM_KEY
TEAM_KEY=${key()}
# Your bot's username without @, such as my_rakt_bot. Needed for Connect Telegram:
TELEGRAM_BOT=
WEB_URL=https://main.d2hrnj0vplm7sv.amplifyapp.com
`);
  console.log("Created backend/.env.deploy. Add your n8n address there, then run this again.");
  process.exit();
}

const env = Object.fromEntries(readFileSync(file, "utf8").split(/\r?\n/)
  .filter((l) => l && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]));
const stop = (text) => { console.error(text); process.exit(1); };
if (!/^https:\/\/[\w.:/-]+$/.test(env.N8N_URL ?? "")) stop("N8N_URL must be your n8n address, starting with https://");
if (env.N8N_URL.includes("/webhook-test/")) stop("That is n8n's Test URL. Use the Production URL.");
if (!/^https:\/\/[\w.-]+$/.test(env.WEB_URL ?? "")) stop("WEB_URL must be the website address, with no slash at the end.");
if (env.TELEGRAM_BOT && !/^\w{5,32}$/.test(env.TELEGRAM_BOT)) stop("TELEGRAM_BOT must be the bot's username, without @ or https://t.me/");
for (const k of ["N8N_KEY", "TEAM_KEY"]) if (!/^\w{24,}$/.test(env[k] ?? "")) stop(`${k} must be at least 24 letters and numbers.`);

const sandbox = env.TWILIO_SANDBOX_DONORS || "off";
sandboxIds(sandbox);
if (sandbox !== "off" && !env.N8N_URL.endsWith("/rakt-radar")) stop("Twilio Sandbox requires the /rakt-radar production webhook.");

const sam = (...args) => {
  const { status } = spawnSync("sam", args, { cwd: here, stdio: "inherit", shell: true, env: { ...process.env, SAM_CLI_TELEMETRY: "0" } });
  if (status) process.exit(status);
};
sam("build");
sam("deploy", "--stack-name", "rakt-radar", "--region", "ap-southeast-2", "--capabilities", "CAPABILITY_IAM",
  "--resolve-s3", "--s3-prefix", "rakt-radar", "--no-confirm-changeset", "--no-fail-on-empty-changeset", "--no-progressbar",
  "--parameter-overrides", `N8nUrl=${env.N8N_URL}`, `N8nKey=${env.N8N_KEY}`, `TeamKey=${env.TEAM_KEY}`, `WebUrl=${env.WEB_URL}`,
  ...(env.TELEGRAM_BOT ? [`TelegramBot=${env.TELEGRAM_BOT}`] : []),
  `TwilioSandboxDonors=${sandbox}`,
  ...process.argv.slice(2)); // for example --no-execute-changeset, to look before applying
