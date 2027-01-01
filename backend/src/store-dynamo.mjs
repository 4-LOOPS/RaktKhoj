import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  BatchWriteCommand, DeleteCommand, DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One DynamoDB table with keys pk and sk.
 * transact() applies every change or none. Each change is one of:
 *   { put: item }                 only if it does not exist yet
 *   { pk, sk, when, set }         update if the row exists and `when` matches
 *   { pk, sk, when }              check only
 * In `when` and `set`, null means "no value". Returns false if anything did not match.
 */
export function dynamoStore(TableName, config = {}) {
  const db = DynamoDBDocumentClient.from(new DynamoDBClient(config));

  const expression = ({ pk, sk, when = {}, set }) => {
    const names = { "#pk": "pk" }, values = {}, tests = ["attribute_exists(#pk)"], sets = [], removes = [];
    let n = 0;
    for (const [k, v] of Object.entries(when)) {
      const id = n++;
      names[`#n${id}`] = k;
      if (v === null) tests.push(`attribute_not_exists(#n${id})`);
      else { tests.push(`#n${id} = :v${id}`); values[`:v${id}`] = v; }
    }
    for (const [k, v] of Object.entries(set ?? {})) {
      const id = n++;
      names[`#n${id}`] = k;
      if (v === null) removes.push(`#n${id}`);
      else { sets.push(`#n${id} = :v${id}`); values[`:v${id}`] = v; }
    }
    const update = [sets.length && `SET ${sets.join(", ")}`, removes.length && `REMOVE ${removes.join(", ")}`]
      .filter(Boolean).join(" ");
    return {
      TableName,
      Key: { pk, sk },
      ConditionExpression: tests.join(" AND "),
      ExpressionAttributeNames: names,
      ...(Object.keys(values).length && { ExpressionAttributeValues: values }),
      ...(update && { UpdateExpression: update }),
    };
  };

  const withoutNulls = (item) => Object.fromEntries(Object.entries(item).filter(([, v]) => v !== null));

  return {
    async list(pk) {
      const items = [];
      let ExclusiveStartKey;
      do {
        const page = await db.send(new QueryCommand({
          TableName, ConsistentRead: true, ExclusiveStartKey,
          KeyConditionExpression: "pk = :pk", ExpressionAttributeValues: { ":pk": pk },
        }));
        items.push(...page.Items);
        ExclusiveStartKey = page.LastEvaluatedKey;
      } while (ExclusiveStartKey);
      return items;
    },
    async get(pk, sk) {
      return (await db.send(new GetCommand({ TableName, Key: { pk, sk }, ConsistentRead: true }))).Item;
    },
    /** Rows whose `gpk` equals this value, from the "geo" index. An index read may lag a write by a moment. */
    async byIndex(gpk) {
      const items = [];
      let ExclusiveStartKey;
      do {
        const page = await db.send(new QueryCommand({
          TableName, IndexName: "geo", ExclusiveStartKey,
          KeyConditionExpression: "gpk = :g", ExpressionAttributeValues: { ":g": gpk },
        }));
        items.push(...page.Items);
        ExclusiveStartKey = page.LastEvaluatedKey;
      } while (ExclusiveStartKey);
      return items;
    },
    async remove(pk, sk) {
      await db.send(new DeleteCommand({ TableName, Key: { pk, sk } }));
    },
    async putMany(items) {
      for (let i = 0; i < items.length; i += 25) {
        let left = items.slice(i, i + 25).map((item) => ({ PutRequest: { Item: withoutNulls(item) } }));
        for (let tries = 0; left.length; tries++) {
          if (tries === 6) throw new Error("DynamoDB did not accept all records");
          if (tries) await nap(50 * 2 ** tries);
          const res = await db.send(new BatchWriteCommand({ RequestItems: { [TableName]: left } }));
          left = res.UnprocessedItems?.[TableName] ?? [];
        }
      }
    },
    async transact(ops) {
      const TransactItems = ops.map((op) => {
        if (op.put) {
          return { Put: { TableName, Item: withoutNulls(op.put), ConditionExpression: "attribute_not_exists(pk)" } };
        }
        return op.set ? { Update: expression(op) } : { ConditionCheck: expression(op) };
      });
      try {
        await db.send(new TransactWriteCommand({ TransactItems }));
        return true;
      } catch (error) {
        const expected = ["None", "ConditionalCheckFailed", "TransactionConflict"];
        if (error.name === "TransactionCanceledException" &&
          error.CancellationReasons?.every((r) => expected.includes(r.Code))) return false;
        throw error;
      }
    },
  };
}
