// Self-check for the hash-chain ledger: npm run check (throwaway DATA_DIR).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bbd-ledger-"));

const { saveItem } = await import("../src/lib/evidence");
const { db } = await import("../src/lib/db");
const { sealEntry, verifyChain, tamperDemo, restoreTamper, getEntry, riderEntries, GENESIS } = await import("../src/lib/ledger");

const bytes = (s: string) => new TextEncoder().encode(s);
const item = (type: "voice" | "screenshot", s: string) =>
  saveItem({ riderId: "ravi", type, bytes: bytes(s), ext: type === "voice" ? "webm" : "jpg" }).id;

assert.throws(() => sealEntry({ riderId: "ravi" }), /needs a voice note or a photo/);
assert.deepEqual({ ...verifyChain() }, { ok: true, firstBroken: null, links: [] }, "empty chain is intact");

const a = sealEntry({ riderId: "ravi", orderId: "4819", voiceItem: item("voice", "v1"), photoItem: item("screenshot", "p1") });
const b = sealEntry({ riderId: "ravi", orderId: "4821", voiceItem: item("voice", "v2"), photoItem: item("screenshot", "p2"),
  location: { lat: 17.46, lon: 78.36, accuracy: 20 } });
const c = sealEntry({ riderId: "ravi", orderId: "4822", voiceItem: item("voice", "v3") }); // photo never came

assert.equal(a.id, "SRB-0001");
assert.equal(a.prev_hash, GENESIS);
assert.equal(b.prev_hash, a.entry_hash, "each entry points at the one before");
assert.equal(c.prev_hash, b.entry_hash);
assert.equal(a.status, "sealed");
assert.equal(c.status, "voice only");
assert.equal(verifyChain().ok, true);
assert.equal(riderEntries("ravi", a.sealed_at, c.sealed_at).length, 3);

// Live tamper demo: the oldest photo changes; the chain breaks at that link and everything after is suspect.
assert.equal(tamperDemo().entryId, a.id);
let v = verifyChain();
assert.equal(v.ok, false);
assert.equal(v.firstBroken, a.id);
assert.deepEqual(v.links.map((l) => l.state), ["broken", "after break", "after break"]);
assert.equal(v.links[0].filesOk, false);
assert.equal(restoreTamper(), 1);
assert.equal(verifyChain().ok, true, "restoring the exact bytes heals the chain");

// Editing a row (say, moving the sealed time) breaks that row's own hash, even with files untouched.
db.prepare("UPDATE entries SET sealed_at = ? WHERE id = ?").run("2026-11-27T10:00:00.000Z", b.id);
v = verifyChain();
assert.equal(v.firstBroken, b.id);
assert.deepEqual([v.links[1].rowOk, v.links[1].filesOk], [false, true]);
assert.deepEqual(v.links.map((l) => l.state), ["intact", "broken", "after break"]);
db.prepare("UPDATE entries SET sealed_at = ? WHERE id = ?").run(b.sealed_at, b.id);
assert.equal(verifyChain().ok, true);

// A changed order number is caught too; the stored entry still shows what it was changed to.
db.prepare("UPDATE entries SET order_id = '9999' WHERE id = ?").run(b.id);
v = verifyChain();
assert.equal(v.firstBroken, b.id, "a changed order number is caught");
assert.equal(getEntry(b.id)!.order_id, "9999");

// Public verify: one entry's state without walking the rider's other data in the result.
const { verifyEntry, verifyUrl } = await import("../src/lib/ledger");
db.prepare("UPDATE entries SET order_id = ? WHERE id = ?").run("4821", b.id);
assert.equal(verifyEntry(a.id)!.state, "intact");
assert.equal(verifyEntry("SRB-9999"), null);
assert.equal(verifyUrl("SRB-0002"), "http://localhost:3000/verify/SRB-0002");

console.log("ledger check: all passed");
