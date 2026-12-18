// The DynamoDB document client, created on first use.
//
// DYNAMODB_ENDPOINT points it at a local emulator (dynalite) for the dev runner
// and the tests. On AWS it is unset and the SDK finds the regional endpoint.

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

let client: DynamoDBDocumentClient | null = null;

export function db(): DynamoDBDocumentClient {
  if (!client) {
    const endpoint = process.env.DYNAMODB_ENDPOINT || undefined;
    const base = new DynamoDBClient(endpoint ? { endpoint } : {});
    client = DynamoDBDocumentClient.from(base, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }
  return client;
}

/** The table every item lives in. Read on each call so tests can switch tables. */
export function tableName(): string {
  const name = process.env.TABLE_NAME;
  if (!name) throw new Error("TABLE_NAME is not set");
  return name;
}

/** Forget the client, so the next call picks up changed environment variables. */
export function resetDbClient(): void {
  client?.destroy();
  client = null;
}
