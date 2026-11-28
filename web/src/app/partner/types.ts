/** Shapes returned by the food-partner database functions. */

export type EventFacts = {
  tournament_id: string; tournament: string; starts_on: string; ends_on: string; venue: string; status: string;
  host: string; players: number; other_stalls: string[];
};

export type PartnerProfile = {
  id: string; name: string; area: string; cuisines: string[]; phone: string | null; upi_id: string | null;
  pay_upi: boolean; pay_counter: boolean; verified: boolean;
};
export type PartnerItem = { id: string; name: string; description: string; section: string; veg: boolean; price: number; sort: number };

export type Dashboard = {
  partner: PartnerProfile;
  items: PartnerItem[];
  invites: (EventFacts & { id: string; code: string; note: string; expires_at: string })[];
  stalls: (EventFacts & {
    id: string; accepting: boolean; paused_by_host: boolean; removed: boolean;
    items: number; orders: number; sales: number; open: number; staff_pin: boolean;
  })[];
};

export type InviteView = EventFacts & {
  id: string; status: "pending" | "accepted" | "declined" | "cancelled" | "expired"; note: string; place: string;
  expires_at: string; reason: string | null; for_other_partner: boolean;
  me: null | { id: string; name: string; upi_id: string | null; items: { id: string; name: string; section: string; price: number; veg: boolean }[] };
};
