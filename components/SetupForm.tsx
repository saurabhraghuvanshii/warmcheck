"use client";

// The set-up form and, once created, the two links (port of setup.js).

import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { api, messageOf, toCelsius } from "@/lib/client/api";
import type { CreateCircleBody, CreateCircleResponse, Place, PlacesResponse, Units } from "@/lib/types";
import {
  button,
  buttonQuietSmall,
  CopyButton,
  field,
  fieldLabel,
  hint,
  input,
  inputShort,
  linkRow,
  panel,
  panelHeading,
  Problem,
} from "./ui";

const PLACE_HINT = "Used for their local time and the daily forecast.";

export function SetupForm() {
  const [name, setName] = useState("");
  const [deadline, setDeadline] = useState("10:00");
  const [email, setEmail] = useState("");
  const [cold, setCold] = useState("0");
  const [units, setUnits] = useState<Units>("C");

  const [place, setPlace] = useState<Place | null>(null);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [listShown, setListShown] = useState(false);
  const [placeHint, setPlaceHint] = useState(PLACE_HINT);

  const [problem, setProblem] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreateCircleResponse | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const searchCount = useRef(0);
  const focusNext = useRef<"change" | "search" | null>(null);

  // Fahrenheit for US browsers.
  useEffect(() => {
    if ((navigator.language || "").toUpperCase().endsWith("-US")) {
      setUnits("F");
      setCold("32");
    }
  }, []);

  useEffect(() => () => clearTimeout(searchTimer.current), []);

  // Move focus once the town picker has swapped over.
  useEffect(() => {
    if (focusNext.current === "change") changeRef.current?.focus();
    if (focusNext.current === "search") {
      searchRef.current?.focus();
      searchRef.current?.select();
    }
    focusNext.current = null;
  }, [place]);

  useEffect(() => {
    if (created) doneRef.current?.focus();
  }, [created]);

  function onSearch(value: string) {
    setQuery(value);
    clearTimeout(searchTimer.current);
    const q = value.trim();
    if (q.length < 2) {
      setListShown(false);
      return;
    }
    searchTimer.current = setTimeout(async () => {
      const mine = ++searchCount.current;
      let found: Place[];
      try {
        found = (await api<PlacesResponse>("GET", `/api/places?q=${encodeURIComponent(q)}`)).places;
      } catch (error) {
        if (mine !== searchCount.current) return;
        setListShown(false);
        setPlaceHint(messageOf(error));
        return;
      }
      if (mine !== searchCount.current) return;
      setPlaces(found);
      setListShown(found.length > 0);
      setPlaceHint(
        found.length
          ? "Choose their town from the list."
          : "No town found with that name. Check the spelling, or try the nearest larger town.",
      );
    }, 300);
  }

  function choosePlace(chosen: Place) {
    focusNext.current = "change";
    setPlace(chosen);
  }

  function changePlace() {
    focusNext.current = "search";
    setPlace(null);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setProblem(null);

    const elderName = name.trim();
    if (!elderName) return setProblem("Enter their name.");
    if (!place) return setProblem("Search for their town, then choose it from the list.");
    if (!email.trim()) return setProblem("Enter your email address.");

    const entered = Number(cold);
    if (cold === "" || Number.isNaN(entered)) return setProblem("Enter a temperature for the cold-day email.");

    const body: CreateCircleBody = {
      elderName,
      place,
      deadline,
      emails: [email.trim()],
      coldBelowC: toCelsius(entered, units),
      units,
    };
    setCreating(true);
    try {
      setCreated(await api<CreateCircleResponse>("POST", "/api/circles", body));
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setCreating(false);
    }
  }

  if (created) return <Done created={created} headingRef={doneRef} />;

  return (
    <div className={panel}>
      <h2 className={panelHeading}>Set up a check-in</h2>
      <form noValidate onSubmit={onSubmit}>
        <div className={field}>
          <label className={fieldLabel} htmlFor="elder-name">
            Their first name
          </label>
          <input
            className={input}
            id="elder-name"
            autoComplete="off"
            maxLength={40}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className={field}>
          <label className={fieldLabel} htmlFor="place-search">
            Their town or city
          </label>
          <div hidden={place !== null}>
            <input
              ref={searchRef}
              className={input}
              id="place-search"
              autoComplete="off"
              placeholder="Start typing, then choose from the list"
              value={query}
              onChange={(e) => onSearch(e.target.value)}
            />
            <ul
              className="mt-2 overflow-hidden rounded-[10px] border-2 border-night [&>li+li]:border-t [&>li+li]:border-line"
              hidden={!listShown}
            >
              {places.map((option, index) => (
                <li key={`${option.name}-${option.lat}-${option.lon}-${index}`}>
                  <button
                    type="button"
                    className="block w-full bg-snow px-[0.8rem] py-[0.7rem] text-left text-night hover:bg-lamp-soft focus-visible:bg-lamp-soft"
                    onClick={() => choosePlace(option)}
                  >
                    {option.name}
                  </button>
                </li>
              ))}
            </ul>
            <p className={hint}>{placeHint}</p>
          </div>
          <div
            className="flex items-center justify-between gap-3 rounded-[10px] border-2 border-night bg-lamp-soft px-[0.8rem] py-[0.55rem]"
            hidden={place === null}
          >
            <span>{place?.name}</span>
            <button ref={changeRef} className={buttonQuietSmall} type="button" onClick={changePlace}>
              Change
            </button>
          </div>
        </div>

        <div className={field}>
          <label className={fieldLabel} htmlFor="deadline">
            They'll check in by
          </label>
          <input
            className={inputShort}
            id="deadline"
            type="time"
            required
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
          <p className={hint}>In their local time. With no check-in by then, you get an email.</p>
        </div>

        <div className={field}>
          <label className={fieldLabel} htmlFor="email">
            Your email
          </label>
          <input
            className={input}
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <p className={hint}>Alerts go here. You can add two more people later.</p>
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
              onChange={(e) => setCold(e.target.value)}
            />
            <select
              className={inputShort}
              id="units"
              aria-label="Temperature units"
              value={units}
              onChange={(e) => setUnits(e.target.value as Units)}
            >
              <option value="C">°C</option>
              <option value="F">°F</option>
            </select>
          </div>
          <p className={hint}>You'll get the day's low and a short note on what it means for them.</p>
        </div>

        {problem && <Problem className="mb-5">{problem}</Problem>}
        <button className={button} type="submit" disabled={creating}>
          {creating ? "Creating…" : "Create check-in"}
        </button>
      </form>
    </div>
  );
}

