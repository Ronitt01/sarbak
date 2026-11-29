import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatTime } from "@/lib/chat/extract";
import { fmtDate, fmtDateTime } from "@/lib/chat/strings";
import { redactPhones } from "@/lib/pdf";
import type { ScreenshotFields } from "@/lib/screenshots";
import { getCase, markInReview } from "@/lib/union";
import { verifyChain } from "@/lib/ledger";
import { Icon } from "../../../icons";
import { StatusBadge, caseType, outcomeLabel } from "../../ui";
import { EvidenceList } from "./evidence-list";
import { OutcomeForm } from "./outcome-form";

export async function generateMetadata({ params }: PageProps<"/union/cases/[id]">): Promise<Metadata> {
  return { title: `${(await params).id} · SARBAK` };
}

const LANG: Record<string, string> = { te: "Telugu", hi: "Hindi", en: "English" };

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <h2 className="text-lg font-semibold">{title}</h2>
      {note && <p className="mt-0.5 text-sm text-ink-muted">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Rows({ rows }: { rows: [string, string | undefined | null | false][] }) {
  const shown = rows.filter(([, v]) => v);
  if (!shown.length) return null;
  return (
    <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1.5 text-sm">
      {shown.map(([k, v]) => (
        <div key={k} className="contents"><dt className="text-ink-muted">{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}

export default async function CasePage({ params }: PageProps<"/union/cases/[id]">) {
  const { id } = await params;
  const data = getCase(id);
  if (!data) notFound();
  markInReview(id);
  const { c, rider, items, outcome, facts } = data;
  const status = c.status === "sent" ? "in review" : c.status;
  const s = facts.statement, b = facts.block, rule = facts.rule;
  // Black-box entries pulled for this case, with their live chain state.
  const chain = new Map(verifyChain().links.map((l) => [l.entry.id, l]));
  const proof = (b?.entries ?? []).map((id) => chain.get(id)).filter((l) => l !== undefined);
  const diaryItems = new Set(proof.flatMap((l) => [l.entry.voice_item, l.entry.photo_item]));
  const words = items.filter((i) => i.type !== "correction" && !diaryItems.has(i.id) && (i.transcript || i.type === "screenshot"));
  const corrections = items.filter((i) => i.type === "correction");
  const screenshots = items.filter((i) => i.type === "screenshot" && i.facts_json);
  const timeline = [
    ...items.map((i) => ({ at: i.received_at, text: `${i.id} received (${i.type})` })),
    { at: c.created_at, text: "Shared with the union by the rider" },
    ...(outcome ? [{ at: outcome.recorded_at, text: `Outcome recorded: ${outcomeLabel(outcome.result, outcome.amount_inr)}; rider notified` }] : []),
  ].sort((x, y) => x.at.localeCompare(y.at));
  const riderName = rider.name ?? "The rider";

  return (
    <div className="flex-1">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-8">
          <Link href="/union" className="inline-flex items-center gap-1 text-sm underline-offset-2 hover:underline">
            <Icon name="back" size={16} /> Inbox
          </Link>
          <span className="ml-auto hidden text-sm text-ink-muted sm:inline">Signed in as Salma, case-worker</span>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-8 lg:grid-cols-[1fr_22rem] lg:py-12">
        <div className="flex flex-wrap items-center gap-3 lg:col-span-2">
          <h1 className="font-mono text-3xl font-semibold">{c.id}</h1>
          <StatusBadge status={status} />
          <span className="text-ink-muted">{caseType(c.type)} · filed {fmtDateTime(c.created_at)}</span>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6 lg:order-2 lg:self-start">
          <div className="rounded-xl border border-line bg-surface p-5">
            <h2 className="text-sm font-medium text-ink-muted">Rider</h2>
            <p className="mt-1 text-lg font-semibold">{riderName}</p>
            <Rows rows={[["Platform", rider.app], ["Store", rider.store], ["State", rider.state], ["Speaks", LANG[rider.language] ?? rider.language]]} />
            <a href={`/api/cases/${c.id}/pdf`} target="_blank" rel="noopener"
              className="mt-4 flex min-h-11 items-center justify-center gap-2 rounded-md border border-ink text-sm font-medium hover:bg-ink hover:text-surface">
              <Icon name="download" size={16} /> Complaint PDF (English + {LANG[rider.language] ?? "rider's language"})
            </a>
          </div>

          {rule && (
            <div className="rounded-xl border border-line bg-surface p-5">
              <h2 className="text-sm font-medium text-ink-muted">Rule check · flag for review, not a verdict</h2>
              <p className={`mt-1 font-semibold ${rule.verdict === "notice may be missing" ? "text-warning" : ""}`}>
                {rule.verdict === "notice may be missing" ? "Notice may be missing" : "Needs human review"}
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                {rule.findings.map((f) => <li key={f}>{f}</li>)}
              </ul>
              <p className="mt-3 text-xs text-ink-muted">
                Rule pack {rule.state} {rule.ruleVersion}
                {rule.sourceUrl && <> · <a href={rule.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">source</a></>}
              </p>
            </div>
          )}

          <div className="rounded-xl border border-line bg-surface p-5">
            <h2 className="text-sm font-medium text-ink-muted">Outcome</h2>
            {outcome ? (
              <div className="mt-2">
                <p className="inline-flex items-center gap-2 text-lg font-semibold text-success">
                  <Icon name="check" /> {outcomeLabel(outcome.result, outcome.amount_inr)}
                </p>
                <p className="mt-1 text-sm text-ink-muted">Recorded {fmtDateTime(outcome.recorded_at)}. {riderName} was told in the chat.</p>
              </div>
            ) : (
              <div className="mt-3"><OutcomeForm caseId={c.id} rider={riderName} /></div>
            )}
          </div>
        </aside>

        <div className="min-w-0 lg:order-1">
          {proof.length > 0 && (
            <Section title="Sealed deliveries (black box)" note="Recorded at handover, before any complaint. Each entry carries the fingerprint of the one before it.">
              <ul className="space-y-3">
                {proof.map(({ entry: e, state }) => {
                  const note = items.find((i) => i.id === e.voice_item);
                  const loc = e.location_json ? (JSON.parse(e.location_json) as { lat: number; lon: number; accuracy?: number }) : null;
                  return (
                    <li key={e.id} className="grid gap-4 rounded-xl border border-line bg-surface p-4 sm:grid-cols-[7rem_1fr]">
                      {e.photo_item ? (
                        <a href={`/api/evidence/${e.photo_item}`} target="_blank" rel="noopener" className="block w-fit">
                          {/* eslint-disable-next-line @next/next/no-img-element -- evidence is shown byte-for-byte, not re-encoded */}
                          <img src={`/api/evidence/${e.photo_item}`} alt={`Handover photo for ${e.id}`} className="max-h-36 rounded-lg border border-line" />
                        </a>
                      ) : <p className="text-sm text-ink-muted">No photo</p>}
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold">{e.id}</span>
                          <span className="text-sm">{e.order_id ? `Order ${e.order_id}` : "No order number"} · {fmtDateTime(e.sealed_at)}</span>
                        </p>
                        <p className="mt-1 flex flex-wrap gap-2 text-xs font-semibold">
                          <span className={e.status === "sealed" ? "text-success" : "text-warning"}>{e.status === "sealed" ? "Sealed" : "Voice only, not sealed"}</span>
                          <span className={state === "intact" ? "text-success" : "text-error"}>
                            {state === "intact" ? "Chain intact" : state === "broken" ? "Chain broken here" : "After a broken link"}
                          </span>
                        </p>
                        {note?.transcript && <blockquote className="mt-2">&ldquo;{redactPhones(note.transcript)}&rdquo;</blockquote>}
                        {loc && <p className="mt-1 text-sm text-ink-muted">Location {loc.lat.toFixed(4)}, {loc.lon.toFixed(4)}{loc.accuracy ? ` (±${loc.accuracy} m)` : ""}</p>}
                        <p className="mt-1 truncate font-mono text-xs text-ink-muted" title={e.entry_hash}>Chain fingerprint {e.entry_hash}</p>
                        <a href={`/verify/${e.id}`} target="_blank" rel="noopener" className="mt-1 inline-block text-sm underline underline-offset-2">Public check page (what the QR code opens)</a>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}

          <Section title="Rider's own words" note="Exactly as received. Phone numbers are hidden.">
            <ul className="space-y-3">
              {words.map((i) => (
                <li key={i.id} className="rounded-xl border border-line bg-surface p-4">
                  <p className="font-mono text-xs text-ink-muted">{i.id} · {fmtDateTime(i.received_at)}</p>
                  {i.type === "voice" && <audio controls preload="none" src={`/api/evidence/${i.id}`} className="mt-2 h-9 w-full max-w-sm" aria-label={`Voice note ${i.id}`} />}
                  {i.type === "screenshot" && (
                    <a href={`/api/evidence/${i.id}`} target="_blank" rel="noopener" className="mt-2 block w-fit">
                      {/* eslint-disable-next-line @next/next/no-img-element -- evidence is shown byte-for-byte, not re-encoded */}
                      <img src={`/api/evidence/${i.id}`} alt={`Screenshot ${i.id}`} className="max-h-72 rounded-lg border border-line" />
                    </a>
                  )}
                  {i.transcript && <blockquote className="mt-2 text-lg leading-relaxed">&ldquo;{redactPhones(i.transcript)}&rdquo;</blockquote>}
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Machine-read facts" note="Read by software from the rider's words and screenshots. Check them against the evidence.">
            <div className="space-y-4 rounded-xl border border-line bg-surface p-4">
              <Rows rows={[
                ["Event", s?.event && { block: "ID blocked", pay: "Pay problem", delivery: "Delivery dispute" }[s.event]],
                ["Time", s?.time && formatTime(s.time)], ["Date", s?.date], ["Order ID", s?.orderId],
                ["Amount", s?.amount !== undefined && `₹${s.amount}`], ["Place", s?.places.join(", ")], ["People", s?.people.join(", ")],
                ["Blocked on", b && (b.blockedOn ? fmtDate(b.blockedOn, "en") : b.blockedOnText)],
                ["Reason given", b && (b.reasonGiven === false ? "No" : b.reasonGiven ? `Yes: ${redactPhones(b.reason ?? "")}` : "Unclear")],
                ["Warned before", b && (b.noticeGiven === false ? "No" : b.noticeGiven ? `Yes${b.noticeDate ? `, on ${fmtDate(b.noticeDate, "en")}` : ", date not given"}` : "Unclear")],
              ]} />
              {screenshots.map((i) => {
                const f = JSON.parse(i.facts_json!) as ScreenshotFields;
                return (
                  <div key={i.id} className="border-t border-line pt-3">
                    <p className="mb-1.5 text-xs font-medium text-ink-muted">From screenshot {i.id}</p>
                    <Rows rows={[["Order ID", f.orderId], ["Time", f.time && formatTime(f.time)], ["Status", f.status], ["Payout", f.payout !== undefined && `₹${f.payout}`], ["Reason", f.reason]]} />
                  </div>
                );
              })}
            </div>
          </Section>

          {corrections.length > 0 && (
            <Section title="Corrections" note="Originals are never changed. Each correction is a new item pointing to the one it corrects.">
              <ul className="space-y-2">
                {corrections.map((i) => (
                  <li key={i.id} className="rounded-xl border border-line bg-surface p-4 text-sm">
                    <span className="font-mono font-semibold">{i.id}</span> corrects <span className="font-mono">{i.corrects_item}</span>
                    <p className="mt-1">{redactPhones(i.transcript ?? "")}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Evidence and fingerprints" note="Verify re-reads each stored file and compares its SHA-256 with the one taken when it arrived.">
            <EvidenceList rows={items.map((i) => ({ id: i.id, type: i.type, received: fmtDateTime(i.received_at), sha256: i.sha256, corrects: i.corrects_item }))} />
          </Section>

          <Section title="Timeline">
            <ol className="space-y-2 border-l-2 border-line pl-4 text-sm">
              {timeline.map((e, n) => (
                <li key={n}><span className="text-ink-muted">{fmtDateTime(e.at)}</span> · {e.text}</li>
              ))}
            </ol>
          </Section>
        </div>
      </main>
    </div>
  );
}
