"use client";

import { useState } from "react";
import { Button, Card, Field, inputCls, Notice } from "@/components/ui";
import { useRpc } from "@/lib/use-rpc";

/** The host writes a message; every player registered for the tournament gets it as a notification. */
export function AnnounceForm({ tournamentId, entrants }: { tournamentId: string; entrants: number }) {
  const { run, busy, error } = useRpc();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  const [includeNew, setIncludeNew] = useState(true);

  async function send() {
    setSent(null);
    const r = await run("post_announcement", { p_tournament: tournamentId, p_title: title, p_body: body, p_include_new: includeNew });
    if (r.ok) { setSent(Number(r.data ?? 0)); setTitle(""); setBody(""); setIncludeNew(true); }
  }

  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="text-[17px] font-bold">Send an announcement</h2>
        <p className="text-sm text-ink-2">
          Goes to everyone registered ({entrants} {entrants === 1 ? "player" : "players"}) as a notification in Pulse,
          and stays on the tournament page for them to read again.
        </p>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {sent !== null && <Notice tone="brand">{sent === 0 ? "Posted. Players will get it when they register." : `Sent to ${sent} ${sent === 1 ? "player" : "players"}.`}</Notice>}
      <Field label="Title" hint={`${title.length}/80`}>
        <input className={inputCls} value={title} maxLength={80} placeholder="Day 1 moved to Court 4" onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Message" hint={`${body.length}/1000`}>
        <textarea className={`${inputCls} min-h-28`} value={body} maxLength={1000} placeholder="Matches start at 8:00 AM. Please arrive 20 minutes early."
          onChange={(e) => setBody(e.target.value)} />
      </Field>
      <label className="flex cursor-pointer items-center gap-4 rounded-xl border border-line px-4 py-3">
        <span className="min-w-0 flex-1">
          <b className="block text-[15px]">Also send to players who register later</b>
          <span className="text-sm text-ink-2">
            {includeNew ? "Everyone who joins this tournament from now on gets this message too." : "Only the players registered right now get this message."}
          </span>
        </span>
        <input type="checkbox" role="switch" className="peer sr-only" checked={includeNew} onChange={(e) => setIncludeNew(e.target.checked)} />
        <span aria-hidden className="relative h-7 w-12 shrink-0 rounded-full bg-line transition-colors peer-checked:bg-brand peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand after:absolute after:left-0.5 after:top-0.5 after:h-6 after:w-6 after:rounded-full after:bg-surface after:shadow after:transition-transform peer-checked:after:translate-x-5" />
      </label>
      <Button disabled={!!busy || !title.trim() || !body.trim() || (entrants === 0 && !includeNew)} onClick={() => void send()}>
        {busy ? "Sending…" : entrants === 0 && includeNew ? "Post announcement" : `Send to ${entrants} ${entrants === 1 ? "player" : "players"}`}
      </Button>
      {entrants === 0 && <p className="text-sm text-ink-3">{includeNew ? "Nobody has registered yet. They'll get this when they do." : "Nobody has registered yet, so there is no one to send to."}</p>}
    </Card>
  );
}
