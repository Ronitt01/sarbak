"use client";
import { useActionState } from "react";
import { restoreAction, tamperAction, type TamperState } from "../actions";

export function TamperControls({ broken }: { broken: boolean }) {
  const [tState, tamper, tPending] = useActionState<TamperState, FormData>(() => tamperAction(), null);
  const [rState, restore, rPending] = useActionState<TamperState, FormData>(() => restoreAction(), null);
  const state = rState ?? tState;
  return (
    <div className="rounded-xl border border-dashed border-warning/60 bg-receipt p-4">
      <p className="text-sm font-semibold">Live tamper demo</p>
      <p className="mt-1 text-sm text-ink-muted">
        Changes one byte of the oldest handover photo, the way a forged edit would. Restore puts the exact original back.
        Mock mode only.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <form action={tamper} onSubmit={(e) => { if (!window.confirm("Change one byte of the oldest sealed photo?")) e.preventDefault(); }}>
          <button disabled={tPending || broken} className="min-h-10 rounded-md bg-error px-4 text-sm font-medium text-surface disabled:opacity-40">
            Tamper with an entry
          </button>
        </form>
        <form action={restore}>
          <button disabled={rPending || !broken} className="min-h-10 rounded-md border border-ink px-4 text-sm font-medium disabled:opacity-40">
            Restore
          </button>
        </form>
      </div>
      <p role="status" aria-live="polite" className="mt-2 text-sm">
        {state && ("ok" in state ? <span>{state.ok}</span> : <span className="text-error">{state.error}</span>)}
      </p>
    </div>
  );
}
