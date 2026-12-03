"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Re-reads the page every 3 s for up to 3 minutes while the webhook lands. */
export function AutoRefresh() {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries >= 60) return;
    const t = setTimeout(() => { router.refresh(); setTries((n) => n + 1); }, 3000);
    return () => clearTimeout(t);
  }, [tries, router]);
  return tries >= 60
    ? <p className="text-sm font-semibold text-warn">This is taking longer than usual. We&apos;ll email you as soon as it&apos;s confirmed.</p>
    : null;
}
