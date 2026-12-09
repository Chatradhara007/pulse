"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/** Clears the bell the moment the list opens and marks what's shown as read in the background.
 *  The list keeps its highlight until the next visit, so no page refresh is needed. */
export function MarkRead({ upto }: { upto: number }) {
  useEffect(() => {
    window.dispatchEvent(new Event("pulse:notifications-read"));
    void createClient().rpc("mark_notifications_read", { p_upto: upto });
  }, [upto]);
  return null;
}
