"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, cx, Field, inputCls, Notice } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";

/** Agreeing to video stats, and taking it back. Nothing is ticked in advance. */
export function VideoChoice({ on, isMinor, guardian, isPublic }: { on: boolean; isMinor: boolean | null; guardian: string; isPublic: boolean }) {
  const router = useRouter();
  const [minor, setMinor] = useState(isMinor);
  const [name, setName] = useState(guardian);
  const [open, setOpen] = useState(isPublic);
  const [stopping, setStopping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function save(consent: boolean) {
    setBusy(true); setErr(null); setMsg(null);
    const { error } = await createClient().rpc("set_my_video_choice", {
      p_consent: consent, p_is_minor: minor ?? undefined, p_guardian_name: name.trim() || undefined, p_public: open && !minor,
    });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setStopping(false);
    setMsg(consent ? "Saved. Your video stats are on." : "Your video stats are off, and your stats and clips are deleted.");
    router.refresh();
  }

  return (
    <Card id="video" className="scroll-mt-24 space-y-4 p-5">
      <div>
        <h2 className="text-lg font-bold">Video stats</h2>
        <p className="mt-1 text-sm text-ink-2">Some matches are filmed. If you agree, PULSE uses the video to give you clips of your points, a heatmap and how far you ran.</p>
      </div>
      <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
        <li>We track where players stand on court. We don&apos;t use face recognition.</li>
        <li>Your stats and clips are seen by the four players and the host.</li>
        <li>Clips appear only if all four players agree.</li>
        <li>You can stop any time. Your stats and every clip you are in are then deleted.</li>
      </ul>
      {err && <Notice tone="danger">{err}</Notice>}
      {msg && <Notice tone="brand">{msg}</Notice>}

      <fieldset className="space-y-1.5">
        <legend className="text-sm font-semibold">Your age</legend>
        <div className="grid grid-cols-2 gap-2">
          {([[false, "18 or older"], [true, "Under 18"]] as const).map(([v, label]) => (
            <label key={label} className={cx("flex min-h-11 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-brand",
              minor === v ? "border-brand bg-brand-soft text-brand" : "border-line bg-surface")}>
              <input type="radio" name="age" className="sr-only" checked={minor === v} onChange={() => setMinor(v)} />{label}
            </label>
          ))}
        </div>
      </fieldset>
      {minor && (
        <Field label="Parent or guardian's full name" hint="They must have read this and agreed. Only you and PULSE can see the name.">
          <input className={inputCls} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Field>
      )}
      {minor === false && (
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--brand)]" checked={open} onChange={(e) => setOpen(e.target.checked)} />
          <span><b className="font-semibold">Also show my stats on my public profile</b><span className="block text-ink-3">Never the clips. Optional.</span></span>
        </label>
      )}

      {stopping ? (
        <div className="space-y-3 rounded-xl border border-danger/40 p-4">
          <p className="text-sm">This deletes your video stats and every clip you are in, for the other players too. It can&apos;t be undone.</p>
          <div className="flex gap-2">
            <Button variant="danger" disabled={busy} onClick={() => void save(false)}>Stop and delete</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setStopping(false)}>Keep</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={busy || minor === null || (minor && name.trim().length < 2)} onClick={() => void save(true)}>
            {busy ? "Saving…" : on ? "Save" : minor ? "My guardian and I agree" : "I agree, turn it on"}
          </Button>
          {on && <button type="button" className="text-sm font-semibold text-danger" onClick={() => setStopping(true)}>Stop and delete my video data</button>}
        </div>
      )}
    </Card>
  );
}
