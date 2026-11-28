"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, inputCls, Notice } from "@/components/ui";
import { safeNext } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/client";

export function RequestActions({ requestId, onDoneHref }: { requestId: string; onDoneHref?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  async function respond(accept: boolean) {
    setBusy(accept ? "accept" : "decline");
    setErr(null);
    const { data, error } = await createClient().rpc("respond_partner_request", { p_request: requestId, p_accept: accept });
    setBusy(null);
    if (error) { setErr(error.message); return; }
    setResult(data === "accepted" ? "You're registered! Confirmation emails are on their way." : "Declined. We've let them know.");
    if (onDoneHref) router.push(onDoneHref);
    router.refresh();
  }

  if (result) return <Notice tone="brand">{result}</Notice>;
  return (
    <div className="space-y-2">
      {err && <Notice tone="danger">{err}</Notice>}
      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => respond(true)} disabled={!!busy}>{busy === "accept" ? "Accepting…" : "Accept"}</Button>
        <Button variant="secondary" className="flex-1" onClick={() => respond(false)} disabled={!!busy}>
          {busy === "decline" ? "Declining…" : "Decline"}
        </Button>
      </div>
    </div>
  );
}

export function WithdrawButton({ entryId, label = "Withdraw" }: { entryId: string; label?: string }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    const { error } = await createClient().rpc("withdraw_entry", { p_entry: entryId });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    router.refresh();
  }

  if (err) return <p className="text-sm text-danger">{err}</p>;
  if (!confirm) return <button type="button" className="text-sm font-semibold text-danger" onClick={() => setConfirm(true)}>{label}</button>;
  return (
    <span className="flex items-center gap-2 text-sm">
      <span className="text-ink-2">Sure?</span>
      <button type="button" className="font-semibold text-danger" onClick={go} disabled={busy}>{busy ? "…" : "Yes, withdraw"}</button>
      <button type="button" className="text-ink-2" onClick={() => setConfirm(false)}>Keep</button>
    </span>
  );
}

export function ProfileForm({ initial, next, genderLocked }: {
  initial: { full_name: string; gender: "M" | "F" | null; phone: string; city: string; sports: string[] };
  next: string | null;
  genderLocked: boolean;
}) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.gender) { setErr("Please choose Men's or Women's."); return; }
    if (!f.sports.length) { setErr("Pick at least one sport: padel, pickleball or both."); return; }
    setBusy(true);
    setErr(null);
    const { error } = await createClient().rpc("complete_profile", {
      p_full_name: f.full_name, p_gender: f.gender, p_phone: f.phone, p_city: f.city,
    });
    if (error) { setBusy(false); setErr(error.message); return; }
    const sp = await createClient().rpc("set_my_sports", { p_sports: f.sports });
    setBusy(false);
    if (sp.error) { setErr(sp.error.message); return; }
    router.push(safeNext(next, "/me"));
    router.refresh();
  }

  return (
    <form onSubmit={save} className="space-y-4">
      {err && <Notice tone="danger">{err}</Notice>}
      <Field label="Full name" hint="As organisers know you. One account per person; duplicates get merged.">
        <input className={inputCls} required minLength={2} maxLength={80} autoComplete="name"
          value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
      </Field>
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-semibold">Plays in</legend>
        <div className="grid grid-cols-2 gap-2">
          {([["M", "Men's"], ["F", "Women's"]] as const).map(([g, label]) => (
            <label key={g} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold ${
              f.gender === g ? "border-brand bg-brand-soft text-brand" : "border-line bg-surface"} ${genderLocked ? "cursor-not-allowed opacity-70" : ""}`}>
              <input type="radio" name="gender" value={g} className="sr-only" disabled={genderLocked}
                checked={f.gender === g} onChange={() => setF({ ...f, gender: g })} />
              {label}
            </label>
          ))}
        </div>
        <p className="text-xs text-ink-3">{genderLocked ? "Only an admin can change this." : "Decides which categories you can enter. Mixed is open to both."}</p>
      </fieldset>
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-semibold">What do you play?</legend>
        <div className="grid grid-cols-2 gap-2">
          {([["padel", "Padel"], ["pickleball", "Pickleball"]] as const).map(([k, label]) => {
            const on = f.sports.includes(k);
            return (
              <button key={k} type="button" aria-pressed={on}
                onClick={() => setF({ ...f, sports: on ? f.sports.filter((x) => x !== k) : [...f.sports, k] })}
                className={`flex min-h-14 flex-col items-center justify-center rounded-xl border text-sm font-semibold ${
                  on ? "border-brand bg-brand-soft text-brand" : "border-line bg-surface"}`}>
                {label}<span className="text-[11px] font-medium">{on ? "✓ Selected" : "Tap to add"}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-ink-3">Pick one or both. Pickleball results never change your padel rating.</p>
      </fieldset>
      <Field label="Phone" hint="Only you, the hosts of events you enter, and the admin can see it.">
        <input className={inputCls} required inputMode="tel" autoComplete="tel" placeholder="98765 43210"
          value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      </Field>
      <Field label="City">
        <input className={inputCls} value={f.city} maxLength={60} onChange={(e) => setF({ ...f, city: e.target.value })} />
      </Field>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
    </form>
  );
}
