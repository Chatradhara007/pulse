import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Schibsted_Grotesk } from "next/font/google";
import { cookies } from "next/headers";
import { BottomNav, TopNav } from "@/components/nav";
import { getWhoami } from "@/lib/auth";
import "./globals.css";

const body = Schibsted_Grotesk({ variable: "--font-body", subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });
const scoreFace = Barlow_Condensed({ variable: "--font-score-face", subsets: ["latin"], weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "PULSE Padel — Hyderabad ratings & tournaments", template: "%s · PULSE Padel" },
  description: "One fair padel rating for Hyderabad. Live scores, tournaments, player history.",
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
  return (
    <html lang="en-IN" data-theme={mode} className={`${body.variable} ${scoreFace.variable} h-full antialiased`}>
      <body className="min-h-full">
        <TopNav theme={mode} isHost={me.is_host} isAdmin={me.is_admin} isScorer={me.is_scorer} isFoodPartner={!!me.is_food_partner} signedIn={me.signed_in} />
        <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-28 md:px-6 md:pb-14">{children}</main>
        <BottomNav />
      </body>
    </html>
  );
}
