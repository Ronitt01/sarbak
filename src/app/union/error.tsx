"use client";

// retry() re-fetches the segment (Next 16.3+), so a passing database hiccup recovers without a full reload.
export default function UnionError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="mx-auto mt-16 max-w-md rounded-xl border border-line bg-surface p-6 text-center">
      <p className="font-medium">Couldn&apos;t load this page.</p>
      <p className="mt-1 text-sm text-ink-muted">No case data was changed.</p>
      <button onClick={() => retry()} className="mt-4 rounded-md border border-ink px-4 py-2 text-sm font-medium">Try again</button>
    </div>
  );
}
