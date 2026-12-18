import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";

import { redact } from "@/lib/log";
import { fetchForecast, searchPlaces } from "@/lib/weather";

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf-8");

function stubFetch(body: string) {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    seen.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
    return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
  });
  return seen;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("town search reads a real Open-Meteo response", async () => {
  const seen = stubFetch(fixture("geocode-leeds.json"));
  const places = await searchPlaces("  Leeds ");
  expect(places).toHaveLength(5);
  expect(places[0]).toEqual({ name: "Leeds, England, United Kingdom", lat: 53.79648, lon: -1.54785, tz: "Europe/London" });
  expect(places[1].name).toBe("Leeds, Alabama, United States");
  const url = new URL(seen[0].url);
  expect(url.searchParams.get("name")).toBe("Leeds");
  expect(url.searchParams.get("count")).toBe("5");
  expect(seen[0].headers["User-Agent"]).toBe("warm-check");
});

test("town search needs at least two letters", async () => {
  const seen = stubFetch("{}");
  expect(await searchPlaces("L")).toEqual([]);
  expect(seen).toHaveLength(0);
});

test("the forecast reads a real Open-Meteo response", async () => {
  stubFetch(fixture("forecast-leeds.json"));
  expect(await fetchForecast(53.8, -1.55)).toEqual({
    minC: 7.2,
    maxC: 9.1,
    feelsMinC: 4.1,
    snowCm: 0,
    precipMm: 2,
    windKmh: 22,
    sky: "drizzle",
    utcOffset: 0,
  });
});

test("offline mode uses the canned towns and forecast", async () => {
  process.env.WEATHER_OFFLINE = "1";
  try {
    expect((await searchPlaces("buff")).map((p) => p.name)).toEqual(["Buffalo, New York, United States"]);
    expect((await fetchForecast(0, 0)).minC).toBe(-6);
  } finally {
    delete process.env.WEATHER_OFFLINE;
  }
});

test("error text logged by the app hides secret links and tokens", () => {
  {
    const text = redact(
      'ValidationException: {"pk":"T#abcDEF123_-x","elderToken":"tok1_AAA","familyToken": "tok2-BBB"} /f/secretToken123 /api/elder/xyz987',
    );
    expect(text).not.toMatch(/abcDEF123|tok1_AAA|tok2-BBB|secretToken123|xyz987/);
  }
});
