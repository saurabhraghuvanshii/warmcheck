/*
 * Data model, time handling and status rules shared by the API and the scheduler.
 *
 * One DynamoDB table holds everything:
 *
 *   pk = C#<circleId>, sk = META              the circle (one older person + their family)
 *   pk = C#<circleId>, sk = DAY#<YYYY-MM-DD>  one record per local day: check-in, alerts, note
 *   pk = T#<token>,    sk = META              secret-link lookup -> circleId + role
 */

import { randomBytes } from "node:crypto";
import {
  BatchWriteCommand,
  GetCommand,
  QueryCommand,
  ScanCommand,
  UpdateCommand,
  type ScanCommandInput,
} from "@aws-sdk/lib-dynamodb";

import { utcNow } from "./clock";
import { db, tableName } from "./db";
import type { Circle, DayRecord, DayState, HistoryDay, Place, Role, TodaySummary, Units } from "./types";

/** A request the person can fix. The message is shown to them as written. */
export class Invalid extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Invalid";
  }
}

/** A stored day: the DayRecord fields plus the item keys. Empty object when there is none. */
export type StoredDay = DayRecord & { pk?: string; sk?: string };

// ---------- small helpers ----------

/** Python-style round(): halves go to the even neighbour at 0 digits, as the Python app did. */
export function pyRound(value: number, digits = 0): number {
  if (!Number.isFinite(value)) return value;
  if (digits === 0) {
    const floor = Math.floor(value);
    const diff = value - floor;
    if (diff === 0.5) return floor % 2 === 0 ? floor : floor + 1;
    return Math.round(value);
  }
  return Number(value.toFixed(digits));
}

/** Python str() for the few non-string values a request might carry. */
function pyStr(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  return String(value);
}

/** Python float(): numbers, booleans, and numeric strings; anything else is not a number. */
function pyFloat(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") {
    const text = value.trim();
    if (/^[+-]?((\d+(\.\d*)?)|(\.\d+))([eE][+-]?\d+)?$/.test(text)) return Number(text);
    const special = /^([+-]?)(nan|inf|infinity)$/i.exec(text);
    if (special) {
      if (special[2].toLowerCase() === "nan") return NaN;
      return special[1] === "-" ? -Infinity : Infinity;
    }
  }
  return null;
}

/** Collapse runs of whitespace and trim, like " ".join(text.split()) in Python. */
function squash(text: string): string {
  return text.split(/\s+/u).filter(Boolean).join(" ");
}

/** Length in characters (code points), not UTF-16 units. */
function charLength(text: string): number {
  return [...text].length;
}

function firstChars(text: string, count: number): string {
  return [...text].slice(0, count).join("");
}

export { utcNow };

/** "2026-12-16T09:30:00Z": whole seconds, always UTC. */
export function iso(when: Date): string {
  return when.toISOString().slice(0, 19) + "Z";
}

export function parseIso(text: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/.exec(text);
  if (!match) throw new Error(`not a UTC timestamp: ${text}`);
  const [, y, mo, d, h, mi, s] = match.map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, mi, s));
}

/** Add whole days to a "YYYY-MM-DD" date. */
export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** A moment as the older person sees it on their own clock. */
export interface LocalTime {
  /** "YYYY-MM-DD" */
  date: string;
  /** "HH:MM", 24-hour */
  time: string;
}

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function zoneFormatter(name: string): Intl.DateTimeFormat | null {
  if (!formatters.has(name)) {
    let formatter: Intl.DateTimeFormat | null = null;
    try {
      formatter = new Intl.DateTimeFormat("en-GB", {
        timeZone: name,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
    } catch {
      formatter = null; // not a zone this runtime knows
    }
    formatters.set(name, formatter);
  }
  return formatters.get(name) ?? null;
}

/**
 * The older person's local date and time at a moment. Uses their time zone,
 * and falls back to the last known UTC offset when the zone is empty or unknown.
 */
export function toLocal(circle: Pick<Circle, "tz" | "utcOffset">, when: Date): LocalTime {
  const formatter = circle.tz ? zoneFormatter(circle.tz) : null;
  if (formatter) {
    const parts: Record<string, string> = {};
    for (const part of formatter.formatToParts(when)) parts[part.type] = part.value;
    return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
  }
  const shifted = new Date(when.getTime() + Math.trunc(Number(circle.utcOffset || 0)) * 1000);
  const text = shifted.toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 16) };
}

export function localNow(circle: Pick<Circle, "tz" | "utcOffset">, now?: Date): LocalTime {
  return toLocal(circle, now ?? utcNow());
}

