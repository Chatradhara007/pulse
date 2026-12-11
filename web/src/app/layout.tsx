import type { Metadata, Viewport } from "next";
import { Inter, Oswald } from "next/font/google";
import { cookies } from "next/headers";
import { Footer } from "@/components/footer";
import { IntroLoader } from "@/components/intro-loader";
import { BottomNav, TopNav } from "@/components/nav";
import { NavDepthTracker } from "@/components/smart-back";
import { createClient } from "@/lib/supabase/server";
import { getUserId, getWhoami } from "@/lib/auth";
import "./globals.css";

// Inter for all text; Oswald (tall, condensed) for scores, ratings and stat numbers.
const body = Inter({ variable: "--font-body", subsets: ["latin"], display: "swap" });
const scoreFace = Oswald({ variable: "--font-score-face", subsets: ["latin"], weight: ["500", "600", "700"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "PULSE", template: "%s · PULSE" },
  description: "Tournaments, live scores and player ratings for padel, pickleball and badminton in Hyderabad.",
  applicationName: "PULSE",
};

/** Same look on every device: dark unless the person switched to light. */
async function theme(): Promise<"dark" | "light"> {
  return (await cookies()).get("theme")?.value === "light" ? "light" : "dark";
}

export async function generateViewport(): Promise<Viewport> {
  return { themeColor: (await theme()) === "light" ? "#ffffff" : "#131c1a" };
}

function initialsOf(name: string) {
  const parts = name.split("@")[0]!.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1]![0] : "")).toUpperCase() || "?";
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [me, mode, myName] = await Promise.all([
    getWhoami(),
    theme(),
    // the name behind the profile circle in the top bar
    getUserId().then(async (uid) => uid
      ? ((await (await createClient()).from("players").select("full_name").eq("user_id", uid).maybeSingle()).data?.full_name ?? null)
      : null),
  ]);
  const initials = initialsOf(myName ?? me.email ?? "");
  return (
    <html lang="en-IN" data-theme={mode} className={`${body.variable} ${scoreFace.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <IntroLoader />
        <TopNav theme={mode} isHost={me.is_host} isAdmin={me.is_admin} isScorer={me.is_scorer} isFoodPartner={!!me.is_food_partner} signedIn={me.signed_in} playerId={me.player_id} initials={initials} />
        {/* pb-24 clears the fixed BottomNav (min-h-14 + safe-area-inset-bottom on notched
            phones can run past 90px) so the last bit of content on a page isn't hidden behind it */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-24 md:px-6 md:pb-16">{children}</main>
        <Footer />
        <BottomNav />
        <NavDepthTracker />
      </body>
    </html>
  );
}
