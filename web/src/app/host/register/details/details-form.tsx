"use client";

import { useState } from "react";
import { Button, Card, Field, inputCls, Notice } from "@/components/ui";

/** Digits only, 10 of them. Accepts a pasted +91 / 91 / 0 prefix. */
const tenDigits = (v: string) => {
  let d = v.replace(/\D/g, "");
  if (v.trim().startsWith("+91") || (d.length === 12 && d.startsWith("91"))) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.slice(0, 10);
};

type Initial = { full_name: string; phone: string; club: string; city: string; usual_venue: string; gstin: string; billing_name: string } | null;

/** Saves the host details, then hands over to Razorpay (via /api/host/checkout). */
export function DetailsForm({ plan, email, initial }: { plan: string; email: string; initial: Initial }) {
  const [f, setF] = useState({
    full_name: initial?.full_name ?? "", phone: tenDigits(initial?.phone ?? ""), club: initial?.club ?? "", city: initial?.city ?? "Hyderabad",
    usual_venue: initial?.usual_venue ?? "", gstin: initial?.gstin ?? "", billing_name: initial?.billing_name ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null); setSaved(null);
    try {
      const res = await fetch("/api/host/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, ...f }),
      });
      const out = (await res.json()) as { url?: string; error?: string; saved?: boolean };
      if (out.url) { window.location.href = out.url; return; }
      if (out.saved) setSaved(out.error ?? "Your details are saved.");
      else setErr(out.error ?? "Something went wrong. Please try again.");
    } catch {
      setErr("Couldn't reach PULSE. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {err && <Notice tone="danger">{err}</Notice>}
      {saved && <Notice tone="brand" title="Details saved">{saved}</Notice>}

      <Card className="space-y-4 p-5 md:p-6">
        <p className="text-[17px] font-bold">About you</p>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Full name">
            <input className={inputCls} required minLength={2} maxLength={100} autoComplete="name" value={f.full_name} onChange={set("full_name")} />
          </Field>
          <Field label="WhatsApp number" hint="10 digits. Used for host support and payment receipts.">
            <span className="flex items-stretch gap-2">
              <span className="flex items-center rounded-[10px] border border-line bg-surface-2 px-3 text-ink-2" aria-hidden>+91</span>
              <input className={inputCls} required type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="9876543210"
                pattern="[0-9]{10}" title="Enter a 10-digit mobile number" value={f.phone}
                onChange={(e) => setF({ ...f, phone: tenDigits(e.target.value) })} />
            </span>
          </Field>
          <Field label="Gmail (host access goes here)">
            <input className={inputCls} value={email} readOnly disabled />
          </Field>
        </div>
      </Card>

      <Card className="space-y-4 p-5 md:p-6">
        <p className="text-[17px] font-bold">Your club</p>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Club or organisation">
            <input className={inputCls} required minLength={2} maxLength={120} autoComplete="organization" placeholder="e.g. The Rally Club"
              value={f.club} onChange={set("club")} />
          </Field>
          <Field label="City">
            <input className={inputCls} required minLength={2} maxLength={60} autoComplete="address-level2" value={f.city} onChange={set("city")} />
          </Field>
          <Field label="Usual venue" hint="Optional. Where you normally host.">
            <input className={inputCls} maxLength={120} placeholder="Club name, area" value={f.usual_venue} onChange={set("usual_venue")} />
          </Field>
        </div>
      </Card>

      <Card className="space-y-4 p-5 md:p-6">
        <div>
          <p className="text-[17px] font-bold">GST invoice <span className="text-sm font-normal text-ink-3">(optional)</span></p>
          <p className="text-sm text-ink-2">Only if you need a business invoice. Leave blank otherwise.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="GSTIN (optional)">
            <input className={inputCls} maxLength={15} placeholder="36ABCDE1234F1Z5" value={f.gstin}
              onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} />
          </Field>
          <Field label="Business name on invoice (optional)">
            <input className={inputCls} maxLength={120} value={f.billing_name} onChange={set("billing_name")} />
          </Field>
        </div>
      </Card>

      {/* Phones: short note above a full-width button, so the bar stays small and the text never
          gets squeezed into a narrow column. Wider screens: note and button side by side. */}
      <div className="sticky bottom-20 z-10 flex flex-col gap-2 rounded-2xl border border-line bg-surface p-3 shadow-lg md:bottom-4 md:flex-row md:items-center md:gap-3 md:p-4">
        <p className="text-center text-xs text-ink-2 md:min-w-0 md:flex-1 md:text-left md:text-sm">
          Next: secure payment with Razorpay.<span className="hidden md:inline"> You&apos;ll come straight back here.</span>
        </p>
        <Button type="submit" disabled={busy} className="w-full md:w-auto">{busy ? "Opening payment…" : "Continue to payment"}</Button>
      </div>
    </form>
  );
}
