"use client";

import { useState } from "react";
import { cx } from "@/components/ui";
import { PickleballForm } from "../pickleball-form";
import { TournamentForm } from "../tournament-form";

/** "Which sport?" first. Padel opens the existing form unchanged; pickleball and badminton share the game form. */
export function SportChooser({ initial }: { initial: "padel" | "pickleball" | "badminton" }) {
  const [sport, setSport] = useState(initial);
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Sport">
        {([
          ["padel", "Padel", "Doubles, sets and games"],
          ["pickleball", "Pickleball", "Games to 11, 15 or 21"],
          ["badminton", "Badminton", "Best of 3 games to 21"],
        ] as const).map(([k, name, sub]) => (
          <button key={k} type="button" role="radio" aria-checked={sport === k} onClick={() => setSport(k)}
            className={cx("rounded-2xl border-2 bg-surface p-5 text-left transition",
              sport === k ? (k === "padel" ? "border-brand" : "border-lv-pro") : "border-line hover:border-ink-3")}>
            <span className="flex items-center gap-2 text-xl font-bold">{name}
              {k === "badminton" && <span className="rounded-full bg-lv-pro px-2 py-0.5 text-[11px] font-bold text-bg">New</span>}</span>
            <span className="mt-1 block text-sm text-ink-2">{sub}</span>
          </button>
        ))}
      </div>
      {sport === "padel" ? <div className="max-w-3xl"><TournamentForm /></div> : <PickleballForm key={sport} sport={sport} />}
    </div>
  );
}