function Done({
  created,
  headingRef,
}: {
  created: CreateCircleResponse;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const name = created.elderName;
  const elderUrl = window.location.origin + created.elderPath;
  const familyUrl = window.location.origin + created.familyPath;
  return (
    <div className={panel}>
      <h2 ref={headingRef} tabIndex={-1} className={panelHeading}>
        {`${name}’s check-in is ready`}
      </h2>
      <div className="mb-6">
        <p className="mb-[0.35rem] font-bold" id="elder-link-label">
          {`${name}’s page. Send them this link.`}
        </p>
        <div className={linkRow}>
          <input className={`${input} text-base`} readOnly value={elderUrl} aria-labelledby="elder-link-label" />
          <CopyButton text={() => elderUrl} />
        </div>
      </div>
      <div className="mb-6">
        <p className="mb-[0.35rem] font-bold" id="family-link-label">
          Your family page. Keep this link.
        </p>
        <div className={linkRow}>
          <input className={`${input} text-base`} readOnly value={familyUrl} aria-labelledby="family-link-label" />
          <CopyButton text={() => familyUrl} />
        </div>
      </div>
      <ol className="m-0 list-decimal pl-[1.3rem] [&>li]:mb-[0.6rem]">
        <li>{`Send ${name} their link, and help them add it to their phone’s home screen.`}</li>
        <li>Open your family page and send a test alert, so you know the emails reach you.</li>
      </ol>
      <p className="mt-6">
        <a className={button} href={created.familyPath}>
          Open your family page
        </a>
      </p>
    </div>
  );
}
