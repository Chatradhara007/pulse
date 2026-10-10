"use client";

import { useState } from "react";
import { Button, Card, cx, Field, Notice } from "@/components/ui";
import { useRpc } from "@/lib/use-rpc";

const small = "rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm";

// "2026-10-10T08:25" in India time, for a datetime-local box
function istLocal(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const time = d.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
  return `${date}T${time}`;
}

/** Host only: change court, start time, round name and (before it starts) the teams.
 *  The database checks every rule (own event, same group, not started). */
export function MatchEditor(props: {
  matchId: string; status: string; started: boolean;
  court: string; scheduledAt: string | null; roundLabel: string | null;
  entryA: string | null; entryB: string | null;
  courts: string[]; teams: { id: string; name: string }[]; groupNote?: string | null;
}) {
  const { run, busy, error } = useRpc();
  const [court, setCourt] = useState(props.court);
  const [when, setWhen] = useState(istLocal(props.scheduledAt));
  const [label, setLabel] = useState(props.roundLabel ?? "");
  const [a, setA] = useState(props.entryA ?? "");
  const [b, setB] = useState(props.entryB ?? "");
  const [saved, setSaved] = useState(false);
  const teamsLocked = props.status !== "scheduled" || props.started;
  const courtOptions = [...new Set([...props.courts, ...(props.court ? [props.court] : [])])];

  const save = async () => {
    setSaved(false);
    const args: Record<string, unknown> = { p_match: props.matchId };
    if (court && court !== props.court) args.p_court = court;
    if (when && when !== istLocal(props.scheduledAt)) args.p_scheduled_at = new Date(`${when}:00+05:30`).toISOString();
    if (label.trim() && label.trim() !== (props.roundLabel ?? "")) args.p_round_label = label.trim();
    if (!teamsLocked && a && a !== props.entryA) args.p_entry_a = a;
    if (!teamsLocked && b && b !== props.entryB) args.p_entry_b = b;
    if (Object.keys(args).length === 1) return;
    const r = await run("host_edit_match", args);
    if (r.ok) setSaved(true);
  };

  return (
    <Card className="space-y-3 p-4 text-sm">
      <p className="font-semibold">Edit match <span className="font-normal text-ink-3">(host)</span></p>
      <div className="flex flex-wrap items-end gap-2">
        {courtOptions.length > 0 && (
          <Field label="Court">
            <select className={small} value={court} onChange={(e) => setCourt(e.target.value)}>
              {!court && <option value="">No court</option>}
              {courtOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        )}
        <Field label="Start (India time)">
          <input type="datetime-local" className={small} value={when} onChange={(e) => setWhen(e.target.value)} />
        </Field>
        <Field label="Round name">
          <input className={cx(small, "w-48")} maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Quarter-final 1" />
        </Field>
      </div>
      {teamsLocked ? (
        <p className="text-xs text-ink-3">Teams can&apos;t change once the match has started.</p>
      ) : (
        <div className="space-y-2">
          {props.groupNote && <p className="text-xs text-ink-3">{props.groupNote}</p>}
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Team A">
              <select className={cx(small, "max-w-72")} value={a} onChange={(e) => setA(e.target.value)}>
                {props.teams.map((t) => <option key={t.id} value={t.id} disabled={t.id === b}>{t.name}</option>)}
              </select>
            </Field>
            <span className="pb-2 text-ink-3">vs</span>
            <Field label="Team B">
              <select className={cx(small, "max-w-72")} value={b} onChange={(e) => setB(e.target.value)}>
                {props.teams.map((t) => <option key={t.id} value={t.id} disabled={t.id === a}>{t.name}</option>)}
              </select>
            </Field>
          </div>
        </div>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex items-center gap-3">
        <Button disabled={!!busy} onClick={save}>{busy ? "Saving…" : "Save changes"}</Button>
        {saved && <span className="text-sm text-brand">Saved. Everyone sees the change.</span>}
      </div>
    </Card>
  );
}
