/*
 * Run Warm Check on your own computer, with no AWS account.
 *
 *     npm run dev                  # then open http://localhost:8000
 *     npm run dev -- --offline     # canned cold forecast and a short list of towns
 *     npx tsx scripts/dev.ts --port 8123
 *
 * DynamoDB is an in-memory emulator (dynalite), so data disappears when you stop
 * the server, and "emails" are printed here instead of being sent. The scheduler
 * runs every 10 seconds rather than every minute. The daily note uses the
 * template text, not Bedrock.
 *
 * By default the forecast and town search are real (Open-Meteo).
 */

import { spawn, type ChildProcess } from "node:child_process";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { parseArgs } from "node:util";
import { CreateTableCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
// @ts-expect-error dynalite ships no type definitions
import dynalite from "dynalite";

const TICK_EVERY_MS = 10_000;
const root = path.resolve(import.meta.dirname, "..");

const { values: args } = parseArgs({
  options: {
    port: { type: "string", default: "8000" },
    offline: { type: "boolean", default: false },
  },
});
const port = Number(args.port);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(`--port must be a port number, not "${args.port}"`);
  process.exit(2);
}

async function main() {
  // 1. In-memory DynamoDB on a free port.
  const dynamo = dynalite({ createTableMs: 0, deleteTableMs: 0, updateTableMs: 0 });
  await new Promise<void>((resolve) => dynamo.listen(0, "127.0.0.1", resolve));
  const endpoint = `http://127.0.0.1:${(dynamo.address() as AddressInfo).port}`;

  // 2. The environment for this process (the scheduler) and for next dev (the pages and API).
  const env: Record<string, string> = {
    DYNAMODB_ENDPOINT: endpoint,
    TABLE_NAME: "warm-check-local",
    MAIL_MODE: "console",
    NOTES_MODE: "template",
    SENDER_EMAIL: "alerts@example.com",
    AWS_REGION: "us-east-1",
    AWS_DEFAULT_REGION: "us-east-1",
    AWS_ACCESS_KEY_ID: "local",
    AWS_SECRET_ACCESS_KEY: "local",
  };
  if (args.offline) env.WEATHER_OFFLINE = "1";
  Object.assign(process.env, env);
  delete process.env.AWS_SESSION_TOKEN;
  delete process.env.AWS_PROFILE;
  if (!args.offline) delete process.env.WEATHER_OFFLINE;

  const client = new DynamoDBClient({ endpoint });
  await client.send(
    new CreateTableCommand({
      TableName: env.TABLE_NAME,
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
  client.destroy();

  // 3. The pages and the API.
  const next: ChildProcess = spawn(path.join(root, "node_modules", ".bin", "next"), ["dev", "--port", String(port)], {
    cwd: root,
    env: { ...process.env },
    stdio: "inherit",
  });

  // 4. The scheduler, every 10 seconds, in this process.
  const { runTick } = await import("../lib/tick");
  let ticking = false;
  const timer = setInterval(async () => {
    if (ticking) return;
    ticking = true;
    try {
      const result = await runTick();
      if (result.missedAlerts) console.log(`scheduler: sent ${result.missedAlerts} missed check-in alert(s)`);
    } catch (error) {
      // Keep the loop alive.
      console.log(`scheduler: ${error instanceof Error ? `${error.name}: ${error.message}` : error}`);
    } finally {
      ticking = false;
    }
  }, TICK_EVERY_MS);

  console.log(
    `Warm Check is running at http://localhost:${port}  (Ctrl+C to stop)\n` +
      `  Data is in memory; emails are printed here; the scheduler runs every 10 seconds.` +
      (args.offline ? "\n  Offline: canned towns and a canned cold forecast." : ""),
  );

  let stopping = false;
  const stop = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    if (next.exitCode === null && next.signalCode === null) {
      const exited = new Promise<void>((resolve) => next.once("exit", () => resolve()));
      next.kill("SIGTERM");
      const forced = setTimeout(() => next.kill("SIGKILL"), 5000);
      await exited;
      clearTimeout(forced);
    }
    await new Promise<void>((resolve) => dynamo.close(() => resolve()));
    console.log("\nStopped.");
    process.exit(code);
  };
  process.on("SIGINT", () => void stop(0));
  process.on("SIGTERM", () => void stop(0));
  next.on("exit", (code) => {
    if (!stopping) {
      console.log(`next dev exited (${code ?? "signal"}).`);
      void stop(code ?? 1);
    }
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
