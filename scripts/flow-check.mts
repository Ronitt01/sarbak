// Runs the PRD demo story through the engine with no keys: npm run check
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bbd-flow-"));
delete process.env.SARVAM_API_KEY;

const { handle, ensureGreeting, listMessages, currentStep, notifyOutcome } = await import("../src/lib/chat/engine");
const { db } = await import("../src/lib/db");
const { sha256, verifyItem } = await import("../src/lib/evidence");
const { readSample } = await import("../src/lib/screenshots");

let n = 0;
const send = (text: string, kind: "chip" | "text" | "button" | "voice" = "chip", extra = {}) =>
  handle({ clientMsgId: `m${++n}`, kind, text, ...extra });
const last = (msgs: { role: string; text: string }[]) => msgs.filter((m) => m.role === "bot").at(-1)!.text;
const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;

ensureGreeting();
assert.match(listMessages()[0].text, /నమస్తే/); // Ravi's language is Telugu

// Nothing is saved before consent.
const early = await send("Main Ravi, QuickBasket, Kondapur store.");
assert.equal(early[0].ephemeral, true);
assert.equal(count("items"), 0);
assert.equal(listMessages().filter((m) => m.role === "rider").length, 0);

await send("Haan");
assert.equal(currentStep(), "profile");
let out = await send("Main Ravi, QuickBasket, Kondapur store.");
assert.match(out.at(-1)!.text_en ?? out.at(-1)!.text, /Ravi, QuickBasket, Kondapur\. Correct\?/);
await send("Haan");
assert.equal(currentStep(), "ready");

