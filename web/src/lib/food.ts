/** Food ordering: shared types and small helpers (pages + kitchen screen). */

export type FoodStall = {
  id: string; tournament_id?: string; name: string; location: string; upi_id: string | null; whatsapp: string | null;
  accepting: boolean; pay_upi: boolean; pay_counter: boolean; delivery: boolean; delivery_fee: number; sort?: number;
};
export type FoodItem = {
  id: string; stall_id?: string; name: string; description: string; section: string; veg: boolean;
  price: number; available: boolean; sort: number;
};
export type OrderLine = { item: string; name: string; price: number; qty: number; veg: boolean };
export type OrderStatus = "placed" | "accepted" | "preparing" | "ready" | "done" | "cancelled";
export type FoodOrder = {
  id: string; number: number; name: string; phone?: string; items: OrderLine[]; note: string;
  fulfilment: "pickup" | "court"; court: string | null; pay_mode: "upi" | "counter"; paid: boolean; total: number;
  status: OrderStatus; created_at: string; times: Partial<Record<OrderStatus, string>>;
};

/** "A27": short enough to shout across a counter. */
export const orderLabel = (n: number) => `A${n}`;
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export const STATUS_TEXT: Record<OrderStatus, string> = {
  placed: "Order placed", accepted: "Accepted", preparing: "Being prepared",
  ready: "Ready", done: "Done", cancelled: "Cancelled",
};

/** Opens GPay / PhonePe / Paytm with the stall's UPI ID and the amount filled in. */
export function upiLink(upiId: string, payee: string, amount: number, note: string) {
  const q = new URLSearchParams({ pa: upiId, pn: payee, am: amount.toFixed(2), cu: "INR", tn: note });
  return `upi://pay?${q.toString()}`;
}

/** WhatsApp chat link with a message filled in (number with country code, digits only). */
export function waLink(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "");
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

/** Sections in menu order (first appearance by sort). */
export function sections(items: { section: string; sort: number }[]) {
  const out: string[] = [];
  for (const i of [...items].sort((a, b) => a.sort - b.sort)) if (!out.includes(i.section)) out.push(i.section);
  return out;
}

export type MenuDraft = { name: string; price: number; section: string; veg: boolean; description?: string };

const NON_VEG = /\b(non[\s-]?veg|nv|chicken|mutton|lamb|egg|eggs|omelette|fish|prawns?|keema|beef|pork|bacon|ham|tuna|salami|pepperoni)\b/i;

/** Read a menu typed or pasted the way people send it on WhatsApp:
 *  a line without a price is a section heading; "Masala chai 40", "Masala chai - ₹40",
 *  "Masala chai, 40, Drinks" or "₹40 Masala chai" are items. Meat, egg and fish
 *  words (or "non veg") mark an item non-veg; "(veg)" forces veg. */
export function parseMenu(text: string): MenuDraft[] {
  const out: MenuDraft[] = [];
  let section = "Menu";
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/[•*_]+/g, " ").replace(/\s+/g, " ").trim();
    if (!line) continue;
    // a veg / non-veg marker anywhere ("… 280 (non veg)") is read first, then dropped
    const marker = line.match(/\((?:pure\s*)?((?:non[\s-]?)?veg)\)|\b(non[\s-]?veg)\b/i);
    const forced = marker ? !/non/i.test(marker[1] ?? marker[2] ?? "") : null;
    if (marker) line = line.replace(marker[0], " ").replace(/\s+/g, " ").trim();
    // "Name, 40, Section[, non-veg]" (comma form)
    const parts = line.split(",").map((x) => x.trim());
    if (parts.length >= 2 && /^(₹|rs\.?|inr)?\s*\d+(\.\d+)?\s*(\/-)?$/i.test(parts[1])) {
      const price = Math.round(Number(parts[1].replace(/[^\d.]/g, "")));
      const rest = parts.slice(2).join(" ");
      const kind = forced === null ? /non/i.test(rest) || NON_VEG.test(parts[0]) : !forced;
      const sec = parts[2] && !/^(non[\s-]?veg|veg)$/i.test(parts[2]) ? parts[2] : section;
      if (parts[0] && price > 0) out.push({ name: parts[0].slice(0, 60), price, section: sec.slice(0, 30), veg: !kind });
      continue;
    }
    // a price at the end ("… 40", "… ₹40", "… Rs. 40/-") or at the start ("₹40 …")
    const end = line.match(/^(.*?)[\s:.\-–—=|]*(?:₹|rs\.?|inr)?\s*(\d{1,6}(?:\.\d{1,2})?)\s*(?:\/-|rs|rupees)?$/i);
    const start = end ? null : line.match(/^(?:₹|rs\.?|inr)\s*(\d{1,6}(?:\.\d{1,2})?)[\s:.\-–—=|]+(.+)$/i);
    const name0 = end ? end[1] : start ? start[2] : null;
    const price = end ? Number(end[2]) : start ? Number(start[1]) : NaN;
    if (name0 !== null && name0.trim() && !/\d$/.test(name0.trim()) && price > 0 && price <= 20000) {
      const name = name0.trim().replace(/[\s:.\-–—=|]+$/, "").replace(/\s+/g, " ").trim();
      const veg = forced ?? !NON_VEG.test(name);
      if (name) out.push({ name: name.slice(0, 60), price: Math.round(price), section: section.slice(0, 30), veg });
      continue;
    }
    // no price: a section heading (short lines only)
    line = line.replace(/[:\-–—=]+$/, "").trim();
    if (line && line.length <= 30 && !/\d{2,}/.test(line)) {
      section = (line === line.toUpperCase() ? line.toLowerCase() : line).replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    }
  }
  return out;
}
