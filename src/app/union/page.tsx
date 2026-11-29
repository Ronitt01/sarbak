import type { Metadata } from "next";
import Link from "next/link";
import { appMode } from "@/lib/config";
import { fmtDateTime } from "@/lib/chat/strings";
import { ensureGroupSeed, groupAlerts, impact, listCases, type CaseFacts } from "@/lib/union";
import { Icon } from "../icons";
import { AutoRefresh } from "./auto-refresh";
import { StatusBadge, caseType, outcomeLabel, rupees } from "./ui";

export const metadata: Metadata = { title: "Union inbox · SARBAK" };

export default function UnionInbox() {
  ensureGroupSeed(); // demo data for the group alert (mock mode only)
  const cases = listCases();
  const alerts = groupAlerts();
  const n = impact();
  const open = cases.filter((c) => c.status !== "resolved").length;

  return (
    <div className="flex-1">
      <AutoRefresh />
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3 sm:px-8">
          <Link href="/" className="font-semibold">SARBAK</Link>
          <span className="text-ink-muted">/</span>
          <span className="text-ink-muted">Union inbox</span>
          <span className="ml-auto hidden text-sm text-ink-muted sm:inline">Signed in as Salma, case-worker · {appMode()} mode</span>
          <Link href="/union/ledger" className="text-sm underline underline-offset-2">Ledger</Link>
          <Link href="/rider" className="text-sm underline underline-offset-2">Rider view</Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
        <section aria-labelledby="impact-h">
          <h1 id="impact-h" className="text-sm font-medium tracking-wide text-ink-muted uppercase">Outcomes, not complaints</h1>
          <dl className="mt-4 grid grid-cols-3 divide-x divide-line rounded-xl border border-line bg-surface">
            {[
              ["Cases filed", n.filed.toLocaleString("en-IN")],
              ["IDs restored", n.restored.toLocaleString("en-IN")],
              ["Recovered", rupees(n.recovered)],
            ].map(([label, value]) => (
              <div key={label} className="px-3 py-4 sm:px-6 sm:py-6">
                <dt className="text-xs text-ink-muted sm:text-sm">{label}</dt>
                <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums sm:text-4xl">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {alerts.length > 0 && (
          <section aria-labelledby="alerts-h" className="mt-10">
            <h2 id="alerts-h" className="text-xl font-semibold">Group alerts</h2>
            <ul className="mt-4 space-y-3">
              {alerts.map((a) => (
                <li key={`${a.store}-${a.rateOld}-${a.rateNew}`} className="rounded-xl border border-warning/50 bg-receipt p-5">
                  <p className="text-lg font-semibold">
                    {a.store} store: {a.riders} riders report the same pay cut since {new Date(a.since).toLocaleDateString("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" })}. Group case ready.
                  </p>
                  <p className="mt-1 text-sm text-ink-muted">
                    ₹{a.rateOld} → ₹{a.rateNew} per order. Matched from the values read off rate-card screenshots; a rider who
                    forwards it twice counts once. No rider names are shown.
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="cases-h" className="mt-10">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="cases-h" className="text-xl font-semibold">Cases</h2>
            <p className="text-sm text-ink-muted">{open} open · {cases.length - open} resolved</p>
          </div>

          {cases.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-line bg-surface px-6 py-12 text-center">
              <p className="font-medium">No cases yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-ink-muted">
                A case appears here when a rider says &ldquo;file it&rdquo; and agrees to share it with the union.
              </p>
              <Link href="/rider" className="mt-4 inline-block rounded-md border border-ink px-4 py-2 text-sm font-medium">Open the rider chat</Link>
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-xl border border-line bg-surface">
              <div className="hidden grid-cols-[8rem_1fr_9rem_7rem_9rem_1.5rem] gap-4 border-b border-line px-5 py-2.5 text-xs font-medium text-ink-muted md:grid" aria-hidden>
                <span>Case</span><span>Rider and issue</span><span>Filed</span><span>Evidence</span><span>Status</span><span />
              </div>
              <ul className="divide-y divide-line">
                {cases.map((c) => {
                  const facts = JSON.parse(c.facts_json) as CaseFacts;
                  const flagged = facts.rule?.verdict === "notice may be missing";
                  return (
                    <li key={c.id}>
                      <Link href={`/union/cases/${c.id}`}
                        className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-5 py-4 hover:bg-paper md:grid-cols-[8rem_1fr_9rem_7rem_9rem_1.5rem] md:items-center">
                        <span className="font-mono font-semibold">{c.id}</span>
                        <span className="col-start-1 md:col-start-auto">
                          <span className="block font-medium">{c.rider_name ?? "Unnamed rider"} · {c.rider_app ?? "?"} · {c.rider_store ?? "?"}</span>
                          <span className="block text-sm text-ink-muted">
                            {caseType(c.type)}
                            {flagged && <span className="text-warning"> · notice may be missing</span>}
                          </span>
                        </span>
                        <span className="col-start-1 text-sm text-ink-muted md:col-start-auto">{fmtDateTime(c.created_at)}</span>
                        <span className="col-start-1 text-sm text-ink-muted md:col-start-auto">{c.item_count} items</span>
                        <span className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto">
                          {c.result ? (
                            <span className="inline-flex items-center gap-1 text-sm font-semibold text-success">
                              <Icon name="check" size={15} /> {outcomeLabel(c.result, c.amount_inr)}
                            </span>
                          ) : <StatusBadge status={c.status} />}
                        </span>
                        <span className="hidden text-ink-muted md:block"><Icon name="next" size={18} /></span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
