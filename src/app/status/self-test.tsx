"use client";
import { useActionState } from "react";
import { runSelfTest } from "./actions";

export function SelfTest() {
  const [result, run, pending] = useActionState(runSelfTest, null);
  return (
    <form action={run} className="mt-8 flex flex-wrap items-center gap-4">
      <button disabled={pending} className="rounded border border-ink px-4 py-2 font-medium disabled:opacity-50">
        {pending ? "Testing…" : "Run hash self-test"}
      </button>
      <p role="status" aria-live="polite">
        {result &&
          (result.ok ? (
            <span className="text-success">Pass: SHA-256 matches and a changed file is caught.</span>
          ) : (
            <span className="text-error">
              Fail (known digest {String(result.known)}, untouched {String(result.untouched)}, tamper caught {String(result.tamperCaught)})
            </span>
          ))}
      </p>
    </form>
  );
}
