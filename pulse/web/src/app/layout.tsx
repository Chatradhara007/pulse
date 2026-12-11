import type { Metadata, Viewport } from "next";
import { Inter, Oswald } from "next/font/google";
import { cookies } from "next/headers";
import { Footer } from "@/components/footer";
import { BottomNav, TopNav } from "@/components/nav";
import { createClient } from "@/lib/supabase/server";
import { getWhoami } from "@/lib/auth";
import "./globals.css";

// Inter for all text; Oswald (tall, condensed) for scores, ratings and stat numbers.
const body = Inter({ variable: "--font-body", subsets: ["latin"], display: "swap" });
const scoreFace = Oswald({ variable: "--font-score-face", subsets: ["latin"], weight: ["500", "600", "700"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "PULSE Padel — live scores & results, Hyderabad", template: "%s · PULSE Padel" },
  description: "Live scores, draws and results for padel in Hyderabad.",
};

/** Same look on every device: dark unless the person switched to light. */
async function theme(): Promise<"dark" | "light"> {
  return (await cookies()).get("theme")?.value === "light" ? "light" : "dark";
}

export async function generateViewport(): Promise<Viewport> {
  return { themeColor: (await theme()) === "light" ? "#ffffff" : "#131c1a" };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [me, mode] = await Promise.all([getWhoami(), theme()]);
  const unread = me.player_id
    ? ((await (await createClient()).from("notifications").select("id", { count: "exact", head: true }).is("read_at", null)).count ?? 0)
    : 0;
  return (
    <html lang="en-IN" data-theme={mode} className={`${body.variable} ${scoreFace.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <TopNav theme={mode} isHost={me.is_host} isAdmin={me.is_admin} isScorer={me.is_scorer} isFoodPartner={!!me.is_food_partner} signedIn={me.signed_in} unread={unread} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-12 md:px-6 md:pb-16">{children}</main>
        <Footer />
        <BottomNav />
      </body>
    </html>
  );
}
