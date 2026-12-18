// Per-test setup: a fresh DynamoDB table, a frozen clock, emails kept in memory,
// a stubbed cold forecast, and no Bedrock calls.

import { randomUUID } from "node:crypto";
import { CreateTableCommand, DescribeTableCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { afterEach, beforeEach, inject } from "vitest";

import { setNow } from "@/lib/clock";
import { resetDbClient } from "@/lib/db";
import { resetClientCache, resetSentEmails, verifySender } from "@/lib/mailer";
import { bedrock } from "@/lib/notes";
import { weather } from "@/lib/weather";
import { COLD } from "./helpers";

Object.assign(process.env, {
  AWS_REGION: "us-east-1",
  AWS_DEFAULT_REGION: "us-east-1",
  AWS_ACCESS_KEY_ID: "testing",
  AWS_SECRET_ACCESS_KEY: "testing",
  SENDER_EMAIL: "alerts@example.com",
  MAIL_MODE: "memory",
  NOTES_MODE: "template",
  DYNAMODB_ENDPOINT: inject("dynamoEndpoint"),
});
delete process.env.AWS_SESSION_TOKEN;
delete process.env.WEATHER_OFFLINE;

const original = {
  fetchForecast: weather.fetchForecast,
  searchPlaces: weather.searchPlaces,
  bedrockNote: bedrock.note,
};

async function createTable(name: string): Promise<void> {
  const client = new DynamoDBClient({ endpoint: process.env.DYNAMODB_ENDPOINT });
  await client.send(
    new CreateTableCommand({
      TableName: name,
      BillingMode: "PAY_PER_REQUEST",
      AttributeDefinitions: [
        { AttributeName: "pk", AttributeType: "S" },
        { AttributeName: "sk", AttributeType: "S" },
      ],
      KeySchema: [
        { AttributeName: "pk", KeyType: "HASH" },
        { AttributeName: "sk", KeyType: "RANGE" },
      ],
    }),
  );
  for (;;) {
    const { Table } = await client.send(new DescribeTableCommand({ TableName: name }));
    if (Table?.TableStatus === "ACTIVE") break;
    await new Promise((resolve) => setImmediate(resolve));
  }
  client.destroy();
}

beforeEach(async () => {
  process.env.TABLE_NAME = `warm-check-test-${randomUUID()}`;
  process.env.SENDER_EMAIL = "alerts@example.com";
  resetDbClient();
  resetClientCache();
  await createTable(process.env.TABLE_NAME);
  resetSentEmails();
  verifySender("alerts@example.com");
  setNow(new Date("2026-12-16T09:30:00Z"));
  weather.fetchForecast = async () => ({ ...COLD });
  bedrock.note = async () => null;
});

afterEach(() => {
  weather.fetchForecast = original.fetchForecast;
  weather.searchPlaces = original.searchPlaces;
  bedrock.note = original.bedrockNote;
  setNow(null);
});