// Accent case: one missing field gets one question.
// (covered by profile flow; here check noise) Noisy note x2 -> repeat request, then buttons.
out = await send("", "voice", { audio: { bytes: new TextEncoder().encode("hiss"), mime: "audio/webm" } });
assert.match(out.at(-1)!.text_en!, /couldn't hear that clearly/);
out = await send("", "voice", { audio: { bytes: new TextEncoder().encode("hiss2"), mime: "audio/webm" } });
assert.equal(out.at(-1)!.cards[0].kind, "buttons");

// Retry produces a receipt with the correct SHA-256 of the audio bytes.
const audio = new TextEncoder().encode("pretend opus audio");
out = await send("Customer not delivered ani complaint chesaru, but nenu gate daggara security ki ichanu, 9:40 ki.", "voice",
  { audio: { bytes: audio, mime: "audio/webm;codecs=opus" } });
const receipt = out.flatMap((m) => m.cards).find((c) => c.kind === "receipt")!;
assert.equal(receipt.kind === "receipt" && receipt.sha8, sha256(audio).slice(0, 8));
const statementId = receipt.kind === "receipt" ? receipt.itemId : "";
assert.equal(statementId, "BBD-0414"); // two noisy notes were kept first
assert.equal(currentStep(), "readback");
assert.match(last(out), /9:40/);
await send("Haan, correct");

// Mismatch: 9:40 said vs 9:55 PM on the screenshot; the answer becomes a linked correction.
out = await handle({ clientMsgId: `m${++n}`, kind: "screenshot", image: { bytes: readSample("order-qb-48213"), ext: "svg" } });
assert.equal(currentStep(), "mismatch");
assert.match(out.at(-1)!.text_en!, /You said 9:40\. The screenshot shows 9:55 PM/);
out = await send("9:55 PM", "button");
const fix = db.prepare("SELECT * FROM items WHERE type = 'correction'").get() as { corrects_item: string };
assert.equal(fix.corrects_item, statementId);
assert.equal(verifyItem(statementId)!.ok, true, "original untouched");

// Block flow: three questions, then the Telangana rule check.
await send("ID block ho gaya, koi notice nahi aaya.");
assert.equal(currentStep(), "block_when");
await send("Aaj subah 8 baje");
assert.equal(currentStep(), "block_why");
await send("Nahi, kuch nahi bataya");
out = await send("Nahi, koi warning nahi");
assert.match(out.at(-1)!.text_en!, /No notice found\. This may go against Telangana's law/);

// "file it" mid-sentence is not the command.
out = await send("main file it karna chahta hoon kal");
assert.notEqual(currentStep(), "confirm_share");

// No share without yes.
out = await send("File it");
assert.equal(currentStep(), "confirm_share");
assert.equal(out.at(-1)!.cards[0].kind, "summary");
await send("No");
assert.equal(count("cases"), 0, "no case without an explicit yes");

await send("File it");
const yesId = `m${++n}`;
out = await handle({ clientMsgId: yesId, kind: "chip", text: "Haan" });
assert.match(out.at(-1)!.text_en!, /Sent to your union\. Case CASE-0031\./);
const c = db.prepare("SELECT * FROM cases").get() as { id: string; pdf_path: string; status: string; type: string };
assert.equal(c.status, "sent");
assert.equal(c.type, "block");
assert.ok(fs.statSync(c.pdf_path).size > 5000, "PDF written");
assert.ok(count("case_items") >= 4);

// Duplicate send stores once.
const before = [count("messages"), count("items"), count("cases")];
await handle({ clientMsgId: yesId, kind: "chip", text: "Haan" });
assert.deepEqual([count("messages"), count("items"), count("cases")], before);

// ---- union side ----
const { listCases, impact, getCase, markInReview, recordOutcome, OutcomeError } = await import("../src/lib/union");
assert.deepEqual(listCases().map((x) => x.id), [c.id], "filed case is in the inbox");
assert.deepEqual({ ...impact() }, { filed: 1, restored: 0, recovered: 0 });
markInReview(c.id);
assert.equal(getCase(c.id)!.c.status, "in review");

// Tamper check: every item verifies untouched; changing one stored file makes only that one fail.
const caseItems = getCase(c.id)!.items;
assert.ok(caseItems.every((i) => verifyItem(i.id)!.ok), "untouched evidence verifies");
const victim = caseItems.find((i) => i.type === "screenshot")!;
const original = fs.readFileSync(victim.file_path);
fs.writeFileSync(victim.file_path, Buffer.concat([original, Buffer.from(" ")]));
assert.equal(verifyItem(victim.id)!.ok, false, "changed file fails verify");
fs.writeFileSync(victim.file_path, original);
assert.equal(verifyItem(victim.id)!.ok, true, "restored bytes verify again");

assert.throws(() => recordOutcome(c.id, "pay recovered"), OutcomeError, "pay needs an amount");
recordOutcome(c.id, "ID restored");
assert.throws(() => recordOutcome(c.id, "rejected"), OutcomeError, "one outcome per case");
assert.equal(getCase(c.id)!.c.status, "resolved");
assert.deepEqual({ ...impact() }, { filed: 1, restored: 1, recovered: 0 });
assert.match(listMessages().at(-1)!.text_en ?? listMessages().at(-1)!.text, /Your ID is back/);
void notifyOutcome; // used by recordOutcome; kept in the import list for the engine API surface

// ---- Delivery Diary: photo + voice, sealed into the ledger ----
const { tick } = await import("../src/lib/chat/engine");
const { verifyChain } = await import("../src/lib/ledger");
const { readPhotoSample } = await import("../src/lib/screenshots");
const entries = () => db.prepare("SELECT * FROM entries ORDER BY seq").all() as
  { id: string; status: string; order_id: string | null; location_json: string | null; voice_item: string; photo_item: string | null }[];
const photo = (id: "handover-gate" | "handover-door" = "handover-door") =>
  handle({ clientMsgId: `m${++n}`, kind: "photo", image: { bytes: new Uint8Array(readPhotoSample(id)), ext: "svg" } });
const openBefore = (JSON.parse((db.prepare("SELECT pending_question FROM conversation_state").get() as { pending_question: string }).pending_question) as { open: string[] }).open.length;

// Voice first, then photo: sealed. A plain handover to the customer is not "risky", so no location question.
out = await send("Order 4822, customer ki direct ga ichanu.", "voice", { audio: { bytes: new TextEncoder().encode("note 4822"), mime: "audio/webm" } });
assert.match(out.at(-1)!.text_en!, /Now send the handover photo to seal Order 4822/);
out = await photo();
assert.match(out.at(-1)!.text_en!, /^Order 4822 sealed · .* · SRB-0001\.$/);
assert.equal(out.at(-1)!.cards[0].kind, "seal");
assert.deepEqual(entries().map((e) => [e.id, e.status, e.order_id]), [["SRB-0001", "sealed", "4822"]]);

// Photo first, then a note left with security: SARBAK asks for location once, and it is part of the sealed entry.
out = await photo("handover-gate");
assert.match(out.at(-1)!.text_en!, /Photo saved\. Now say what happened/);
out = await send("Order 4821, gate 3 security ko diya.");
assert.equal(out.at(-1)!.cards[0].kind, "location");
out = await handle({ clientMsgId: `m${++n}`, kind: "location", location: { lat: 17.4663, lon: 78.3647, accuracy: 18 } });
assert.match(out.at(-1)!.text_en!, /Order 4821 sealed/);
assert.equal(JSON.parse(entries()[1].location_json!).lat, 17.4663);

// An unclear voice note right after a photo still seals: the audio is the evidence.
await photo();
out = await send("", "voice", { audio: { bytes: new TextEncoder().encode("wind noise"), mime: "audio/webm" } });
assert.match(out.at(-1)!.text_en!, /this delivery sealed|Delivery sealed|sealed ·/i);
assert.equal(entries().length, 3);

// No photo: one reminder after 3 minutes, then kept as voice only (never deleted).
await send("Order 4824, neighbour ko de diya.");
const age = (mins: number) => {
  const row = db.prepare("SELECT pending_question FROM conversation_state").get() as { pending_question: string };
  const s = JSON.parse(row.pending_question);
  s.diary.since = new Date(Date.now() - mins * 60_000).toISOString();
  db.prepare("UPDATE conversation_state SET pending_question = ?").run(JSON.stringify(s));
};
age(4); tick();
assert.match(listMessages().at(-1)!.text_en!, /Send the handover photo now to seal Order 4824/);
age(4); tick();
assert.match(listMessages().at(-1)!.text_en!, /saved as voice only, not sealed \(SRB-0004\)/);
assert.deepEqual(entries().map((e) => e.status), ["sealed", "sealed", "sealed", "voice only"]);
tick(); // nothing pending: no extra message
assert.match(listMessages().at(-1)!.text_en!, /voice only/);

// The chain over all four entries is intact, and diary items never leak into the next complaint's evidence list.
assert.equal(verifyChain().ok, true);
const openAfter = (JSON.parse((db.prepare("SELECT pending_question FROM conversation_state").get() as { pending_question: string }).pending_question) as { open: string[] }).open.length;
assert.equal(openAfter, openBefore, "diary notes stay in the ledger, not in the open complaint");

// Complaints still go to the complaint flow, not the diary.
await send("ID block ho gaya, koi notice nahi aaya.");
assert.equal(currentStep(), "block_when");

// ---- Case builder pulls the black box for the block day and the day before ----
out = await send("Aaj subah 8 baje");
const found = out.at(-1)!;
assert.match(found.text_en!, /Your black box has deliveries from .*: 4 in all, 3 sealed\. Did they tell you why\?/);
const proofCard = found.cards.find((x) => x.kind === "proof");
assert.ok(proofCard && proofCard.kind === "proof");
assert.deepEqual(proofCard.entries.map((e) => [e.id, e.status]),
  [["SRB-0001", "sealed"], ["SRB-0002", "sealed"], ["SRB-0003", "sealed"], ["SRB-0004", "voice only"]]);
assert.equal(proofCard.entries[1].located, true);
await send("Nahi, kuch nahi bataya");
await send("Nahi, koi warning nahi");
out = await send("File it");
const summaryCard = out.at(-1)!.cards.find((x) => x.kind === "summary");
assert.ok(summaryCard && summaryCard.kind === "summary");
assert.match(summaryCard.lines[2].en, /Black box: SRB-0001, SRB-0002, SRB-0003, SRB-0004 \(3 sealed\)\./);
out = await send("Haan");
assert.match(out.at(-1)!.text_en!, /Case CASE-0032/);
const c2 = getCase("CASE-0032")!;
assert.deepEqual(c2.facts.block!.entries, ["SRB-0001", "SRB-0002", "SRB-0003", "SRB-0004"]);
const proofItems = (db.prepare("SELECT voice_item, photo_item FROM entries").all() as { voice_item: string; photo_item: string | null }[])
  .flatMap((e) => [e.voice_item, e.photo_item]).filter(Boolean);
const linked = new Set(c2.items.map((i) => i.id));
assert.ok(proofItems.every((id) => linked.has(id!)), "every sealed photo and note travels with the case");
assert.ok(fs.statSync(c2.c.pdf_path!).size > 5000);

// A block days later finds nothing, and says so instead of guessing.
await send("ID block ho gaya");
out = await send("5 din pehle");
assert.match(out.at(-1)!.text_en ?? out.at(-1)!.text, /Your black box has no deliveries from/);

fs.copyFileSync(c.pdf_path, path.join("tmp", "CASE-0031.pdf"));
fs.copyFileSync(c2.c.pdf_path!, path.join("tmp", "CASE-0032.pdf"));
console.log("flow check: all passed. PDFs copied to tmp/");
