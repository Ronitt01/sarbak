// Union side: the inbox, one case, and recording outcomes. Outcomes are recorded, not caused, by the app.
import { db } from "./db";
import type { Item } from "./evidence";
import type { Facts } from "./chat/extract";
import type { BlockFacts, RuleResult } from "./rules";
import { notifyOutcome } from "./chat/engine";
import { config } from "./config";
import { saveItem } from "./evidence";
import { SAMPLES, readSample } from "./screenshots";
import { pushToRider } from "./whatsapp";

export type Status = "draft" | "sent" | "in review" | "resolved";
export type OutcomeResult = "ID restored" | "pay recovered" | "rejected";

type CaseRow = {
  id: string; rider_id: string; type: "block" | "pay"; status: Status; facts_json: string;
  rule_version: string | null; created_at: string; pdf_path: string | null;
};
type RiderRow = { id: string; name: string | null; app: string | null; store: string | null; state: string; language: string };
export type Outcome = { result: OutcomeResult; amount_inr: number | null; recorded_at: string };
export type CaseFacts = { statement?: Facts; block?: BlockFacts & { entries?: string[] }; rule?: RuleResult };

export type InboxRow = CaseRow & {
  rider_name: string | null; rider_app: string | null; rider_store: string | null;
  item_count: number; result: OutcomeResult | null; amount_inr: number | null;
};

export function listCases(): InboxRow[] {
  return db.prepare(`
    SELECT c.*, r.name AS rider_name, r.app AS rider_app, r.store AS rider_store,
      (SELECT COUNT(*) FROM case_items ci WHERE ci.case_id = c.id) AS item_count,
      o.result, o.amount_inr
    FROM cases c JOIN riders r ON r.id = c.rider_id LEFT JOIN outcomes o ON o.case_id = c.id
    WHERE c.status != 'draft'
    ORDER BY (c.status = 'resolved'), c.created_at DESC`).all() as InboxRow[];
}

/** "We count outcomes, not complaints." */
export function impact() {
  return db.prepare(`
    SELECT (SELECT COUNT(*) FROM cases WHERE status != 'draft') AS filed,
      (SELECT COUNT(*) FROM outcomes WHERE result = 'ID restored') AS restored,
      (SELECT COALESCE(SUM(amount_inr), 0) FROM outcomes WHERE result = 'pay recovered') AS recovered`).get() as
    { filed: number; restored: number; recovered: number };
}

export function getCase(id: string) {
  const c = db.prepare("SELECT * FROM cases WHERE id = ?").get(id) as CaseRow | undefined;
  if (!c) return null;
  const rider = db.prepare("SELECT id, name, app, store, state, language FROM riders WHERE id = ?").get(c.rider_id) as RiderRow;
  const items = db.prepare(
    "SELECT i.* FROM items i JOIN case_items ci ON ci.item_id = i.id WHERE ci.case_id = ? ORDER BY i.received_at, i.id",
  ).all(id) as Item[];
  const outcome = (db.prepare("SELECT result, amount_inr, recorded_at FROM outcomes WHERE case_id = ?").get(id) as Outcome | undefined) ?? null;
  return { c, rider, items, outcome, facts: JSON.parse(c.facts_json) as CaseFacts };
}

/** Opening a sent case moves it to "in review" so the rider's union can see who has picked it up. */
export function markInReview(id: string) {
  db.prepare("UPDATE cases SET status = 'in review' WHERE id = ? AND status = 'sent'").run(id);
}

export class OutcomeError extends Error {}

export function recordOutcome(caseId: string, result: OutcomeResult, amount?: number) {
  const c = db.prepare("SELECT status FROM cases WHERE id = ?").get(caseId) as { status: Status } | undefined;
  if (!c) throw new OutcomeError("Case not found.");
  if (c.status === "draft") throw new OutcomeError("This case was never shared by the rider.");
  if (db.prepare("SELECT 1 FROM outcomes WHERE case_id = ?").get(caseId)) throw new OutcomeError("An outcome is already recorded for this case.");
  if (result === "pay recovered" && !(Number.isInteger(amount) && amount! > 0)) throw new OutcomeError("Enter the amount recovered in rupees.");
  const amountInr = result === "pay recovered" ? amount! : null;
  db.exec("BEGIN");
  try {
    db.prepare("INSERT INTO outcomes (case_id, result, amount_inr, recorded_at) VALUES (?,?,?,?)")
      .run(caseId, result, amountInr, new Date().toISOString());
    db.prepare("UPDATE cases SET status = 'resolved' WHERE id = ?").run(caseId);
    const msg = notifyOutcome(caseId, result, amountInr ?? undefined);
    db.exec("COMMIT");
    // After the commit: a WhatsApp failure must not undo the recorded outcome. The web chat sees it on its next poll.
    pushToRider([msg]).catch((e) => console.error("whatsapp outcome push failed", e));
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// ---- Group alerts: many riders at one store reporting the same pay cut ----

export type GroupAlert = { store: string; riders: number; rateOld: number; rateNew: number; since: string };

/** Same store, same old and new rate, read from screenshots. Counts riders, not forwards; never names anyone. */
export function groupAlerts(minRiders = 3): GroupAlert[] {
  return (db.prepare(`
    SELECT json_extract(facts_json, '$.store') AS store, json_extract(facts_json, '$.rateOld') AS rateOld,
      json_extract(facts_json, '$.rateNew') AS rateNew, COUNT(DISTINCT rider_id) AS riders, MIN(received_at) AS since
    FROM items
    WHERE type = 'screenshot' AND json_extract(facts_json, '$.rateNew') IS NOT NULL AND json_extract(facts_json, '$.store') IS NOT NULL
    GROUP BY store, rateOld, rateNew HAVING riders >= ? ORDER BY riders DESC`).all(minRiders) as GroupAlert[])
    .map((a) => ({ ...a }));
}

/** Demo only (mock mode): six Kondapur riders forwarded the same rate card since Monday; one forwarded it twice. */
export function ensureGroupSeed() {
  if (!config.mockMode || db.prepare("SELECT 1 FROM riders WHERE id LIKE 'kdp-%'").get()) return;
  const bytes = new Uint8Array(readSample("rate-card"));
  const ist = new Date(Date.now() + 330 * 60_000);
  const monday = new Date(ist);
  monday.setUTCDate(ist.getUTCDate() - ((ist.getUTCDay() + 6) % 7)); // this week's Monday, India time
  const day = monday.toISOString().slice(0, 10);
  const addRider = db.prepare("INSERT OR IGNORE INTO riders (id, name, app, store, state, language, consent_at) VALUES (?,?,?,?,?,?,?)");
  for (let i = 1; i <= 6; i++) {
    const id = `kdp-${i}`;
    addRider.run(id, null, "QuickBasket", "Kondapur", "Telangana", i % 2 ? "te" : "hi", `${day}T03:00:00.000Z`);
    for (let k = 0; k < (i === 3 ? 2 : 1); k++) {
      saveItem({
        riderId: id, type: "screenshot", bytes, ext: "svg", facts: SAMPLES["rate-card"].fields,
        receivedAt: new Date(`${day}T${String(10 + i).padStart(2, "0")}:${k ? "40" : "05"}:00+05:30`).toISOString(),
        clientMsgId: `seed-${id}-${k}`,
      });
    }
  }
}
