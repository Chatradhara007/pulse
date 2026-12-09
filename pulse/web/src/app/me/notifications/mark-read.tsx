"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/** Marks everything shown as read once the page is open, then refreshes the bell count. */
export function MarkRead({ upto }: { upto: number }) {
  const router = useRouter();
  useEffect(() => {
    // a short pause so the new ones stay highlighted while they're read
    const t = setTimeout(() => {
      createClient().rpc("mark_notifications_read", { p_upto: upto }).then(() => router.refresh());
    }, 4000);
    return () => clearTimeout(t);
  }, [upto, router]);
  return null;
}
