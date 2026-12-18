# Warm Check

A daily winter check-in for someone who lives alone.

Each morning the older person opens one page and presses one button: **I'm up and warm**. If they haven't pressed it by the time their family chose, the family gets an email. On days colder than a temperature the family sets, they also get the forecast low and a two-sentence note on what the cold means for their relative.

## Who it's for

Adult children and grandchildren whose parent or grandparent lives alone, and who worry most on the coldest days. The older person needs no account, no password and no app: their page opens from a link, and it has one button.

## How it works

| Page | Who uses it | What it does |
|---|---|---|
| `/` | Family | Set up a check-in: name, town, check-in time, email, cold-day temperature. Returns two secret links. |
| `/c/<token>` | The older person | One button, today's weather note, and a "Please call me" button. |
| `/f/<token>` | Family | Today's status, the last seven days, settings, and "Send a test alert". Refreshes every 15 seconds. |

Emails the family can receive:

- **Missed check-in**: sent once, in the minute the check-in time passes with no check-in.
- **All clear**: sent if the person checks in after a missed alert.
- **Cold day**: sent once, from 06:00 local time, when the day's low is below the family's setting.
- **Please call me**: sent when the older person presses that button.
- **Test alert**: sent from the family page on request.

## Where AWS fits

```
Browser ──> API Gateway (HTTP API) ──> Lambda "ApiFunction" ──> DynamoDB
            Next.js server, run by the Lambda Web Adapter  │
                                                           └──> SES (emails)

EventBridge Scheduler (every minute) ──> Lambda "TickFunction" ──> DynamoDB
            TypeScript, bundled by esbuild            │  ├──> SES (missed / cold-day emails)
                                                      │  └──> Bedrock (Claude writes the daily note)
                                                      └──> Open-Meteo (forecast, not AWS)
```

| Part | AWS service |
|---|---|
| Web pages and JSON API | API Gateway HTTP API + Lambda running the Next.js app (`app/`, `lib/api.ts`) through the [AWS Lambda Web Adapter](https://github.com/awslabs/aws-lambda-web-adapter) |
| Data | DynamoDB, one on-demand table |
| The every-minute check | EventBridge Scheduler + Lambda (`lambda/tick.ts`, `lib/tick.ts`) |
| Family emails | SES |
| The daily note | Claude on Amazon Bedrock (`lib/notes.ts`) |
| Deployment | AWS SAM (`template.yaml`) |

Town search and the forecast come from [Open-Meteo](https://open-meteo.com), which is free for non-commercial use and needs no key.

If Bedrock can't be reached (model access not enabled, a timeout), the note falls back to a template sentence built from the same forecast, so the pages and emails never go empty. The family page says which one wrote the note.

## Run it on your computer (no AWS account needed)

You need Node.js 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:8000. DynamoDB runs in memory (dynalite), so data disappears when you stop the server. Emails are printed in the terminal instead of being sent, the scheduler runs every 10 seconds, and the daily note always uses the template, never Bedrock. For a canned cold forecast and a short list of towns (Leeds, Buffalo, Shimla, Tromsø), with no network needed:

```bash
npm run dev:offline
```

Run the tests:

```bash
npm test
```

## Deploy to AWS

You need the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) (configured with `aws configure`), the [SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html), and Node.js 22 with npm.

1. Verify the address alerts will be sent from. SES emails you a link to click.

   ```bash
   aws ses verify-email-identity --email-address you@example.com
   ```

   A new AWS account is in the SES sandbox, where every recipient must be verified too. The simplest demo uses the same address as sender and recipient.

2. Build. This runs `sam build` with the project's esbuild on the PATH: `next build` for the web app (see `Makefile`), and an esbuild bundle for the scheduler.

   ```bash
   npm install
   ```

   ```bash
   make build
   ```

3. Deploy. Accept the defaults, and answer **y** when asked whether `ApiFunction` may have no authentication (the pages are public; the links are the secret).

   ```bash
   sam deploy --guided --stack-name warm-check --capabilities CAPABILITY_IAM --parameter-overrides SenderEmail=you@example.com
   ```

4. Open the `AppUrl` printed at the end.

The daily note uses `anthropic.claude-opus-5-5` on Bedrock by default. If your account doesn't have access to it, check **Model access** in the Bedrock console, or redeploy with a model that is open to all accounts, for example `--parameter-overrides SenderEmail=you@example.com BedrockModelId=anthropic.claude-opus-4-8`.

The web app runs on Lambda through the AWS Lambda Web Adapter layer, version 30 by default. To use another version, pass its full ARN as `WebAdapterLayerArn` in `--parameter-overrides`.

Watch the scheduler's log:

```bash
sam logs --stack-name warm-check --name TickFunction --tail
```

Remove everything:

```bash
sam delete --stack-name warm-check
```

## Cost

At hackathon scale this stays inside the AWS Free Tier apart from Bedrock: one scheduled Lambda run a minute (about 43,000 a month), a handful of DynamoDB reads per run, and a few emails. Bedrock is one short request per person per day.

## Known limits

- **The links are the only protection.** Anyone with the older person's link can check in, and anyone with the family link can see the status and change settings. There are no accounts.
- **Setting up is open to anyone** who has the site address, and there is no rate limiting.
- **Email only.** No SMS or phone call, so the family has to notice the email.
- **One check-in a day**, with one deadline. No "away this week" pause yet.
- The scheduler scans the whole table each minute, which is fine for a demo and wrong for thousands of circles.
- The first request after the web app has been idle starts a new Lambda, which takes a moment longer.

## Layout

```
template.yaml          the AWS stack
Makefile, run.sh       how sam build packages the Next.js app for Lambda
app/                   the three pages and the API route (Next.js App Router)
components/            page parts (React, Tailwind CSS)
lib/types.ts           shapes shared by the server and the pages
lib/api.ts             the JSON API
lib/core.ts            data model, time zones, status rules
lib/tick.ts            the every-minute scheduler
lambda/tick.ts         the scheduler's Lambda handler
lib/weather.ts         Open-Meteo town search and forecast
lib/notes.ts           the daily note (Bedrock, with a template fallback)
lib/mailer.ts          SES emails
tests/                 vitest, against an in-memory DynamoDB (dynalite)
scripts/dev.ts         run everything locally
```
