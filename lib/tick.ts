/*
 * Runs every minute (EventBridge Scheduler -> Lambda, or every 10 s in the dev runner).
 *
 * For each circle:
 *   1. If the check-in time has passed with no check-in, email the family. Once.
 *   2. If today's note isn't written yet, fetch the forecast and write it.
 *   3. If today is colder than the family's threshold, email them the note. Once,
 *      and not before 06:00 where the older person lives.
 */

import { describeError } from "./log";
import * as core from "./core";
import * as mailer from "./mailer";
import { buildNote } from "./notes";
import type { Circle } from "./types";
import { weather } from "./weather";

const COLD_EMAIL_FROM = "06:00";
const RETRY_FORECAST_AFTER_MS = 15 * 60 * 1000;

export interface TickResult {
  circles: number;
  missedAlerts: number;
}

const describe = describeError;

export async function checkMissed(circle: Circle, now: Date): Promise<boolean> {
  const here = core.localNow(circle, now);
  const today = here.date;
  const record = await core.getDay(circle.id, today);
  if (core.dayState(circle, record, today, now) !== "missed") return false;
  if (!(await core.claimDayField(circle.id, today, "missedAlertAt", core.iso(now)))) return false;
  await mailer.missedAlert(circle, here, record);
  return true;
}

export async function ensureNote(circle: Circle, now: Date): Promise<core.StoredDay> {
  const here = core.localNow(circle, now);
  const today = here.date;
  const record = await core.getDay(circle.id, today);

  if (!record.note) {
    const tried = record.noteTriedAt;
    if (tried && now.getTime() - core.parseIso(tried).getTime() < RETRY_FORECAST_AFTER_MS) return record;
    let forecast;
    try {
      forecast = await weather.fetchForecast(circle.lat, circle.lon);
    } catch (error) {
      console.log(`tick: forecast failed for ${circle.placeName}: ${describeError(error)}`);
      await core.setDayFields(circle.id, today, { noteTriedAt: core.iso(now) });
      return record;
    }
    await core.rememberOffset(circle, forecast.utcOffset);
    record.note = await buildNote(circle, forecast);
    await core.setDayFields(circle.id, today, { note: record.note });
  }

  if (
    record.note.cold &&
    !record.coldAlertAt &&
    here.time >= COLD_EMAIL_FROM &&
    (await core.claimDayField(circle.id, today, "coldAlertAt", core.iso(now)))
  ) {
    await mailer.coldDay(circle, record);
  }
  return record;
}

export async function runTick(): Promise<TickResult> {
  const now = core.utcNow();
  const circles = await core.allCircles();
  let missedAlerts = 0;
  // Missed check-ins first: they are quick and they are the part that matters most.
  for (const circle of circles) {
    try {
      if (await checkMissed(circle, now)) missedAlerts += 1;
    } catch (error) {
      console.log(`tick: missed check failed for ${circle.id}: ${describe(error)}`);
    }
  }
  for (const circle of circles) {
    try {
      await ensureNote(circle, now);
    } catch (error) {
      console.log(`tick: note failed for ${circle.id}: ${describe(error)}`);
    }
  }
  return { circles: circles.length, missedAlerts };
}
