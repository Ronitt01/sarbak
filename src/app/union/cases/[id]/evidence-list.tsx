"use client";
import { useState } from "react";
import { verifyAction, type VerifyState } from "../../actions";
import { Icon } from "../../../icons";

export type EvidenceRow = { id: string; type: string; received: string; sha256: string; corrects: string | null };

const TYPE: Record<string, string> = { voice: "Voice note", text: "Typed / demo phrase", screenshot: "Screenshot", correction: "Correction" };

export function EvidenceList({ rows }: { rows: EvidenceRow[] }) {
  const [results, setResults] = useState<Record<string, VerifyState | "checking">>({});

  const verify = async (id: string) => {
    setResults((r) => ({ ...r, [id]: "checking" }));
    const form = new FormData();
    form.set("id", id);
    let res: VerifyState;
    try {
      res = await verifyAction(null, form);
    } catch {
      res = { error: "Could not reach the server." };
    }
    setResults((r) => ({ ...r, [id]: res }));
  };

  const checked = rows.filter((r) => { const v = results[r.id]; return v && v !== "checking" && "ok" in v; });
  const passed = checked.filter((r) => (results[r.id] as { ok: boolean }).ok).length;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={() => rows.forEach((r) => verify(r.id))}
          className="inline-flex min-h-10 items-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-surface">
          <Icon name="lock" size={16} /> Verify all fingerprints
        </button>
        <p role="status" aria-live="polite" className="text-sm text-ink-muted">
          {checked.length > 0 && `${passed} of ${rows.length} match what arrived${passed < checked.length ? ` · ${checked.length - passed} changed` : ""}`}
        </p>
      </div>
      <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-surface">
        {rows.map((r) => {
          const v = results[r.id];
          return (
            <li key={r.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[7rem_1fr_auto] sm:items-center sm:gap-4">
              <span className="font-mono font-semibold">{r.id}</span>
              <span className="min-w-0">
                <span className="block text-sm">{TYPE[r.type] ?? r.type}{r.corrects && <span className="text-ink-muted"> · corrects {r.corrects}</span>} · received {r.received}</span>
                <span className="block truncate font-mono text-xs text-ink-muted" title={r.sha256}>SHA-256 {r.sha256}</span>
              </span>
              <span className="flex items-center gap-3 sm:justify-end">
                {v === "checking" && <span className="text-sm text-ink-muted">Checking…</span>}
                {v && v !== "checking" && "error" in v && <span className="text-sm text-error">{v.error}</span>}
                {v && v !== "checking" && "ok" in v && (v.ok ? (
                  <span className="inline-flex items-center gap-1 text-sm font-semibold text-success"><Icon name="check" size={16} /> Matches</span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-sm font-semibold text-error" title={`Now ${v.actual ?? "missing"}`}>
                    <Icon name="x" size={16} /> {v.actual ? "Changed since arrival" : "File missing"}
                  </span>
                ))}
                <button onClick={() => verify(r.id)} disabled={v === "checking"}
                  className="min-h-9 rounded-md border border-line px-3 text-sm font-medium hover:border-ink disabled:opacity-50"
                  aria-label={`Verify ${r.id}`}>
                  Verify
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
