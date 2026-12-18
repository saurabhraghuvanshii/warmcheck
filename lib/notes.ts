/*
 * The short daily note: what today's weather means for the person living alone.
 *
 * Claude on Amazon Bedrock writes it from the forecast. If Bedrock can't be
 * reached (model access not enabled yet, a timeout, a declined request), a
 * plain template note is used instead, so the page and the emails never go empty.
 *
 * NOTES_MODE=template skips Bedrock entirely (the dev runner and the tests).
 */

import { displayTemp } from "./core";
import type { Circle, Forecast, Note } from "./types";

export function modelId(): string {
  return process.env.BEDROCK_MODEL_ID || "anthropic.claude-opus-5-5";
}

export const SYSTEM = `You write the daily winter note for Warm Check, a check-in service for older people who live alone. The note is read by the older person on their phone each morning, and it is also included in emails to their family.

Write two short sentences, 45 words at most in total, addressed to the older person as "you". Use the forecast numbers you are given and say what to do about them today: for example what to wear indoors, when not to go out, keeping the heating on overnight, or watching for ice on the step. Give advice that fits the numbers; on a mild day, say it is mild and keep it brief.

Use plain everyday words and a warm, calm tone. Write temperatures exactly as they are given to you. Output only the note itself as plain text, with no greeting, no name, no sign-off and no formatting.`;

/** A measurement the way Python prints a float: 2 -> "2.0", 1.5 -> "1.5". */
function decimal(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

export function forecastLines(circle: Circle, forecast: Forecast): string {
  const units = circle.units;
  const lines = [
    `Place: ${circle.placeName}`,
    `Sky: ${forecast.sky}`,
    `Low: ${displayTemp(forecast.minC, units)}`,
    `High: ${displayTemp(forecast.maxC, units)}`,
    `Coldest it will feel with wind: ${displayTemp(forecast.feelsMinC, units)}`,
    `Strongest wind: ${Math.trunc(forecast.windKmh)} km/h`,
  ];
  if (forecast.snowCm > 0) lines.push(`Snowfall: ${decimal(forecast.snowCm)} cm`);
  else if (forecast.precipMm > 0) lines.push(`Rain: ${decimal(forecast.precipMm)} mm`);
  return lines.join("\n");
}

export function templateNote(circle: Circle, forecast: Forecast): string {
  const units = circle.units;
  const low = displayTemp(forecast.minC, units);
  const high = displayTemp(forecast.maxC, units);
  const icy = forecast.snowCm > 0 || forecast.minC <= 0;
  let first: string;
  let second: string;
  if (forecast.minC <= circle.coldBelowC) {
    first = `A very cold day: it will drop to ${low}, with a high of ${high}.`;
    second = icy
      ? "Keep the heating on, wear an extra layer indoors, and stay in if the paths are icy."
      : "Keep the heating on and wear an extra layer indoors.";
  } else if (icy) {
    first = `A freezing day: a low of ${low} and a high of ${high}.`;
    second = "Keep the heating on and take care on steps and paths, which may be icy.";
  } else if (forecast.minC <= 8) {
    first = `A chilly day: a low of ${low} and a high of ${high}.`;
    second = "Keep a warm layer on indoors and the heating on in the room you use most.";
  } else {
    first = `A mild day: a low of ${low} and a high of ${high}.`;
    second = "A good day for a short walk if you feel up to it.";
  }
  return `${first} ${second}`;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Ask Claude on Bedrock for the note. Returns null if it can't be written. */
async function bedrockNote(circle: Circle, forecast: Forecast): Promise<string | null> {
  if (process.env.NOTES_MODE === "template") return null;
  const model = modelId();

  let sdk: typeof import("@anthropic-ai/sdk");
  let bedrock: typeof import("@anthropic-ai/bedrock-sdk");
  try {
    sdk = await import("@anthropic-ai/sdk");
    bedrock = await import("@anthropic-ai/bedrock-sdk");
  } catch {
    console.log("notes: the Anthropic SDK isn't bundled (run `sam build`); using the template note");
    return null;
  }

  let message;
  try {
    const client = new bedrock.AnthropicBedrockMantle({
      awsRegion: process.env.BEDROCK_REGION || process.env.AWS_REGION,
      timeout: 30_000,
      maxRetries: 1,
    });
    message = await client.messages.create({
      model,
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: "Today's forecast:\n" + forecastLines(circle, forecast) }],
    });
  } catch (error) {
    // Most specific first: the connection errors are APIError subclasses too.
    if (error instanceof sdk.PermissionDeniedError) {
      console.log(
        `notes: Bedrock denied access to ${model}. Enable model access in the ` +
          `Bedrock console or set BedrockModelId to a model you can use. (${describe(error)})`,
      );
    } else if (error instanceof sdk.NotFoundError) {
      console.log(`notes: ${model} isn't available in this region. (${describe(error)})`);
    } else if (error instanceof sdk.APIConnectionError) {
      console.log(`notes: couldn't reach Bedrock. (${describe(error)})`);
    } else if (error instanceof sdk.APIError) {
      console.log(`notes: Bedrock returned ${error.status}. (${describe(error)})`);
    } else {
      // Missing credentials or region, for example.
      const name = error instanceof Error ? error.name : typeof error;
      console.log(`notes: couldn't call Bedrock. (${name}: ${describe(error)})`);
    }
    return null;
  }

  if (message.stop_reason === "refusal") {
    console.log("notes: the model declined the request; using the template note");
    return null;
  }
  const joined = message.content
    .map((block) => (block.type === "text" ? block.text : null))
    .filter((text): text is string => text !== null)
    .join(" ");
  const text = joined.split(/\s+/u).filter(Boolean).join(" ");
  if (!text || [...text].length > 500) return null;
  return text;
}

/** The Bedrock call, on an object so tests can replace it. buildNote always calls bedrock.note. */
export const bedrock = { note: bedrockNote };

export async function buildNote(circle: Circle, forecast: Forecast): Promise<Note> {
  const text = await bedrock.note(circle, forecast);
  return {
    text: text || templateNote(circle, forecast),
    source: text ? "bedrock" : "template",
    minC: forecast.minC,
    maxC: forecast.maxC,
    sky: forecast.sky,
    cold: forecast.minC <= circle.coldBelowC,
  };
}
