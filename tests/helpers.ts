// Test helpers: the fake clock, the API caller, a new circle, the sent emails, and stub forecasts.

import { handleApi } from "@/lib/api";
import { setNow } from "@/lib/clock";
import { sentEmails as memoryEmails } from "@/lib/mailer";
import { runTick } from "@/lib/tick";
import type { Forecast } from "@/lib/types";

export const COLD: Forecast = {
  minC: -6.0, maxC: 1.0, feelsMinC: -11.0, snowCm: 2.0, precipMm: 2.0,
  windKmh: 30, sky: "light snow", utcOffset: 0,
};
export const MILD: Forecast = {
  minC: 7.0, maxC: 12.0, feelsMinC: 5.0, snowCm: 0.0, precipMm: 0.0,
  windKmh: 10, sky: "partly cloudy", utcOffset: 0,
};

/** Freeze "now". clock("2026-12-16T09:30:00") moves it (UTC). */
export function clock(text: string): void {
  setNow(new Date(text + "Z"));
}

// The API answers with one of several shapes; tests read whichever fields they need.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function call(method: string, path: string, body?: unknown, query?: Record<string, string>): Promise<[number, any]> {
  const response = await handleApi({
    method,
    path,
    query,
    rawBody: body === undefined ? null : JSON.stringify(body),
    baseUrl: "https://warm.example.com",
  });
  // Round-trip through JSON, as the browser would see it.
  return [response.status, JSON.parse(JSON.stringify(response.body))];
}

/** Subjects of every email sent so far in this test, in order. */
export function sentEmails(): string[] {
  return memoryEmails.map((email) => email.subject);
}

export function tick() {
  return runTick();
}

export async function newCircle(overrides: Record<string, unknown> = {}): Promise<[string, string]> {
  const body = {
    elderName: "Anna",
    place: { name: "Leeds, England, United Kingdom", lat: 53.8, lon: -1.55, tz: "Europe/London" },
    deadline: "10:00",
    coldBelowC: 0,
    units: "C",
    emails: ["sam@example.com"],
    ...overrides,
  };
  const [status, created] = await call("POST", "/api/circles", body);
  if (status !== 201) throw new Error(`creating a circle failed: ${JSON.stringify(created)}`);
  return [created.elderPath.split("/").pop(), created.familyPath.split("/").pop()];
}
