"use client";

// The set-up page's working copy of the older person's button.

import { useState } from "react";
import { Window } from "./Window";
import { switchTry } from "./ui";

export function TryButton() {
  const [tried, setTried] = useState(false);
  return (
    <div className="text-center">
      <Window lit={tried} className="max-w-[15rem]" />
      <button className={switchTry} type="button" onClick={() => setTried(!tried)}>
        {tried ? "Turn the light off" : "I'm up and warm"}
      </button>
      <p className="mt-4 min-h-[3em] text-base text-slate">
        {tried
          ? "That's it. The light is on, and their family can see it."
          : "This is their whole page. Press the button to see what happens."}
      </p>
    </div>
  );
}