export function localHhmm(circle: Pick<Circle, "tz" | "utcOffset">, isoText: string): string {
  return toLocal(circle, parseIso(isoText)).time;
}

/** -6 -> "−6°C" or "21°F". Uses a real minus sign. */
export function displayTemp(celsius: number, units: Units | string): string {
  const value = units === "C" ? celsius : (celsius * 9) / 5 + 32;
  const rounded = pyRound(value);
  const sign = rounded < 0 ? "−" : "";
  return `${sign}${Math.abs(rounded)}°${units}`;
}

/** 24-hour for Celsius circles, 12-hour for Fahrenheit ones: "19:38" or "7:38 PM". */
export function displayTime(hhmm: string, units: Units | string): string {
  if (units !== "F") return hhmm;
  const hour = Number(hhmm.slice(0, 2));
  const minute = hhmm.slice(3);
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"}`;
}

// ---------- validation ----------

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function cleanName(value: unknown): string {
  const name = squash(value ? pyStr(value) : "");
  if (!name) throw new Invalid("Enter their name.");
  if (charLength(name) > 40) throw new Invalid("Use a name of 40 characters or fewer.");
  return name;
}

export function cleanDeadline(value: unknown): string {
  if (typeof value !== "string" || !TIME.test(value)) {
    throw new Invalid("Choose a check-in time, for example 10:00.");
  }
  return value;
}

export function cleanEmails(value: unknown): string[] {
  let raw: unknown[];
  if (typeof value === "string") raw = value.split(/[,;\s]+/);
  else if (Array.isArray(value)) raw = value;
  else raw = [];
  const emails: string[] = [];
  for (const item of raw) {
    const email = pyStr(item).trim().toLowerCase();
    if (!email) continue;
    if (!EMAIL.test(email) || charLength(email) > 254) {
      throw new Invalid(`“${email}” doesn't look like an email address.`);
    }
    if (!emails.includes(email)) emails.push(email);
  }
  if (!emails.length) throw new Invalid("Enter at least one email address to alert.");
  if (emails.length > 3) throw new Invalid("You can alert up to 3 email addresses.");
  return emails;
}

export function cleanColdBelow(value: unknown): number {
  const number = pyFloat(value);
  if (number === null) throw new Invalid("Enter a temperature for the cold-day alert.");
  if (!(number >= -45 && number <= 20)) {
    throw new Invalid("Choose a cold-day temperature between −45°C and 20°C.");
  }
  return pyRound(number, 1);
}

export function cleanUnits(value: unknown): Units {
  return value === "F" ? "F" : "C";
}

