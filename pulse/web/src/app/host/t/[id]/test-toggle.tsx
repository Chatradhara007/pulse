"use client";

import { useRpc } from "@/lib/use-rpc";

/** Mark or unmark a tournament as a test event (hidden from public pages, never deleted). */
export function TestToggle({ tournamentId, isTest }: { tournamentId: string; isTest: boolean }) {
  const { run, busy, error } = useRpc();
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button type="button" disabled={!!busy}
        onClick={() => run("set_tournament_test", { p_tournament: tournamentId, p_is_test: !isTest })}
        className="inline-flex min-h-11 items-center rounded-[10px] border border-dashed border-line px-3.5 text-sm font-semibold text-ink-2 hover:text-ink disabled:opacity-50"
        title={isTest ? "Show this event on public pages again" : "Hide this event from public pages (nothing is deleted)"}>
        {busy ? "Saving…" : isTest ? "Test event · make public" : "Mark as test"}
      </button>
      {error && <span className="text-xs text-danger">{error}</span>}
    </span>
  );
}
