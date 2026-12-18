/*
 * The JSON API, free of any web framework so it can be tested directly.
 * app/api/[...path]/route.ts turns a Next.js request into an ApiRequest.
 *
 *   GET  /api/places?q=        town search
 *   POST /api/circles          create a check-in
 *   GET  /api/elder/<token>    today's status for the older person
 *   POST /api/elder/<token>/checkin
 *   POST /api/elder/<token>/call
 *   GET  /api/family/<token>   today's status, the week, and settings
 *   PUT  /api/family/<token>   change settings
 *   POST /api/family/<token>/test-alert
 */

import { describeError } from "./log";
import * as core from "./core";
import * as mailer from "./mailer";
import type {
  ApiError,
  Circle,
  CreateCircleResponse,
  FamilyView,
  PlacesResponse,
  TestAlertResponse,
  TodaySummary,
} from "./types";
import { weather } from "./weather";

export interface ApiRequest {
  method: string;
  /** The URL path, e.g. "/api/elder/<token>/checkin". */
  path: string;
  query?: Record<string, string | undefined>;
  rawBody?: string | null;
  /** "https://host", saved on new circles for links in emails. */
  baseUrl: string;
}

type Body = PlacesResponse | CreateCircleResponse | TodaySummary | FamilyView | TestAlertResponse | ApiError;

export interface ApiResponse {
  status: number;
  body: Body;
}

const respond = (status: number, body: Body): ApiResponse => ({ status, body });

function notFound(message = "That link doesn't exist. Check it was copied in full."): ApiResponse {
  return respond(404, { error: message });
}

function readJson(rawBody: string | null | undefined): Record<string, unknown> {
  let body: unknown;
  try {
    body = JSON.parse(rawBody || "{}");
  } catch {
    throw new core.Invalid("The request wasn't valid JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new core.Invalid("The request wasn't valid JSON.");
  }
  return body as Record<string, unknown>;
}

// ---------- handlers ----------

async function createCircle(request: ApiRequest): Promise<ApiResponse> {
  const circle = await core.createCircle(readJson(request.rawBody), request.baseUrl);
  return respond(201, {
    elderName: circle.elderName,
    elderPath: `/c/${circle.elderToken}`,
    familyPath: `/f/${circle.familyToken}`,
  });
}

async function elderView(circle: Circle): Promise<ApiResponse> {
  const { summary } = await core.todaySummary(circle);
  return respond(200, summary);
}

async function elderCheckin(circle: Circle): Promise<ApiResponse> {
  const now = core.utcNow();
  const here = core.localNow(circle, now);
  const today = here.date;
  const firstTime = await core.claimDayField(circle.id, today, "checkedInAt", core.iso(now));
  if (firstTime && (await core.getDay(circle.id, today)).missedAlertAt) {
    await mailer.allClear(circle, here);
  }
  return elderView(circle);
}

async function elderCall(circle: Circle): Promise<ApiResponse> {
  const now = core.utcNow();
  const here = core.localNow(circle, now);
  const today = here.date;
  if (await core.claimDayField(circle.id, today, "callRequestedAt", core.iso(now))) {
    const { sent } = await mailer.callRequest(circle, here);
    if (!sent) {
      // Let them press again later rather than believing the family was told.
      await core.clearDayFields(circle.id, today, ["callRequestedAt"]);
      return respond(502, { error: "We couldn't reach your family just now. Please phone them." });
    }
  }
  return elderView(circle);
}

async function familyView(circle: Circle): Promise<ApiResponse> {
  const { summary } = await core.todaySummary(circle);
  return respond(200, {
    ...summary,
    history: await core.weekHistory(circle),
    emails: circle.emails,
    coldBelowC: circle.coldBelowC,
    activeFrom: circle.activeFrom,
    elderPath: `/c/${circle.elderToken}`,
    emailProblem: circle.lastEmailError ?? null,
  });
}

async function familyUpdate(circle: Circle, request: ApiRequest): Promise<ApiResponse> {
  return familyView(await core.updateSettings(circle, readJson(request.rawBody)));
}

async function familyTestAlert(circle: Circle): Promise<ApiResponse> {
  const { sent, error } = await mailer.testAlert(circle);
  return respond(200, { sent, error, emails: circle.emails });
}

async function route(request: ApiRequest): Promise<ApiResponse> {
  const method = request.method.toUpperCase();
  const path = request.path.replace(/\/+$/, "") || "/";
  const parts = path.split("/").filter(Boolean);
  const rest = parts.slice(3).join("/");

  if (parts[0] === "api" && parts[1] === "places" && method === "GET") {
    try {
      return respond(200, { places: await weather.searchPlaces(request.query?.q ?? "") });
    } catch (error) {
      console.log(`places: ${describeError(error)}`);
      return respond(502, { error: "Town search isn't responding. Try again in a moment." });
    }
  }

  if (parts.length === 2 && parts[0] === "api" && parts[1] === "circles" && method === "POST") {
    return createCircle(request);
  }

  if (parts.length >= 3 && parts[0] === "api" && parts[1] === "elder") {
    const circle = await core.circleForToken(parts[2], "elder");
    if (!circle) return notFound();
    if (parts.length === 3 && method === "GET") return elderView(circle);
    if (rest === "checkin" && method === "POST") return elderCheckin(circle);
    if (rest === "call" && method === "POST") return elderCall(circle);
  }

  if (parts.length >= 3 && parts[0] === "api" && parts[1] === "family") {
    const circle = await core.circleForToken(parts[2], "family");
    if (!circle) return notFound();
    if (parts.length === 3 && method === "GET") return familyView(circle);
    if (parts.length === 3 && method === "PUT") return familyUpdate(circle, request);
    if (rest === "test-alert" && method === "POST") return familyTestAlert(circle);
  }

  return respond(404, { error: "Not found." });
}

export async function handleApi(request: ApiRequest): Promise<ApiResponse> {
  try {
    return await route(request);
  } catch (error) {
    if (error instanceof core.Invalid) return respond(400, { error: error.message });
    // Never log the request itself: the path carries the secret link.
    console.log(`app: ${describeError(error)}`);
    return respond(500, { error: "Something went wrong on our side. Try again in a moment." });
  }
}
