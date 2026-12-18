"use client";

// The family page: today's status, the week, and settings. Refreshes itself (port of family.js).

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, fromCelsius, messageOf, showTemp, showTime, toCelsius } from "@/lib/client/api";
import type { DayState, FamilySettingsBody, FamilyView, HistoryDay, TestAlertResponse, Units } from "@/lib/types";
import { Window } from "./Window";
import {
  button,
  buttonQuiet,
  CopyButton,
  field,
  fieldLabel,
  hint,
  input,
  inputShort,
  linkRow,
  Notice,
  pageWrap,
  panel,
  panelHeading,
  Problem,
  wordmark,
} from "./ui";

function statusWords(view: FamilyView): [string, string] {
  const name = view.elderName;
  const at = (hhmm: string | null) => showTime(hhmm, view.units);
  const deadline = at(view.deadline);
  const clock = `It's ${at(view.localTime)} in ${view.placeName.split(",")[0]}.`;
  switch (view.state) {
    case "checked_in":
      return [
        `${name} checked in at ${at(view.checkedInAt)}.`,
        view.alertSentAt
          ? `That was after the ${deadline} check-in time, so we emailed you at ${at(view.alertSentAt)}. All is well now.`
          : `Up and warm, ahead of the ${deadline} check-in time. ${clock}`,
      ];
    case "missed":
      return [
        `No check-in from ${name} today.`,
        view.alertSentAt
          ? `The check-in time was ${deadline}. We emailed you at ${at(view.alertSentAt)}. Give ${name} a call.`
          : `The check-in time was ${deadline}. An email is on its way to you. Give ${name} a call.`,
      ];
    case "not_started":
      return [
        `${name}’s check-ins start tomorrow.`,
        `Today's ${deadline} check-in time had already passed when this was saved. ${clock}`,
      ];
    default:
      return [`${name} hasn't checked in yet.`, `With no check-in by ${deadline}, we'll email you. ${clock}`];
  }
}

const paneLook: Record<DayState, string> = {
  checked_in: "border-2 border-night bg-lamp",
  missed: "border-3 border-ember bg-snow",
  not_started: "border-2 border-dashed border-line bg-transparent",
  waiting: "border-2 border-night bg-glass-dark",
};

