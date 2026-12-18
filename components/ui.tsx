"use client";

// Small shared pieces. The class strings mirror the original app.css.

import { useEffect, useRef, useState, type ReactNode } from "react";

const buttonBase =
  "inline-flex items-center justify-center border-night rounded-xl font-bold no-underline whitespace-nowrap disabled:opacity-60 disabled:cursor-default";
export const button = `${buttonBase} min-h-[3.25rem] px-[1.4rem] py-[0.6rem] border-3 bg-night text-snow hover:bg-night-hover`;
export const buttonQuiet = `${buttonBase} min-h-[3.25rem] px-[1.4rem] py-[0.6rem] border-3 bg-snow text-night hover:bg-frost`;
export const buttonQuietSmall = `${buttonBase} min-h-10 px-[0.9rem] py-[0.3rem] border-2 text-base bg-snow text-night hover:bg-frost`;

// The one big button. It looks and moves like a switch.
const switchBase =
  "flex items-center justify-center w-full max-w-[26rem] mx-auto px-5 py-3 border-3 border-night rounded-[18px] text-night font-bold leading-[1.15] transition-[transform,box-shadow] duration-[80ms] ease-[ease] active:translate-y-[5px] active:shadow-[0_2px_0_var(--color-night)] disabled:bg-lamp-soft disabled:cursor-default";
export const switchMain = `${switchBase} min-h-[5.5rem] bg-lamp text-[1.75rem] shadow-[0_7px_0_var(--color-night)]`;
export const switchTry = `${switchBase} min-h-[4.25rem] mt-6 bg-lamp text-[1.375rem] shadow-[0_7px_0_var(--color-night)]`;
export const switchPlain = `${switchBase} min-h-[4.25rem] bg-snow text-[1.375rem] shadow-[0_5px_0_var(--color-night)]`;

export const input =
  "w-full min-h-[3.1rem] px-[0.8rem] py-[0.55rem] border-2 border-night rounded-[10px] bg-snow text-night";
export const inputShort = `${input} max-w-[9rem]`;

export const panel = "bg-snow border-2 border-night rounded-2xl px-6 py-7";
export const panelHeading = "mb-5";

export const field = "mb-[1.4rem]";
export const fieldLabel = "block font-bold mb-[0.35rem]";
export const hint = "mt-[0.35rem] text-base text-slate";

export const linkRow = "flex flex-col wide:flex-row gap-[0.6rem] items-stretch";

export const pageWrap = "max-w-[62rem] mx-auto px-5 pt-6 pb-16";
export const wordmark = "inline-block font-bold text-[1.125rem] no-underline";

/** Something went wrong. Ember is kept for problems and a missed check-in only. */
export function Problem({ children, className = "", alert = true }: { children: ReactNode; className?: string; alert?: boolean }) {
  return (
    <p role={alert ? "alert" : undefined} className={`px-4 py-[0.8rem] border-l-6 border-ember bg-ember-soft ${className}`}>
      {children}
    </p>
  );
}

export function Notice({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`px-4 py-[0.8rem] border-l-6 border-lamp bg-lamp-soft ${className}`}>{children}</p>;
}

/** "Copy link", then "Copied" (or how to copy by hand), then back after 2.5 seconds. */
export function CopyButton({ text }: { text: () => string }) {
  const [label, setLabel] = useState("Copy link");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      className={buttonQuiet}
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text());
          setLabel("Copied");
        } catch {
          setLabel("Select and copy the link");
        }
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setLabel("Copy link"), 2500);
      }}
    >
      {label}
    </button>
  );
}
