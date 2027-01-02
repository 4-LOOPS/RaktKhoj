/** Only the donor pool invokes this pre-signup trigger. Never log the event. */
export async function checkGoogle(event, { find, consume, link }) {
  if (event.triggerSource !== "PreSignUp_ExternalProvider") return event;
  const { email, email_verified } = event.request.userAttributes;
  const googleId = /^Google_([0-9]+)$/i.exec(event.userName)?.[1];
  if (!googleId || !email || email_verified !== "true") throw Error("Google must verify this email.");
  const user = await find(email);
  if (!user) return event;
  const attrs = Object.fromEntries(user.UserAttributes.map(a => [a.Name, a.Value]));
  if (!user.Enabled || user.UserStatus !== "CONFIRMED" || !attrs.sub ||
      attrs.email_verified !== "true" || attrs.email !== email || !/@gmail\.com$/i.test(email) ||
      user.UserMFASettingList?.length || user.PreferredMfaSetting || user.MFAOptions?.length ||
      JSON.parse(attrs.identities || "[]").length || !(await consume(attrs.sub))) {
    throw Error("Use your existing password. Eligible donors can connect Google under Account and privacy.");
  }
  await link(user.Username, googleId);
  return event;
}

export async function handler(event) {
  if (event.triggerSource !== "PreSignUp_ExternalProvider") return event;
  const UserPoolId = event.userPoolId;
  if (UserPoolId !== process.env.DONOR_POOL_ID) throw Error("Unexpected pool.");
  const { CognitoIdentityProviderClient, AdminGetUserCommand, AdminLinkProviderForUserCommand } =
    await import("@aws-sdk/client-cognito-identity-provider");
  const { DynamoDBClient, DeleteItemCommand } = await import("@aws-sdk/client-dynamodb");
  const idp = new CognitoIdentityProviderClient({ maxAttempts: 2 });
  const db = new DynamoDBClient({ maxAttempts: 2 });
  return checkGoogle(event, {
    async find(email) {
      try { return await idp.send(new AdminGetUserCommand({ UserPoolId, Username: email })); }
      catch (e) { if (e.name === "UserNotFoundException") return null; throw e; }
    },
    async consume(sub) {
      try {
        await db.send(new DeleteItemCommand({
          TableName: process.env.TABLE, Key: { pk: { S: "LIVE#GOOGLE#" + sub }, sk: { S: "LINK" } },
          ConditionExpression: "#expiry > :now", ExpressionAttributeNames: { "#expiry": "expires" },
          ExpressionAttributeValues: { ":now": { N: String(Math.floor(Date.now() / 1000)) } }
        }));
        return true;
      } catch (e) { if (e.name === "ConditionalCheckFailedException") return false; throw e; }
    },
    link: (username, subject) => idp.send(new AdminLinkProviderForUserCommand({
      UserPoolId,
      DestinationUser: { ProviderName: "Cognito", ProviderAttributeValue: username },
      SourceUser: { ProviderName: "Google", ProviderAttributeName: "Cognito_Subject", ProviderAttributeValue: subject }
    }))
  });
}
