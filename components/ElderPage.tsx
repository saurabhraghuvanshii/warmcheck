"use client";

// The older person's page: one button, the day's note, and a way to ask for a call (port of elder.js).

import { useCallback, useEffect, useRef, useState } from "react";
import { api, messageOf, showTime } from "@/lib/client/api";
import type { TodaySummary } from "@/lib/types";
import { Window } from "./Window";
import { Problem, switchMain, switchPlain } from "./ui";

function greeting(localTime: string): string {
  const hour = Number(localTime.slice(0, 2));
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

type Busy = "checkin" | "call" | null;

export function ElderPage({ token }: { token: string }) {
  const [today, setToday] = useState<TodaySummary | null>(null);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  const [checkinProblem, setCheckinProblem] = useState<string | null>(null);
  const [callProblem, setCallProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const shown = useRef(false);

  const base = `/api/elder/${encodeURIComponent(token)}`;

  const load = useCallback(async () => {
    try {
      const next = await api<TodaySummary>("GET", base);
      shown.current = true;
      setToday(next);
      setLoadProblem(null);
    } catch (error) {
      if (shown.current) return; // keep showing what we have
      setLoadProblem(messageOf(error));
    }
  }, [base]);

  // A page left open overnight should offer the button again in the morning.
  useEffect(() => {
    load();
    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(load, 5 * 60 * 1000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [load]);

  const checkedIn = today?.state === "checked_in";

  useEffect(() => {
    if (today) document.title = `Warm Check for ${today.elderName}`;
  }, [today]);

  useEffect(() => {
    document.body.classList.toggle("is-warm", checkedIn);
    return () => document.body.classList.remove("is-warm");
  }, [checkedIn]);

  async function press(path: "checkin" | "call", setProblem: (message: string | null) => void) {
    setProblem(null);
    setBusy(path);
    try {
      const next = await api<TodaySummary>("POST", `${base}/${path}`);
      shown.current = true;
      setToday(next);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(null);
    }
  }

  const asked = Boolean(today?.callRequestedAt);

  return (
    <main className="mx-auto max-w-[32rem] px-5 pt-7 pb-12 text-center text-[1.375rem]">
      <h1 className="text-[clamp(2rem,8vw,2.75rem)]">
        {today ? `${greeting(today.localTime)}, ${today.elderName}.` : "Warm Check"}
      </h1>
      {loadProblem && <Problem className="mt-6 mb-5 text-left">{loadProblem}</Problem>}

      {today && (
        <div>
          <Window lit={checkedIn} className="mt-7 mb-8 max-w-[12.5rem]" />

          <button
            className={switchMain}
            type="button"
            hidden={checkedIn}
            disabled={busy === "checkin"}
            onClick={() => press("checkin", setCheckinProblem)}
          >
            {busy === "checkin" ? "Sending…" : "I'm up and warm"}
          </button>
          <div aria-live="polite">
            <p className="mt-6 font-bold" hidden={!checkedIn}>
              {checkedIn ? "Thank you. Your family can see you're up and warm." : ""}
            </p>
            <p className="mt-[0.4rem]" hidden={!checkedIn}>
              {checkedIn ? `Checked in at ${showTime(today.checkedInAt, today.units)}. See you tomorrow.` : ""}
            </p>
          </div>
          {checkinProblem && <Problem className="mt-6 mb-5 text-left">{checkinProblem}</Problem>}

          {today.note && (
            <div className="my-9 rounded-2xl border-2 border-night bg-snow px-[1.2rem] py-[1.1rem] text-left">
              <p className="mb-[0.3rem] font-bold">Today's weather</p>
              <p>{today.note.text}</p>
            </div>
          )}

          <div className="mt-9">
            <button
              className={switchPlain}
              type="button"
              hidden={asked}
              disabled={busy === "call"}
              onClick={() => press("call", setCallProblem)}
            >
              {busy === "call" ? "Asking…" : "Please call me"}
            </button>
            <p className="mt-4" aria-live="polite" hidden={!asked}>
              {asked ? `We asked your family to call you at ${showTime(today.callRequestedAt, today.units)}.` : ""}
            </p>
            {callProblem && <Problem className="mt-4 mb-5 text-left">{callProblem}</Problem>}
          </div>
        </div>
      )}
    </main>
  );
}