function Week({ history, today, units }: { history: HistoryDay[]; today: string; units: Units }) {
  return (
    <ol className="m-0 grid list-none grid-cols-7 gap-[0.4rem] p-0 text-center">
      {history.map((day) => {
        const weekday = new Date(`${day.date}T12:00:00Z`).toLocaleDateString("en", {
          weekday: "short",
          timeZone: "UTC",
        });
        const words = {
          checked_in: showTime(day.checkedInAt, units),
          missed: "Missed",
          not_started: "–",
          waiting: "Not yet",
        }[day.state];
        return (
          <li key={day.date}>
            <div
              className={`mx-auto mb-[0.45rem] aspect-[5/7] w-full max-w-[2.6rem] rounded-[999px_999px_4px_4px] ${paneLook[day.state]}`}
            />
            <div className="text-base font-bold">{day.date === today ? "Today" : weekday}</div>
            <div className={`text-[0.9375rem] ${day.state === "missed" ? "font-bold text-ember" : "text-slate"}`}>
              {words}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function FamilyPage({ token }: { token: string }) {
  const [view, setView] = useState<FamilyView | null>(null);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);

  const [deadline, setDeadline] = useState("");
  const [cold, setCold] = useState("");
  const [emails, setEmails] = useState("");
  const [settingsUnits, setSettingsUnits] = useState<Units>("C");
  const [settingsProblem, setSettingsProblem] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const shown = useRef(false);
  const settingsFilled = useRef(false);
  const settingsDirty = useRef(false);

  const base = `/api/family/${encodeURIComponent(token)}`;

  const render = useCallback((next: FamilyView) => {
    shown.current = true;
    setView(next);
    setLoadProblem(null);
    if (!settingsFilled.current || !settingsDirty.current) {
      setSettingsUnits(next.units);
      setDeadline(next.deadline);
      setCold(String(fromCelsius(next.coldBelowC, next.units)));
      setEmails(next.emails.join(", "));
      settingsFilled.current = true;
      settingsDirty.current = false;
    }
  }, []);

  const load = useCallback(async () => {
    try {
      render(await api<FamilyView>("GET", base));
    } catch (error) {
      if (shown.current) return;
      setLoadProblem(messageOf(error));
    }
  }, [base, render]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useEffect(() => {
    if (view) document.title = `${view.elderName}: Warm Check family page`;
  }, [view]);

  function edited<T>(set: (value: T) => void) {
    return (value: T) => {
      settingsDirty.current = true;
      set(value);
    };
  }

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setSettingsProblem(null);
    setResult(null);
    const entered = Number(cold);
    if (cold === "" || Number.isNaN(entered)) {
      setSettingsProblem("Enter a temperature for the cold-day email.");
      return;
    }
    const body: FamilySettingsBody = {
      deadline,
      coldBelowC: toCelsius(entered, settingsUnits),
      emails,
    };
    setSaving(true);
    try {
      const next = await api<FamilyView>("PUT", base, body);
      settingsDirty.current = false;
      render(next);
      setResult("Changes saved.");
    } catch (error) {
      setSettingsProblem(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  async function onTestAlert() {
    setSettingsProblem(null);
    setResult(null);
    setTesting(true);
    try {
      const sent = await api<TestAlertResponse>("POST", `${base}/test-alert`);
      if (sent.sent) {
        setResult(`Test alert sent to ${sent.emails.join(", ")}. Check your inbox, and your spam folder.`);
      } else {
        setSettingsProblem(`The test alert didn't send. ${sent.error}`);
      }
      load();
    } catch (error) {
      setSettingsProblem(messageOf(error));
    } finally {
      setTesting(false);
    }
  }

  const words = view ? statusWords(view) : ["", ""];
  const missed = view?.state === "missed";
  const elderUrl = view ? window.location.origin + view.elderPath : "";

  return (
    <div className={pageWrap}>
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <a className={wordmark} href="/">
          Warm Check
        </a>
      </div>

      {loadProblem && <Problem className="mt-8 mb-5">{loadProblem}</Problem>}

      {view && (
        <main>
          <section className="grid grid-cols-1 items-center gap-6 pt-7 pb-8 text-center wide:grid-cols-[11rem_minmax(0,1fr)] wide:gap-10 wide:py-10 wide:text-left">
            <Window lit={view.state === "checked_in"} className="max-w-[11rem]" />
            <div aria-live="polite">
              <h1 className={missed ? "text-ember" : undefined}>{words[0]}</h1>
              <p className="mx-auto mt-[0.9rem] max-w-[36rem] text-xl wide:mx-0">{words[1]}</p>
            </div>
          </section>

          {view.callRequestedAt && (
            <Notice className="mb-5">{`${view.elderName} asked for a call at ${showTime(view.callRequestedAt, view.units)}.`}</Notice>
          )}
          {view.emailProblem && (
            <Problem className="mb-5" alert={false}>
              {`The last email didn't send. ${view.emailProblem}`}
            </Problem>
          )}

          <div className="grid grid-cols-1 items-start gap-8 wide:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
            <div className="space-y-8">
              <section className={panel}>
                <h2 className={panelHeading}>Today's note</h2>
                {view.note ? (
                  <>
                    <p className="text-xl">{view.note.text}</p>
                    <p className="mt-[0.7rem] text-base text-slate">
                      {`Low ${showTemp(view.note.minC, view.units)}, high ${showTemp(view.note.maxC, view.units)}, ${view.note.sky}.`}
                      {view.note.cold ? ` Colder than your ${showTemp(view.coldBelowC, view.units)} setting.` : ""}
                      {view.note.source === "bedrock"
                        ? " Written by Claude on Amazon Bedrock from the forecast."
                        : " Written from the forecast."}
                    </p>
                  </>
                ) : (
                  <p className="text-xl">Today's note is being written. It appears here within a minute or two.</p>
                )}
              </section>

              <section className={panel}>
                <h2 className={panelHeading}>The last seven days</h2>
                <Week history={view.history} today={view.localDate} units={view.units} />
              </section>

              <section className={panel}>
                <h2 className={panelHeading} id="elder-link-heading">{`${view.elderName}’s page`}</h2>
                <div className={linkRow}>
                  <input className={`${input} text-base`} readOnly value={elderUrl} aria-labelledby="elder-link-heading" />
                  <CopyButton text={() => elderUrl} />
                </div>
                <p className="mt-[0.8rem] text-base text-slate">
                  Anyone with this link can check in, so send it only to them.
                </p>
              </section>
            </div>

            <section className={panel}>
              <h2 className={panelHeading}>Settings</h2>
              <form noValidate onSubmit={onSave}>
                <div className={field}>
                  <label className={fieldLabel} htmlFor="deadline">
                    Check in by
                  </label>
                  <input
                    className={inputShort}
                    id="deadline"
                    type="time"
                    required
                    value={deadline}
                    onChange={(e) => edited(setDeadline)(e.target.value)}
                  />
                  <p className={hint}>{`In ${view.elderName}’s local time.`}</p>
                </div>
                <div className={field}>
                  <label className={fieldLabel} htmlFor="cold-below">
                    Email me on days colder than
                  </label>
                  <div className="flex flex-wrap items-center gap-[0.6rem]">
                    <input
                      className={inputShort}
                      id="cold-below"
                      type="number"
                      step={1}
                      required
                      value={cold}
                      onChange={(e) => edited(setCold)(e.target.value)}
                    />
                    <span>{`°${settingsUnits}`}</span>
                  </div>
                </div>
                <div className={field}>
                  <label className={fieldLabel} htmlFor="emails">
                    Email alerts to
                  </label>
                  <input
                    className={input}
                    id="emails"
                    autoComplete="off"
                    required
                    value={emails}
                    onChange={(e) => edited(setEmails)(e.target.value)}
                  />
                  <p className={hint}>Up to 3 addresses, separated by commas.</p>
                </div>
                {settingsProblem && <Problem className="mb-5">{settingsProblem}</Problem>}
                <div className="mt-2 flex flex-wrap gap-3">
                  <button className={button} type="submit" disabled={saving}>
                    Save changes
                  </button>
                  <button className={buttonQuiet} type="button" disabled={testing} onClick={onTestAlert}>
                    {testing ? "Sending…" : "Send a test alert"}
                  </button>
                </div>
                <p className="mt-4" aria-live="polite" hidden={!result}>
                  {result ?? ""}
                </p>
              </form>
            </section>
          </div>
        </main>
      )}
    </div>
  );
}
