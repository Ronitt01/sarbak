"use client";
import { useActionState } from "react";
import { outcomeAction, type OutcomeState } from "../../actions";

// Recording an outcome tells the rider and cannot be undone, so each button asks first.
const confirmFirst = (label: string, rider: string) => (e: React.MouseEvent<HTMLButtonElement>) => {
  if (!window.confirm(`Record "${label}"? ${rider} will be told in the chat, and this can't be changed.`)) e.preventDefault();
};

export function OutcomeForm({ caseId, rider }: { caseId: string; rider: string }) {
  const [state, action, pending] = useActionState<OutcomeState, FormData>(outcomeAction, null);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="caseId" value={caseId} />
      <button name="result" value="ID restored" disabled={pending} onClick={confirmFirst("ID restored", rider)}
        className="min-h-11 w-full rounded-md bg-success px-4 font-medium text-surface disabled:opacity-50">
        ID restored
      </button>
      <div className="flex gap-2">
        <label className="flex-1">
          <span className="sr-only">Amount recovered in rupees</span>
          <span className="flex h-11 items-center rounded-md border border-line bg-paper px-3 focus-within:border-ink">
            <span className="text-ink-muted" aria-hidden>₹</span>
            <input name="amount" inputMode="numeric" pattern="[0-9,]*" placeholder="Amount" disabled={pending}
              className="w-full bg-transparent px-2 text-[16px] outline-none" />
          </span>
        </label>
        <button name="result" value="pay recovered" disabled={pending} onClick={confirmFirst("Pay recovered", rider)}
          className="min-h-11 rounded-md border border-success px-4 font-medium text-success disabled:opacity-50">
          Pay recovered
        </button>
      </div>
      <button name="result" value="rejected" disabled={pending} onClick={confirmFirst("Rejected", rider)}
        className="min-h-11 w-full rounded-md border border-line px-4 text-sm font-medium text-ink-muted hover:border-ink disabled:opacity-50">
        Rejected
      </button>
      <p role="status" aria-live="polite" className="text-sm">
        {pending && <span className="text-ink-muted">Saving…</span>}
        {state && "error" in state && <span className="text-error">{state.error}</span>}
      </p>
    </form>
  );
}
