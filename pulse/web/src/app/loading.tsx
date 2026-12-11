/** Shown the moment a link is tapped, while the next page loads. */
export default function Loading() {
  return (
    <div className="space-y-4 pt-1" aria-busy="true" aria-label="Loading">
      <div className="h-1 w-full overflow-hidden rounded-full bg-surface-2">
        <div className="h-full w-1/3 animate-[pulse-load_1s_ease-in-out_infinite] rounded-full bg-brand" />
      </div>
      <div className="h-7 w-2/3 animate-pulse rounded-lg bg-surface-2" />
      <div className="h-4 w-1/2 animate-pulse rounded bg-surface-2" />
      <div className="space-y-2 pt-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl border border-line bg-surface" />
        ))}
      </div>
    </div>
  );
}
