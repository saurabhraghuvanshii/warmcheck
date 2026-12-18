// Browser helpers shared by the three pages (port of src/static/common.js).

import type { ApiError, Units } from "@/lib/types";

/** Calls the JSON API. Resolves with the typed body, or throws with the server's message for the person. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new Error("Couldn't connect. Check your internet and try again.");
  }
  let data: unknown = {};
  try {
    data = await response.json();
  } catch {
    /* empty body */
  }
  if (!response.ok) {
    throw new Error((data as Partial<ApiError> | null)?.error || "Something went wrong. Try again in a moment.");
  }
  return data as T;
}

/** A Celsius value shown in the circle's units, with a real minus sign: "−3°C", "27°F". */
export function showTemp(celsius: number, units: Units): string {
  const value = Math.round(units === "F" ? (celsius * 9) / 5 + 32 : celsius);
  return `${value < 0 ? "−" : ""}${Math.abs(value)}°${units}`;
}

/** "19:38" stays as it is for Celsius circles and becomes "7:38 PM" for Fahrenheit ones. */
export function showTime(hhmm: string | null | undefined, units: Units): string {
  if (!hhmm) return "";
  if (units !== "F") return hhmm;
  const hour = Number(hhmm.slice(0, 2));
  return `${hour % 12 || 12}:${hhmm.slice(3)} ${hour < 12 ? "AM" : "PM"}`;
}

/** What the person typed, in their units, as Celsius to one decimal place. */
export function toCelsius(entered: number, units: Units): number {
  return units === "F" ? Math.round((((entered - 32) * 5) / 9) * 10) / 10 : entered;
}

/** Celsius as a whole number in the circle's units, for a settings field. */
export function fromCelsius(celsius: number, units: Units): number {
  return Math.round(units === "F" ? (celsius * 9) / 5 + 32 : celsius);
}

/** The error message to show the person. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Try again in a moment.";
}
