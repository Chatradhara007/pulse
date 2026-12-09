import { notFound } from "next/navigation";
import { Empty, PageHeader } from "@/components/ui";
import type { FoodItem, FoodStall } from "@/lib/food";
import { createClient } from "@/lib/supabase/server";
import { FoodMenu } from "./menu";

export async function generateMetadata({ params }: PageProps<"/tournaments/[id]/food">) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("tournaments").select("name").eq("id", id).maybeSingle();
  return { title: data ? `Food · ${data.name}` : "Food" };
}

export default async function FoodPage({ params }: PageProps<"/tournaments/[id]/food">) {
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: t }, { data: stalls }] = await Promise.all([
    supabase.from("tournaments").select("id, name, status").eq("id", id).maybeSingle(),
    supabase.from("food_stalls").select("id, name, location, upi_id, accepting, pay_upi, pay_counter, delivery, delivery_fee, sort, food_items(id, name, description, section, veg, price, available, sort)")
      .eq("tournament_id", id).order("sort").order("created_at"),
  ]);
  if (!t) notFound();
  const { data: courts } = await supabase.from("tournament_courts").select("name").eq("tournament_id", id).order("sort");
  const list = ((stalls ?? []) as unknown as (FoodStall & { food_items: FoodItem[] })[])
    .map(({ food_items, ...s }) => ({ ...s, whatsapp: null, items: (food_items ?? []).sort((a, b) => a.sort - b.sort) }))
    .filter((s) => s.items.length);
  const closed = t.status === "submitted" || t.status === "cancelled";

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-32">
      <PageHeader title="Food & drinks" sub={t.name} back={{ href: `/tournaments/${t.id}`, label: "Back to the tournament" }} />
      {closed || !list.length ? (
        <Empty title={closed ? "Food ordering has closed" : "No menu yet"}>
          {closed ? "This event is over." : "The organiser hasn't added a food stall for this event yet."}
        </Empty>
      ) : (
        <FoodMenu tournamentId={t.id} stalls={list} courts={(courts ?? []).map((c) => c.name)} />
      )}
    </div>
  );
}
