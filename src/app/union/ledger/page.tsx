import type { Metadata } from "next";
import Link from "next/link";
import { config } from "@/lib/config";
import { fmtDateTime } from "@/lib/chat/strings";
import { verifyChain, type LinkState } from "@/lib/ledger";
import { Icon } from "../../icons";
import { TamperControls } from "./tamper-controls";

export const metadata: Metadata = { title: "Ledger · SARBAK" };

const STATE: Record<LinkState, { label: string; dot: string; text: string }> = {
  intact: { label: "Intact", dot: "bg-success", text: "text-success" },
  broken: { label: "Broken here", dot: "bg-error", text: "text-error" },
  "after break": { label: "After a broken link", dot: "bg-warning", text: "text-warning" },
};

export default function LedgerPage() {
  const { ok, firstBroken, links } = verifyChain();
  return (
    <div className="flex-1">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3 sm:px-8">
          <Link href="/union" className="inline-flex items-center gap-1 text-sm underline-offset-2 hover:underline">
            <Icon name="back" size={16} /> Inbox
          </Link>
          <span className="ml-auto hidden text-sm text-ink-muted sm:inline">Signed in as Salma, case-worker</span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-8 sm:py-12">
        <h1 className="text-2xl font-semibold">The black-box ledger</h1>
        <p className="mt-1 max-w-2xl text-ink-muted">
          Every sealed delivery carries the fingerprint of the one before it. Change any old entry, its photo or its voice
          note, and the chain breaks visibly from that link on.
        </p>

        <div role="status" className={`mt-6 flex items-center gap-3 rounded-xl border p-4 ${ok ? "border-success/40 bg-success-soft" : "border-error/40 bg-error-soft"}`}>
          <span className={ok ? "text-success" : "text-error"}><Icon name={ok ? "check" : "x"} size={24} /></span>
          <p className="font-semibold">
            {links.length === 0 ? "No entries yet. Seal a delivery in the rider chat." :
              ok ? `All ${links.length} entries intact.` : `Chain broken at ${firstBroken}. Entries after it can't be trusted on their own.`}
          </p>
        </div>

        {config.mockMode && links.some((l) => l.entry.photo_item) && (
          <div className="mt-4"><TamperControls broken={!ok} /></div>
        )}

        {links.length > 0 && (
          <ol className="mt-6 space-y-0">
            {links.map(({ entry: e, state, filesOk, rowOk, linkOk }, i) => {
              const s = STATE[state];
              return (
                <li key={e.id} className="relative flex gap-4 pb-5">
                  {i < links.length - 1 && <span aria-hidden className={`absolute top-4 left-[7px] h-full w-0.5 ${state === "intact" ? "bg-success/40" : "bg-error/40"}`} />}
                  <span aria-hidden className={`relative mt-1.5 size-4 shrink-0 rounded-full ring-4 ring-paper ${s.dot}`} />
                  <div className="min-w-0 flex-1 rounded-xl border border-line bg-surface p-4">
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-mono font-semibold">{e.id}</span>
                      <span className="text-sm">{e.order_id ? `Order ${e.order_id}` : "No order number"} · {fmtDateTime(e.sealed_at)}</span>
                      <span className={`text-sm font-semibold ${s.text}`}>{s.label}</span>
                    </p>
                    {state === "broken" && (
                      <p className="mt-1 text-sm text-error">
                        {[!filesOk && "a photo or voice file changed", !rowOk && "the record changed", !linkOk && "it no longer points at the entry before"].filter(Boolean).join("; ")}.
                      </p>
                    )}
                    <p className="mt-1 truncate font-mono text-xs text-ink-muted" title={e.entry_hash}>this {e.entry_hash}</p>
                    <p className="truncate font-mono text-xs text-ink-muted" title={e.prev_hash}>prev {e.prev_hash}</p>
                    <Link href={`/verify/${e.id}`} className="mt-1 inline-block text-xs underline underline-offset-2">Public check</Link>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </main>
    </div>
  );
}
