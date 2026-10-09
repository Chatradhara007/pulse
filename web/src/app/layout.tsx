import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { BottomNav, TopNav } from "@/components/nav";
import { getWhoami } from "@/lib/auth";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "PULSE Padel — Hyderabad ratings & tournaments", template: "%s · PULSE Padel" },
  description: "One fair padel rating for Hyderabad. Live scores, tournaments, player history.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#131c1a" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const me = await getWhoami();
  return (
    <html lang="en-IN" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <TopNav isHost={me.is_host} isAdmin={me.is_admin} isScorer={me.is_scorer} signedIn={me.signed_in} />
        <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-28 md:pb-12">{children}</main>
        <BottomNav />
      </body>
    </html>
  );
}
