// Town search and the daily forecast, from the free Open-Meteo API (no key needed).
//
// WEATHER_OFFLINE=1 swaps in a short list of towns and a canned cold forecast,
// for running the app with no network (the dev runner's --offline).

import { pyRound } from "./core";
import type { Forecast, Place } from "./types";

const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

// WMO weather codes, grouped into the few words the note needs.
const SKY: Record<number, string> = {
  0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "overcast",
  45: "fog", 48: "freezing fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle",
  56: "freezing drizzle", 57: "freezing drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain",
  66: "freezing rain", 67: "freezing rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
  80: "rain showers", 81: "rain showers", 82: "heavy rain showers",
  85: "snow showers", 86: "heavy snow showers",
  95: "thunderstorm", 96: "thunderstorm with hail", 99: "thunderstorm with hail",
};

export const OFFLINE_PLACES: Place[] = [
  { name: "Leeds, England, United Kingdom", lat: 53.7965, lon: -1.5478, tz: "Europe/London" },
  { name: "Buffalo, New York, United States", lat: 42.8865, lon: -78.8784, tz: "America/New_York" },
  { name: "Shimla, Himachal Pradesh, India", lat: 31.1048, lon: 77.1734, tz: "Asia/Kolkata" },
  { name: "Tromsø, Troms, Norway", lat: 69.6489, lon: 18.9551, tz: "Europe/Oslo" },
];

export const OFFLINE_FORECAST: Forecast = {
  minC: -6.0, maxC: 1.0, feelsMinC: -11.0, snowCm: 2.0, precipMm: 2.0,
  windKmh: 30, sky: "light snow", utcOffset: null,
};

function offline(): boolean {
  return process.env.WEATHER_OFFLINE === "1";
}

async function getJson(url: string, params: Record<string, string | number>): Promise<any> {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const response = await fetch(`${url}?${query}`, {
    headers: { "User-Agent": "warm-check" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`HTTP Error ${response.status}: ${response.statusText}`);
  return response.json();
}

/** Up to five matching towns: [{name, lat, lon, tz}]. */
async function searchPlaces(query: unknown): Promise<Place[]> {
  if (offline()) {
    const wanted = String(query ?? "").trim().toLowerCase();
    return OFFLINE_PLACES.filter((p) => p.name.toLowerCase().includes(wanted)).map((p) => ({ ...p }));
  }
  const text = [...String(query ?? "").split(/\s+/u).filter(Boolean).join(" ")].slice(0, 60).join("");
  if ([...text].length < 2) return [];
  const data = await getJson(GEOCODE_URL, { name: text, count: 5, language: "en", format: "json" });
  const places: Place[] = [];
  for (const hit of data?.results ?? []) {
    const parts = [hit.name, hit.admin1, hit.country].filter(Boolean);
    const label = [...new Set(parts)].join(", ");
    places.push({ name: label, lat: hit.latitude, lon: hit.longitude, tz: hit.timezone || "" });
  }
  return places;
}

/** Today's forecast at a place, in metric units. */
async function fetchForecast(lat: number, lon: number): Promise<Forecast> {
  if (offline()) return { ...OFFLINE_FORECAST };
  const data = await getJson(FORECAST_URL, {
    latitude: lat,
    longitude: lon,
    daily: [
      "temperature_2m_min", "temperature_2m_max", "apparent_temperature_min",
      "snowfall_sum", "precipitation_sum", "wind_speed_10m_max", "weather_code",
    ].join(","),
    timezone: "auto",
    forecast_days: 1,
  });
  const daily = data.daily;
  if (!daily) throw new Error("the forecast had no daily section");

  const first = (name: string, fallback = 0): number => {
    const values = daily[name];
    const value = Array.isArray(values) && values.length ? values[0] : fallback;
    if (value === null || value === undefined) return fallback;
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error(`the forecast's ${name} wasn't a number`);
    return number;
  };

  const code = Math.trunc(first("weather_code"));
  return {
    minC: pyRound(first("temperature_2m_min"), 1),
    maxC: pyRound(first("temperature_2m_max"), 1),
    feelsMinC: pyRound(first("apparent_temperature_min"), 1),
    snowCm: pyRound(first("snowfall_sum"), 1),
    precipMm: pyRound(first("precipitation_sum"), 1),
    windKmh: pyRound(first("wind_speed_10m_max"), 0),
    sky: SKY[code] ?? "mixed weather",
    utcOffset: typeof data.utc_offset_seconds === "number" ? data.utc_offset_seconds : null,
  };
}

/**
 * The weather calls, on an object so tests (and the scheduler) can swap them:
 * the scheduler and the API always call weather.fetchForecast / weather.searchPlaces.
 */
export const weather = { searchPlaces, fetchForecast };
export { searchPlaces, fetchForecast };
