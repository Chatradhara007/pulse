"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** Call a database function from a button: tracks busy/error, refreshes the
 *  page's server data on success. Every rule is checked by the database. */
export function useRpc() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (fn: string, args: Record<string, unknown>, opts: { refresh?: boolean; tag?: string } = {}) => {
    setBusy(opts.tag ?? fn);
    setError(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await createClient().rpc(fn as any, args as any);
    setBusy(null);
    if (error) { setError(error.message); return { ok: false as const, data: null }; }
    if (opts.refresh !== false) router.refresh();
    return { ok: true as const, data };
  }, [router]);

  return { run, busy, error, setError };
}
