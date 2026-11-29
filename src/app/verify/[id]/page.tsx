import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fmtDateTime } from "@/lib/chat/strings";
import { verifyEntry } from "@/lib/ledger";
import { Icon } from "../../icons";

export async function generateMetadata({ params }: PageProps<"/verify/[id]">): Promise<Metadata> {
  return { title: `Verify ${(await params).id} · SARBAK`, robots: { index: false } };
}

// Public: anyone holding the QR code can check one entry. It shows existence, time and integrity only,
// never the photo, the voice note, the location or the rider's other deliveries.
export default async function VerifyPage({ params }: PageProps<"/verify/[id]">) {
  const { id } = await params;
  const link = /^SRB-\d{4,}$/.test(id) ? verifyEntry(id) : null;
  if (!link) notFound();
  const { entry: e, state } = link;
  const when = fmtDateTime(e.sealed_at);

  const verdict = {
    intact: { icon: "check", tone: "text-success", bg: "bg-success-soft border-success/40", title: `Intact. Unchanged since ${when}.` },
    broken: { icon: "x", tone: "text-error", bg: "bg-error-soft border-error/40", title: "Changed after it was recorded." },
    "after break": { icon: "x", tone: "text-warning", bg: "bg-receipt border-warning/50", title: "An earlier entry in the chain was changed, so this one can't be trusted on its own." },
  }[state];

  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 py-10 sm:py-16">
      <p className="text-sm text-ink-muted">
        <Link href="/" className="font-semibold text-ink">SARBAK</Link> · public entry check
      </p>
      <h1 className="mt-2 font-mono text-3xl font-semibold">{e.id}</h1>

      <div className={`mt-6 flex gap-3 rounded-xl border p-5 ${verdict.bg}`} role="status">
        <span className={verdict.tone}><Icon name={verdict.icon as "check" | "x"} size={28} /></span>
        <div>
          <p className={`text-lg font-semibold ${verdict.tone}`}>{verdict.title}</p>
          <p className="mt-1 text-sm">
            {state === "intact"
              ? "The photo, the voice note and the record are exactly as they were when SARBAK received them."
              : "SARBAK recomputed the fingerprints and they no longer match what was recorded. A person should look at the original evidence."}
          </p>
        </div>
      </div>

      <dl className="mt-6 grid grid-cols-[9rem_1fr] gap-x-4 gap-y-2 rounded-xl border border-line bg-surface p-5 text-sm">
        <dt className="text-ink-muted">Recorded</dt><dd>{when} (server time)</dd>
        <dt className="text-ink-muted">What it holds</dt>
        <dd>{e.status === "sealed" ? "Handover photo and voice note, sealed together" : "Voice note only (no photo arrived, so not sealed)"}</dd>
        <dt className="text-ink-muted">Order</dt><dd>{e.order_id ?? "Not given"}</dd>
        <dt className="text-ink-muted">Location</dt><dd>{e.location_json ? "Shared (not shown here)" : "Not shared"}</dd>
        <dt className="text-ink-muted">Position in chain</dt><dd>Entry {e.seq}</dd>
      </dl>

      <section className="mt-6 rounded-xl border border-line bg-surface p-5">
        <h2 className="text-sm font-medium text-ink-muted">Fingerprint (SHA-256)</h2>
        <p className="mt-2 font-mono text-sm break-all">
          <mark className="rounded bg-receipt px-0.5 font-semibold text-ink">{e.entry_hash.slice(0, 8)}</mark>{e.entry_hash.slice(8)}
        </p>
        <p className="mt-2 text-xs text-ink-muted">
          The highlighted start matches the receipt in the rider&apos;s own chat. If SARBAK ever changed this entry, that receipt would no longer match.
        </p>
        <h2 className="mt-4 text-sm font-medium text-ink-muted">Previous entry&apos;s fingerprint</h2>
        <p className="mt-1 font-mono text-xs break-all text-ink-muted">{e.prev_hash}</p>
      </section>

      <p className="mt-6 text-xs leading-relaxed text-ink-muted">
        This page proves only that this record existed at this time and has not been changed since. It does not prove what
        happened at the delivery; the union and the grievance committee decide that. It never shows the photo, the voice note,
        the location or any of the rider&apos;s other deliveries.
      </p>
    </main>
  );
}
