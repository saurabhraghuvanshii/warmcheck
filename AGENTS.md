# Warm Check: notes for coding agents

Read this file first. The phased plan and the full background are in `.plan/` (start with `.plan/README.md`).

## Hard rules

1. **Do not run `git commit`, `git push`, `git tag`, or anything that rewrites history.** Do not create branches, pull requests or remotes. The owner reviews and commits everything themselves. Leave changes in the working tree and say what you changed.
2. **Do not deploy, delete or change AWS resources** (`sam deploy`, `sam delete`, `sam sync`, `aws ... create/delete/put/update`) unless the owner asks for that step in the current conversation. Read-only AWS commands and `sam build` / `sam validate` are fine.
3. **No secrets in the repo.** No AWS keys, tokens or real email addresses in code, tests, docs or `.plan/`. `samconfig.toml` is git-ignored because it holds the owner's deploy answers.
4. **`.plan/` is git-ignored on purpose.** It is the owner's local working plan. Keep it out of git, and update the status table in `.plan/README.md` when you finish or verify a step.
5. **Run the tests before you say something works** (`npm test`), and say plainly what you did not verify.

## What this is

Warm Check is a hackathon entry: "build a working project with AWS that makes winter easier for someone". It is a daily check-in for an older person who lives alone.

- The older person opens a secret link and presses one button, **I'm up and warm**.
- If they haven't by the time their family chose, the family gets an email.
- On days colder than the family's setting, the family gets the forecast low plus a two-sentence note. Claude on Amazon Bedrock writes the note from the forecast.

Judges score five things: idea and impact, built on AWS, design and usability, execution ("one feature that runs beats five that almost do"), and a three-minute recorded demo video. The one feature that must always work is **missed check-in → email**. Protect it over everything else.

## Commands

Needs Node.js 22 or newer.

```bash
npm install
```

```bash
npm test                 # vitest against dynalite (in-memory DynamoDB)
```

```bash
npm run typecheck
```

```bash
npm run dev              # http://localhost:8000, real forecast
```

```bash
npm run dev:offline      # canned forecast and towns, no network needed
```

```bash
sam validate --lint
```

```bash
make build               # sam build with the project's esbuild on the PATH
```

The local runner (`scripts/dev.ts`) starts dynalite in memory, prints emails to the terminal, and runs the scheduler every 10 seconds. It never calls Bedrock.

## Layout

| Path | What it holds |
|---|---|
| `template.yaml` | SAM stack: HTTP API, two Lambdas, DynamoDB table, EventBridge schedule, IAM |
| `Makefile`, `run.sh` | How `sam build` packages the Next.js standalone server for the Lambda Web Adapter |
| `app/` | Next.js App Router: `page.tsx` (set-up), `c/[token]/page.tsx` (older person), `f/[token]/page.tsx` (family), `layout.tsx`, `globals.css`, and `api/[...path]/route.ts`, a thin handler that calls `lib/api.ts` |
| `components/` | React components for the pages |
| `lib/types.ts` | The shared contract: Circle, DayRecord, Note, Forecast, Place, and every API request and response |
| `lib/api.ts` | The JSON API under `/api/` |
| `lib/tick.ts` | The every-minute run: missed check-ins first, then the daily note and cold-day email |
| `lambda/tick.ts` | Lambda handler for the scheduler; calls `lib/tick.ts` |
| `lib/core.ts` | DynamoDB reads and writes, validation, time zones, and the status rules (`dayState`) |
| `lib/db.ts` | The DynamoDB client (AWS SDK v3), pointed at dynalite when `DYNAMODB_ENDPOINT` is set |
| `lib/clock.ts` | The current time, so tests can move it |
| `lib/weather.ts` | Open-Meteo town search and forecast, using `fetch` |
| `lib/notes.ts` | The daily note: Bedrock through `@anthropic-ai/bedrock-sdk`, with a template fallback |
| `lib/mailer.ts` | SES emails and plain-language SES error messages |
| `lib/client/` | Browser-side helpers shared by the pages |
| `tests/` | vitest against dynalite, with the clock helper, the API caller and saved Open-Meteo responses in `tests/fixtures/` |
| `scripts/dev.ts` | Runs the app locally with dynalite and the scheduler |

## How it works

**Data: one DynamoDB table, keys `pk` + `sk`.**

| Item | `pk` | `sk` | Main fields |
|---|---|---|---|
| Circle (one older person + family) | `C#<id>` | `META` | `elderName`, `placeName`, `lat`, `lon`, `tz`, `utcOffset`, `deadline` (`HH:MM`, local), `coldBelowC`, `units` (`C`/`F`), `emails`, `elderToken`, `familyToken`, `baseUrl`, `createdAt`, `activeFrom`, `lastEmailError` |
| One local day | `C#<id>` | `DAY#<YYYY-MM-DD>` | `checkedInAt`, `missedAlertAt`, `coldAlertAt`, `callRequestedAt`, `note`, `noteTriedAt` (timestamps are UTC ISO strings) |
| Secret-link lookup | `T#<token>` | `META` | `circleId`, `role` (`elder` or `family`) |

**Rules worth knowing before you change anything:**