export function cleanPlace(value: unknown): Place {
  const problem = () => new Invalid("Choose their town from the list.");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw problem();
  const place = value as Record<string, unknown>;
  if (!("lat" in place) || !("lon" in place) || !("name" in place)) throw problem();
  const lat = pyFloat(place.lat);
  const lon = pyFloat(place.lon);
  if (lat === null || lon === null) throw problem();
  const name = firstChars(squash(pyStr(place.name)), 80);
  const tz = firstChars(place.tz ? pyStr(place.tz) : "", 60);
  if (!name || !(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw problem();
  return { name, lat: pyRound(lat, 4), lon: pyRound(lon, 4), tz };
}

// ---------- circles ----------

/** Same length and alphabet as Python's secrets.token_urlsafe(n). */
function token(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}

export async function createCircle(body: Record<string, unknown>, baseUrl: string, now?: Date): Promise<Circle> {
  const place = cleanPlace(body.place);
  const draft = {
    id: token(9),
    elderName: cleanName(body.elderName),
    placeName: place.name,
    lat: place.lat,
    lon: place.lon,
    tz: place.tz,
    utcOffset: 0,
    deadline: cleanDeadline(body.deadline),
    coldBelowC: cleanColdBelow(body.coldBelowC),
    units: cleanUnits(body.units),
    emails: cleanEmails(body.emails),
    elderToken: token(16),
    familyToken: token(16),
    baseUrl,
    createdAt: iso(now ?? utcNow()),
  };
  const circle: Circle = { ...draft, activeFrom: firstActiveDate(draft, now) };
  await db().send(
    new BatchWriteCommand({
      RequestItems: {
        [tableName()]: [
          { PutRequest: { Item: { pk: `C#${circle.id}`, sk: "META", ...circle } } },
          ...(["elder", "family"] as const).map((role) => ({
            PutRequest: {
              Item: {
                pk: `T#${role === "elder" ? circle.elderToken : circle.familyToken}`,
                sk: "META",
                circleId: circle.id,
                role,
              },
            },
          })),
        ],
      },
    }),
  );
  return circle;
}

/**
 * Today if the deadline is still ahead, otherwise tomorrow.
 *
 * This stops a new circle, or a deadline moved into the past, from raising an
 * alert the moment it is saved.
 */
export function firstActiveDate(circle: Pick<Circle, "tz" | "utcOffset" | "deadline">, now?: Date): string {
  const here = localNow(circle, now);
  if (here.time < circle.deadline) return here.date;
  return addDays(here.date, 1);
}

/** Drop the item keys so only the Circle fields go back out. */
function asCircle(item: Record<string, unknown>): Circle {
  const { pk: _pk, sk: _sk, ...rest } = item;
  return rest as unknown as Circle;
}

export async function getCircle(circleId: string): Promise<Circle | null> {
  const result = await db().send(new GetCommand({ TableName: tableName(), Key: { pk: `C#${circleId}`, sk: "META" } }));
  return result.Item ? asCircle(result.Item) : null;
}

export async function circleForToken(token: string, role: Role): Promise<Circle | null> {
  if (!token || token.length > 64) return null;
  const result = await db().send(new GetCommand({ TableName: tableName(), Key: { pk: `T#${token}`, sk: "META" } }));
  const link = result.Item;
  if (!link || link.role !== role) return null;
  return getCircle(String(link.circleId));
}

/** Every circle, one scan page at a time. */
export async function allCircles(): Promise<Circle[]> {
  const circles: Circle[] = [];
  const input: ScanCommandInput = {
    TableName: tableName(),
    FilterExpression: "sk = :meta AND begins_with(pk, :circle)",
    ExpressionAttributeValues: { ":meta": "META", ":circle": "C#" },
  };
  for (;;) {
    const page = await db().send(new ScanCommand(input));
    for (const item of page.Items ?? []) circles.push(asCircle(item));
    if (!page.LastEvaluatedKey) return circles;
    input.ExclusiveStartKey = page.LastEvaluatedKey;
  }
}

function setExpression(fields: Record<string, unknown>) {
  const keys = Object.keys(fields);
  return {
    UpdateExpression: "SET " + keys.map((k) => `#${k} = :${k}`).join(", "),
    ExpressionAttributeNames: Object.fromEntries(keys.map((k) => [`#${k}`, k])),
    ExpressionAttributeValues: Object.fromEntries(keys.map((k) => [`:${k}`, fields[k]])),
  };
}

export async function updateSettings(circle: Circle, body: Record<string, unknown>, now?: Date): Promise<Circle> {
  const changes: Partial<Circle> = {};
  if ("deadline" in body) changes.deadline = cleanDeadline(body.deadline);
  if ("coldBelowC" in body) changes.coldBelowC = cleanColdBelow(body.coldBelowC);
  if ("emails" in body) changes.emails = cleanEmails(body.emails);
  if ("units" in body) changes.units = cleanUnits(body.units);
  if (!Object.keys(changes).length) return circle;

  const updated: Circle = { ...circle, ...changes };
  if ((changes.deadline ?? circle.deadline) !== circle.deadline) {
    const today = localNow(updated, now).date;
    changes.activeFrom = firstActiveDate(updated, now);
    if (changes.activeFrom === today) {
      // The new deadline is still ahead today, so today's check starts over.
      await clearDayFields(circle.id, today, ["missedAlertAt"]);
    }
    updated.activeFrom = changes.activeFrom;
  }

  await db().send(
    new UpdateCommand({
      TableName: tableName(),
      Key: { pk: `C#${circle.id}`, sk: "META" },
      ...setExpression(changes),
    }),
  );
  return updated;
}

/** Save the UTC offset from the latest forecast, the fallback when the zone name is unusable. */
export async function rememberOffset(circle: Circle, utcOffset: number | null | undefined): Promise<void> {
  if (utcOffset === null || utcOffset === undefined) return;
  const offset = Math.trunc(Number(utcOffset));
  if (offset === Math.trunc(Number(circle.utcOffset ?? 0))) return;
  await db().send(
    new UpdateCommand({
      TableName: tableName(),
      Key: { pk: `C#${circle.id}`, sk: "META" },
      UpdateExpression: "SET utcOffset = :o",
      ExpressionAttributeValues: { ":o": offset },
    }),
  );
  circle.utcOffset = offset;
}

// ---------- day records ----------

export function dayKey(circleId: string, day: string) {
  return { pk: `C#${circleId}`, sk: `DAY#${day}` };
}

export async function getDay(circleId: string, day: string): Promise<StoredDay> {
  const result = await db().send(new GetCommand({ TableName: tableName(), Key: dayKey(circleId, day) }));
  return (result.Item as StoredDay | undefined) ?? {};
}

export async function recentDays(circleId: string, firstDay: string, lastDay: string): Promise<Record<string, StoredDay>> {
  const page = await db().send(
    new QueryCommand({
      TableName: tableName(),
      KeyConditionExpression: "pk = :pk AND sk BETWEEN :first AND :last",
      ExpressionAttributeValues: { ":pk": `C#${circleId}`, ":first": `DAY#${firstDay}`, ":last": `DAY#${lastDay}` },
    }),
  );
  const days: Record<string, StoredDay> = {};
  for (const item of page.Items ?? []) days[String(item.sk).slice(4)] = item as StoredDay;
  return days;
}

export async function setDayFields(circleId: string, day: string, fields: Partial<DayRecord>): Promise<void> {
  await db().send(new UpdateCommand({ TableName: tableName(), Key: dayKey(circleId, day), ...setExpression(fields) }));
}

export async function clearDayFields(circleId: string, day: string, fieldNames: (keyof DayRecord)[]): Promise<void> {
  await db().send(
    new UpdateCommand({
      TableName: tableName(),
      Key: dayKey(circleId, day),
      UpdateExpression: "REMOVE " + fieldNames.map((k) => `#${k}`).join(", "),
      ExpressionAttributeNames: Object.fromEntries(fieldNames.map((k) => [`#${k}`, k])),
    }),
  );
}

/**
 * Set a field only if it is not set yet. Returns true if this call set it.
 *
 * Used so that a check-in is recorded once and each alert is sent once, even
 * if two requests or two scheduler runs overlap.
 */
export async function claimDayField(circleId: string, day: string, field: keyof DayRecord, value: unknown): Promise<boolean> {
  try {
    await db().send(
      new UpdateCommand({
        TableName: tableName(),
        Key: dayKey(circleId, day),
        UpdateExpression: "SET #f = :v",
        ConditionExpression: "attribute_not_exists(#f)",
        ExpressionAttributeNames: { "#f": field },
        ExpressionAttributeValues: { ":v": value },
      }),
    );
    return true;
  } catch (error) {
    if ((error as { name?: string }).name === "ConditionalCheckFailedException") return false;
    throw error;
  }
}

// ---------- status ----------

/** One of: checked_in, waiting, missed, not_started. */
export function dayState(circle: Circle, record: DayRecord, day: string, now?: Date): DayState {
  if (record.checkedInAt) return "checked_in";
  if (day < (circle.activeFrom ?? day)) return "not_started";
  const here = localNow(circle, now);
  if (day < here.date) return "missed";
  if (day === here.date && here.time >= circle.deadline) return "missed";
  return "waiting";
}

/** What both pages need to know about today. */
export async function todaySummary(circle: Circle, now?: Date): Promise<{ summary: TodaySummary; record: StoredDay }> {
  const here = localNow(circle, now);
  const today = here.date;
  const record = await getDay(circle.id, today);
  const at = (value?: string) => (value ? localHhmm(circle, value) : null);
  const summary: TodaySummary = {
    elderName: circle.elderName,
    placeName: circle.placeName,
    units: circle.units,
    deadline: circle.deadline,
    localDate: today,
    localTime: here.time,
    state: dayState(circle, record, today, now),
    checkedInAt: at(record.checkedInAt),
    alertSentAt: at(record.missedAlertAt),
    callRequestedAt: at(record.callRequestedAt),
    note: record.note ?? null,
  };
  return { summary, record };
}

export async function weekHistory(circle: Circle, now?: Date): Promise<HistoryDay[]> {
  const here = localNow(circle, now);
  const days: string[] = [];
  for (let offset = 6; offset >= 0; offset--) days.push(addDays(here.date, -offset));
  const records = await recentDays(circle.id, days[0], days[days.length - 1]);
  const created = toLocal(circle, parseIso(circle.createdAt)).date;
  return days.map((day) => {
    const record = records[day] ?? {};
    return {
      date: day,
      state: day < created ? "not_started" : dayState(circle, record, day, now),
      checkedInAt: record.checkedInAt ? localHhmm(circle, record.checkedInAt) : null,
    };
  });
}
