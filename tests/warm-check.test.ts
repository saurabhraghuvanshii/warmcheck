import { describe, expect, test } from "vitest";

import { bedrock } from "@/lib/notes";
import { weather } from "@/lib/weather";
import { MILD, call, clock, newCircle, sentEmails, tick } from "./helpers";

describe("warm check", () => {
  test("unknown API paths are 404 and paths can't escape", async () => {
    expect(await call("GET", "/api/nothing-here")).toEqual([404, { error: "Not found." }]);
    expect((await call("GET", "/api/../core.ts"))[0]).toBe(404);
    expect((await call("GET", "/api/elder/../family/x"))[0]).toBe(404);
    expect((await call("DELETE", "/api/circles"))[0]).toBe(404);
  });

  test("create rejects bad input", async () => {
    const base = {
      elderName: "Anna",
      place: { name: "Leeds", lat: 53.8, lon: -1.5, tz: "Europe/London" },
      deadline: "10:00",
      coldBelowC: 0,
      emails: ["sam@example.com"],
    };
    const cases: [Record<string, unknown>, string][] = [
      [{ elderName: " " }, "name"],
      [{ deadline: "25:00" }, "check-in time"],
      [{ emails: ["not-an-email"] }, "email"],
      [{ emails: [] }, "at least one"],
      [{ place: null }, "town"],
    ];
    for (const [change, expected] of cases) {
      const [status, body] = await call("POST", "/api/circles", { ...base, ...change });
      expect(status).toBe(400);
      expect(body.error).toContain(expected);
    }
    const [status, body] = await call("POST", "/api/circles", "not an object");
    expect([status, body.error]).toEqual([400, "The request wasn't valid JSON."]);
  });

  test("links are role specific", async () => {
    const [elder, family] = await newCircle();
    expect((await call("GET", `/api/elder/${elder}`))[0]).toBe(200);
    expect((await call("GET", `/api/family/${family}`))[0]).toBe(200);
    expect((await call("GET", `/api/elder/${family}`))[0]).toBe(404);
    expect((await call("GET", `/api/family/${elder}`))[0]).toBe(404);
    expect((await call("GET", "/api/family/nope"))[0]).toBe(404);
    expect((await call("GET", `/api/family/${"x".repeat(65)}`))[0]).toBe(404);
  });

  test("check-in before the deadline sends no alert", async () => {
    clock("2026-12-16T08:00:00");
    const [elder, family] = await newCircle();
    expect((await call("GET", `/api/family/${family}`))[1].state).toBe("waiting");

    clock("2026-12-16T08:12:00");
    const [status, body] = await call("POST", `/api/elder/${elder}/checkin`);
    expect([status, body.state, body.checkedInAt]).toEqual([200, "checked_in", "08:12"]);

    // A second press changes nothing.
    clock("2026-12-16T08:40:00");
    expect((await call("POST", `/api/elder/${elder}/checkin`))[1].checkedInAt).toBe("08:12");

    clock("2026-12-16T10:05:00");
    expect((await tick()).missedAlerts).toBe(0);
    expect(sentEmails().filter((s) => s.includes("hasn't checked in"))).toEqual([]);
    const week = (await call("GET", `/api/family/${family}`))[1].history;
    expect(week).toHaveLength(7);
    expect(week[6]).toEqual({ date: "2026-12-16", state: "checked_in", checkedInAt: "08:12" });
    expect(week[0].state).toBe("not_started");
  });

  test("a missed check-in alerts once, then all clear", async () => {
    clock("2026-12-16T08:00:00");
    const [elder, family] = await newCircle();

    clock("2026-12-16T09:59:00");
    expect((await tick()).missedAlerts).toBe(0);

    clock("2026-12-16T10:00:00");
    expect((await tick()).missedAlerts).toBe(1);
    clock("2026-12-16T10:01:00");
    expect((await tick()).missedAlerts).toBe(0);
    expect(sentEmails().filter((s) => s === "Anna hasn't checked in today")).toHaveLength(1);

    const view = (await call("GET", `/api/family/${family}`))[1];
    expect([view.state, view.alertSentAt]).toEqual(["missed", "10:00"]);

    clock("2026-12-16T10:42:00");
    expect((await call("POST", `/api/elder/${elder}/checkin`))[1].state).toBe("checked_in");
    expect(sentEmails().filter((s) => s === "Anna has checked in")).toHaveLength(1);
  });

  test("the deadline uses the older person's time zone", async () => {
    clock("2026-12-16T12:00:00"); // 07:00 in New York
    const place = { name: "Buffalo, New York, United States", lat: 42.9, lon: -78.9, tz: "America/New_York" };
    const [, family] = await newCircle({ place, deadline: "09:00" });
    const view = (await call("GET", `/api/family/${family}`))[1];
    expect([view.localTime, view.state]).toEqual(["07:00", "waiting"]);

    clock("2026-12-16T13:59:00"); // 08:59
    expect((await tick()).missedAlerts).toBe(0);
    clock("2026-12-16T14:00:00"); // 09:00
    expect((await tick()).missedAlerts).toBe(1);
  });

  test("an unknown time zone falls back to the saved UTC offset", async () => {
    clock("2026-12-16T08:00:00");
    const place = { name: "Somewhere", lat: 10, lon: 10, tz: "Not/AZone" };
    weather.fetchForecast = async () => ({ ...MILD, utcOffset: 3600 });
    const [, family] = await newCircle({ place });
    await tick(); // saves the offset from the forecast
    clock("2026-12-16T08:30:00");
    expect((await call("GET", `/api/family/${family}`))[1].localTime).toBe("09:30");
  });

  test("a circle created after the deadline starts tomorrow", async () => {
    clock("2026-12-16T15:00:00");
    const [, family] = await newCircle();
    expect((await tick()).missedAlerts).toBe(0);
    const view = (await call("GET", `/api/family/${family}`))[1];
    expect([view.state, view.activeFrom]).toEqual(["not_started", "2026-12-17"]);

    clock("2026-12-17T10:00:00");
    expect((await tick()).missedAlerts).toBe(1);
  });

  test("moving the deadline later restarts today's check", async () => {
    clock("2026-12-16T08:00:00");
    const [, family] = await newCircle();
    clock("2026-12-16T10:00:00");
    expect((await tick()).missedAlerts).toBe(1);

    clock("2026-12-16T10:05:00");
    const [status, view] = await call("PUT", `/api/family/${family}`, { deadline: "10:10" });
    expect([status, view.state, view.alertSentAt]).toEqual([200, "waiting", null]);
    clock("2026-12-16T10:10:00");
    expect((await tick()).missedAlerts).toBe(1);
    expect(sentEmails().filter((s) => s === "Anna hasn't checked in today")).toHaveLength(2);
  });

  test("cold day note and email", async () => {
    clock("2026-12-16T05:30:00");
    const [elder] = await newCircle();
    await tick();
    const note = (await call("GET", `/api/elder/${elder}`))[1].note;
    expect(note.cold).toBe(true);
    expect(note.source).toBe("template");
    expect(note.text).toContain("−6°C");
    expect(sentEmails().filter((s) => s.startsWith("Cold day"))).toEqual([]); // too early to email

    clock("2026-12-16T06:00:00");
    await tick();
    await tick();
    expect(sentEmails().filter((s) => s === "Cold day for Anna: low of −6°C")).toHaveLength(1);
  });

  test("a mild day sends no cold email", async () => {
    weather.fetchForecast = async () => ({ ...MILD });
    clock("2026-12-16T07:00:00");
    const [elder] = await newCircle({ units: "F", coldBelowC: 0 });
    await tick();
    const note = (await call("GET", `/api/elder/${elder}`))[1].note;
    expect(note.cold).toBe(false);
    expect(note.text).toContain("45°F");
    expect(note.text.startsWith("A chilly day")).toBe(true);
    expect(sentEmails()).toEqual([]);
  });

  test("the Bedrock note is used when available", async () => {
    bedrock.note = async () => "Wrap up warm today.";
    clock("2026-12-16T07:00:00");
    const [, family] = await newCircle();
    await tick();
    const note = (await call("GET", `/api/family/${family}`))[1].note;
    expect([note.text, note.source]).toEqual(["Wrap up warm today.", "bedrock"]);
  });

  test("a forecast failure is retried later", async () => {
    let calls = 0;
    weather.fetchForecast = async () => {
      calls += 1;
      throw new Error("network down");
    };
    clock("2026-12-16T07:00:00");
    const [elder] = await newCircle();
    await tick();
    clock("2026-12-16T07:01:00");
    await tick();
    expect(calls).toBe(1); // no retry within 15 minutes
    clock("2026-12-16T07:16:00");
    await tick();
    expect(calls).toBe(2);
    expect((await call("GET", `/api/elder/${elder}`))[1].note).toBeNull();
  });

  test("one circle's failure doesn't stop another's missed alert", async () => {
    clock("2026-12-16T08:00:00");
    await newCircle({ elderName: "Anna" });
    await newCircle({ elderName: "Bert" });
    weather.fetchForecast = async () => {
      throw new Error("network down");
    };
    clock("2026-12-16T10:00:00");
    expect((await tick()).missedAlerts).toBe(2);
    expect(sentEmails().sort()).toEqual(["Anna hasn't checked in today", "Bert hasn't checked in today"]);
  });

  test("a call request emails the family once", async () => {
    clock("2026-12-16T08:00:00");
    const [elder] = await newCircle();
    expect((await call("POST", `/api/elder/${elder}/call`))[1].callRequestedAt).toBe("08:00");
    await call("POST", `/api/elder/${elder}/call`);
    expect(sentEmails().filter((s) => s === "Anna would like a call")).toHaveLength(1);
  });

  test("an email failure is shown on the family page", async () => {
    process.env.SENDER_EMAIL = "unverified@example.com";
    clock("2026-12-16T08:00:00");
    const [elder, family] = await newCircle();
    let [status, result] = await call("POST", `/api/family/${family}/test-alert`);
    expect(status).toBe(200);
    expect(result.sent).toBe(false);
    expect(result.error).toContain("verified");
    expect((await call("GET", `/api/family/${family}`))[1].emailProblem).toContain("verified");

    // The older person is told to phone instead, and can try again.
    [status, result] = await call("POST", `/api/elder/${elder}/call`);
    expect(status).toBe(502);
    expect(result.error).toContain("phone");

    process.env.SENDER_EMAIL = "alerts@example.com";
    expect((await call("POST", `/api/family/${family}/test-alert`))[1].sent).toBe(true);
    expect((await call("GET", `/api/family/${family}`))[1].emailProblem).toBeNull();
  });

  test("settings validation", async () => {
    const [, family] = await newCircle();
    let [status, body] = await call("PUT", `/api/family/${family}`, {
      emails: ["a@b.co", "c@d.co", "e@f.co", "g@h.co"],
    });
    expect(status).toBe(400);
    expect(body.error).toContain("up to 3");
    [status, body] = await call("PUT", `/api/family/${family}`, { emails: "a@b.co, c@d.co", coldBelowC: -5 });
    expect([body.emails, body.coldBelowC]).toEqual([["a@b.co", "c@d.co"], -5]);
  });
});