- All "today" and deadline logic uses the **older person's** time zone (`localNow` in `lib/core.ts`). It uses `Intl` with the IANA zone, and falls back to the UTC offset saved from the last forecast.
- `dayState` returns `checked_in`, `waiting`, `missed` or `not_started`. Both pages and the scheduler use it.
- `activeFrom` stops a false alarm: a circle created (or a deadline changed) after today's deadline starts tomorrow. Moving the deadline to later today clears today's `missedAlertAt` so the check restarts.
- `claimDayField` is a conditional write. It is what makes a check-in record once and each email send once, even if two scheduler runs overlap. Keep using it for anything that must happen once a day.
- Temperatures are stored in Celsius. `units` only changes display. Times are stored as `HH:MM` 24-hour; Fahrenheit circles are shown 12-hour.
- The API saves the site address (`baseUrl`) on the circle at creation, because the scheduler has no request to read it from and a template reference would be circular.
- Temperatures use a real minus sign (U+2212), in code and tests.

**API**

```
GET  /api/places?q=                town search
POST /api/circles                  create; returns elderPath and familyPath
GET  /api/elder/<token>            today's status
POST /api/elder/<token>/checkin
POST /api/elder/<token>/call
GET  /api/family/<token>           today's status, seven-day history, settings
PUT  /api/family/<token>           deadline, coldBelowC, emails, units
POST /api/family/<token>/test-alert
```

Validation errors are shown to the person as written (400 `{ error }`), so write them for them. All JSON responses carry `Cache-Control: no-store`.

**Environment variables**

| Var | Meaning |
|---|---|
| `TABLE_NAME` | DynamoDB table |
| `SENDER_EMAIL` | Verified SES sender |
| `BEDROCK_MODEL_ID` | Default `anthropic.claude-opus-5-5` (stack parameter `BedrockModelId`) |
| `BEDROCK_REGION` / `AWS_REGION` | Region for Bedrock |
| `DYNAMODB_ENDPOINT` | Local only: the dynalite URL. Unset on AWS. |
| `MAIL_MODE` | `ses` (default), `console` (print emails, dev), `memory` (record them, tests) |
| `WEATHER_OFFLINE` | `1` for canned towns and a canned cold forecast |
| `NOTES_MODE` | `template` to never call Bedrock (dev and tests) |

**On AWS:** `ApiFunction` is the Next.js standalone server (`output: "standalone"`), started by `run.sh` under the AWS Lambda Web Adapter layer. `TickFunction` is `lambda/tick.ts`, bundled by SAM's esbuild build into one CommonJS file, `tick.js`.

## Conventions

- **Server code uses AWS SDK v3 and `@anthropic-ai/bedrock-sdk`.** Ask before adding any other dependency, front end or back end.
- **Claude is called through `@anthropic-ai/bedrock-sdk`**, model `anthropic.claude-opus-5-5` by default (stack parameter `BedrockModelId`). Keep the template fallback: the app must work when Bedrock is unreachable.
- **The front end is Next.js (App Router) with React and Tailwind CSS v4.** Keep pages simple; no extra UI libraries.
- **Design.** Palette: Frost `#EAF1F6`, Night `#16263A`, Lamp `#FFC94D`, Snow `#FFFFFF`, Ember `#B93822` (missed only), Slate `#4F6072`. Typeface: Atkinson Hyperlegible, chosen because it was drawn for low-vision readers. The window that lights up is the one signature element; keep everything around it quiet. The older person's page keeps large type, one primary button, and nothing that needs explaining.
- **Copy.** Plain words, sentence case, active voice. Buttons say what they do ("Save changes" then "Changes saved."). Errors say what happened and what to do next.
- **Tests.** vitest against dynalite. Add a test for every rule you change in `lib/core.ts` or `lib/tick.ts`. Use the clock helper to move time; never sleep.
- **Pages carry the secret in the URL**, so keep `Referrer-Policy: no-referrer` (set in `next.config.ts`) and never log tokens.

## State of the work

Ported to TypeScript + Next.js + Tailwind on 2026-12-18.

Verified:

- 22 vitest tests pass against dynalite (`npm test`): all 15 original rules, plus time zone fallback, one circle failing without blocking another's missed alert, the Open-Meteo parsers against saved real responses, and log redaction of secret links.
- Live Open-Meteo: a curl on 2026-12-18 returned the expected fields. The saved responses in `tests/fixtures/` are real, and the weather parsing is tested against them.
- `sam validate --lint` passes.
- `make build` (SAM CLI 1.175) succeeds: ApiFunction about 37 MB unzipped, TickFunction a 1.3 MB `tick.js`. The built Next server started locally through `run.sh` and served the pages and API against dynalite; `tick.js` loads as CommonJS and exports `handler`.
- The whole flow was driven over HTTP against `npm run dev:offline` (not in a browser): town search, create, all three pages return 200, test alert, deadline moved one minute ahead, missed check-in email sent exactly once, late check-in and all-clear email, call request email, cold-day email. The pages themselves have not been clicked through in a browser since the port.

**Not verified yet** (see `.plan/` for the steps):

- Anything on real AWS: the deploy itself, the Lambda Web Adapter running the Next.js standalone server on Lambda, SES sending, the EventBridge schedule, and the Bedrock call (model access, the `bedrock-mantle:CreateInference` permission, `output_config`).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
