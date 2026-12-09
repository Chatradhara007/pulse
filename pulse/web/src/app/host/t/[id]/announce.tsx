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

  async function send() {
    setSent(null);
    const r = await run("post_announcement", { p_tournament: tournamentId, p_title: title, p_body: body });
    if (r.ok) { setSent(Number(r.data ?? 0)); setTitle(""); setBody(""); }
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
      {sent !== null && <Notice tone="brand">Sent to {sent} {sent === 1 ? "player" : "players"}.</Notice>}
      <Field label="Title" hint={`${title.length}/80`}>
        <input className={inputCls} value={title} maxLength={80} placeholder="Day 1 moved to Court 4" onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Message" hint={`${body.length}/1000`}>
        <textarea className={`${inputCls} min-h-28`} value={body} maxLength={1000} placeholder="Matches start at 8:00 AM. Please arrive 20 minutes early."
          onChange={(e) => setBody(e.target.value)} />
      </Field>
      <Button disabled={!!busy || !title.trim() || !body.trim() || entrants === 0} onClick={() => void send()}>
        {busy ? "Sending…" : `Send to ${entrants} ${entrants === 1 ? "player" : "players"}`}
      </Button>
      {entrants === 0 && <p className="text-sm text-ink-3">Nobody has registered yet, so there is no one to send to.</p>}
    </Card>
  );
}
