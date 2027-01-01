// For the Rakt Radar team: check the staff who asked to join a hospital or blood bank, and give or refuse access.
// Uses your own AWS CLI sign-in. The website itself can never add anyone to a hospital.
//
//   node backend/dev/staff-requests.mjs list
//   node backend/dev/staff-requests.mjs approve <number from the list>
//   node backend/dev/staff-requests.mjs reject <number from the list> "reason"
//   node backend/dev/staff-requests.mjs make-admin <email>   (lets that staff account open the admin page)
//
// Before approving, call the hospital's own published number and check that this person works there.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REGION = "ap-southeast-2", STACK = process.env.STACK ?? "rakt-radar";

function aws(service, op, input) {
  const dir = mkdtempSync(join(tmpdir(), "rakt-"));
  try {
    const file = join(dir, "in.json");
    writeFileSync(file, JSON.stringify(input));
    const out = execFileSync("aws", [service, op, "--cli-input-json", `file://${file}`, "--region", REGION, "--output", "json"],
      { encoding: "utf8", shell: process.platform === "win32", stdio: ["ignore", "pipe", "pipe"] });
    return out.trim() ? JSON.parse(out) : {};
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const stack = aws("cloudformation", "describe-stacks", { StackName: STACK }).Stacks[0];
const poolId = stack.Outputs.find((o) => o.OutputKey === "StaffPoolId").OutputValue;
const table = aws("cloudformation", "describe-stack-resource", { StackName: STACK, LogicalResourceId: "Table" }).StackResourceDetail.PhysicalResourceId;

const rows = (aws("dynamodb", "query", {
  TableName: table, KeyConditionExpression: "pk = :p", ExpressionAttributeValues: { ":p": { S: "LIVE#APPLY" } },
}).Items ?? []).map((i) => Object.fromEntries(Object.entries(i).map(([k, v]) => [k, v.S ?? v.N ?? null])));
const waiting = rows.filter((r) => r.status === "waiting").sort((a, b) => a.at.localeCompare(b.at));

const [command, number, ...rest] = process.argv.slice(2);
const pick = () => {
  const row = waiting[Number(number) - 1];
  if (!row) { console.error("No waiting request with that number. Run: list"); process.exit(1); }
  return row;
};
const mark = (row, status, reason) => aws("dynamodb", "update-item", {
  TableName: table, Key: { pk: { S: row.pk }, sk: { S: row.sk } },
  UpdateExpression: "SET #s = :s, decidedAt = :t" + (reason ? ", reason = :r" : ""),
  ExpressionAttributeNames: { "#s": "status" },
  ExpressionAttributeValues: { ":s": { S: status }, ":t": { S: new Date().toISOString() }, ...(reason ? { ":r": { S: reason } } : {}) },
});

if (command === "list" || !command) {
  if (!waiting.length) console.log("No one is waiting.");
  waiting.forEach((r, i) => console.log(`${i + 1}. ${r.name} (${r.role}) for ${r.placeName} [${r.placeId}]\n   email ${r.email ?? "?"} · work phone ${r.phone}` +
    `${r.registration ? ` · registration ${r.registration}` : ""}${r.note ? `\n   note: ${r.note}` : ""}\n   asked ${r.at}`));
} else if (command === "approve") {
  const row = pick();
  try { aws("cognito-idp", "create-group", { UserPoolId: poolId, GroupName: row.placeId, Description: row.placeName.slice(0, 2048) }); }
  catch (e) { if (!String(e.stderr ?? e).includes("GroupExistsException")) throw e; }
  aws("cognito-idp", "admin-add-user-to-group", { UserPoolId: poolId, Username: row.username ?? row.sub, GroupName: row.placeId });
  mark(row, "approved");
  console.log(`Approved: ${row.name} can now use ${row.placeName} after signing in again.`);
} else if (command === "reject") {
  const row = pick();
  const reason = rest.join(" ").trim();
  if (!reason) { console.error('Give a reason, in quotes.'); process.exit(1); }
  mark(row, "rejected", reason.slice(0, 200));
  console.log(`Refused: ${row.name} for ${row.placeName}.`);
} else if (command === "make-admin") {
  if (!number?.includes("@")) { console.error("Give the email of an existing staff account."); process.exit(1); }
  aws("cognito-idp", "admin-add-user-to-group", { UserPoolId: poolId, Username: number, GroupName: "admins" });
  console.log(`${number} can now open the admin page after signing in again.`);
} else {
  console.error("Use: list, approve <number>, reject <number> \"reason\", or make-admin <email>");
  process.exit(1);
}
