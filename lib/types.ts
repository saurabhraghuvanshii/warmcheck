// Shared shapes for the server code and the pages. The JSON API returns exactly these.

export type Units = "C" | "F";
export type Role = "elder" | "family";
export type DayState = "checked_in" | "waiting" | "missed" | "not_started";

/** One older person and their family. DynamoDB item pk = C#<id>, sk = META. */
export interface Circle {
  id: string;
  elderName: string;
  placeName: string;
  lat: number;
  lon: number;
  /** IANA zone from town search, e.g. "Europe/London". May be "". */
  tz: string;
  /** Seconds east of UTC, saved from the last forecast. Fallback when tz is unusable. */
  utcOffset: number;
  /** "HH:MM", 24-hour, the older person's local time. */
  deadline: string;
  coldBelowC: number;
  units: Units;
  emails: string[];
  elderToken: string;
  familyToken: string;
  baseUrl: string;
  /** UTC ISO "YYYY-MM-DDTHH:MM:SSZ". */
  createdAt: string;
  /** Local "YYYY-MM-DD": the first day the check-in counts. */
  activeFrom: string;
  lastEmailError?: string;
}

export interface Forecast {
  minC: number;
  maxC: number;
  feelsMinC: number;
  snowCm: number;
  precipMm: number;
  windKmh: number;
  sky: string;
  utcOffset: number | null;
}

export interface Note {
  text: string;
  source: "bedrock" | "template";
  minC: number;
  maxC: number;
  sky: string;
  cold: boolean;
}

/** One local day. DynamoDB item pk = C#<id>, sk = DAY#<YYYY-MM-DD>. Timestamps are UTC ISO. */
export interface DayRecord {
  checkedInAt?: string;
  missedAlertAt?: string;
  coldAlertAt?: string;
  callRequestedAt?: string;
  note?: Note;
  noteTriedAt?: string;
}

export interface Place {
  name: string;
  lat: number;
  lon: number;
  tz: string;
}

// ---------- API responses ----------

/** GET /api/places?q= */
export interface PlacesResponse {
  places: Place[];
}

/** POST /api/circles body */
export interface CreateCircleBody {
  elderName: string;
  place: Place;
  deadline: string;
  coldBelowC: number;
  units: Units;
  emails: string[] | string;
}

/** POST /api/circles -> 201 */
export interface CreateCircleResponse {
  elderName: string;
  elderPath: string; // "/c/<elderToken>"
  familyPath: string; // "/f/<familyToken>"
}

/** GET /api/elder/<token>, POST .../checkin, POST .../call. Times are local "HH:MM". */
export interface TodaySummary {
  elderName: string;
  placeName: string;
  units: Units;
  deadline: string;
  localDate: string;
  localTime: string;
  state: DayState;
  checkedInAt: string | null;
  alertSentAt: string | null;
  callRequestedAt: string | null;
  note: Note | null;
}

export interface HistoryDay {
  date: string;
  state: DayState;
  checkedInAt: string | null;
}

/** GET /api/family/<token> and PUT /api/family/<token> */
export interface FamilyView extends TodaySummary {
  history: HistoryDay[]; // seven days, oldest first, today last
  emails: string[];
  coldBelowC: number;
  activeFrom: string;
  elderPath: string;
  emailProblem: string | null;
}

/** PUT /api/family/<token> body: any subset */
export interface FamilySettingsBody {
  deadline?: string;
  coldBelowC?: number;
  emails?: string[] | string;
  units?: Units;
}

/** POST /api/family/<token>/test-alert */
export interface TestAlertResponse {
  sent: boolean;
  error: string | null;
  emails: string[];
}

/** Every error response: status 4xx/5xx with this body. The message is written for the person. */
export interface ApiError {
  error: string;
}
