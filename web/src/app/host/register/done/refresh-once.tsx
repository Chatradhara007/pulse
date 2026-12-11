"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** The top bar comes from the layout, which is drawn alongside this page and
 *  can't see a plan switched on during this render. Refresh once (per checkout)
 *  so the bar shows Host and + New. */
export function RefreshOnce({ id }: { id: string }) {
  const router = useRouter();
  useEffect(() => {
    const key = `pulse-plan-shown-${id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    router.refresh();
  }, [id, router]);
  return null;
}
