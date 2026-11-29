// Self-check for the evidence engine: npm run check (uses a throwaway DATA_DIR).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bbd-check-"));

const { saveItem, verifyItem, hashSelfTest, sha256 } = await import("../src/lib/evidence");
const { resetDemo } = await import("../src/lib/db");

const bytes = new TextEncoder().encode("fake audio bytes");
const a = saveItem({ riderId: "ravi", type: "voice", bytes, ext: "webm", clientMsgId: "m1" });
assert.equal(a.id, "BBD-0412");
assert.equal(a.sha256, sha256(bytes));

const dup = saveItem({ riderId: "ravi", type: "voice", bytes, ext: "webm", clientMsgId: "m1" });
assert.equal(dup.id, a.id, "duplicate send stores one item");

const fix = saveItem({ riderId: "ravi", type: "correction", bytes: new TextEncoder().encode("9:55"), ext: "txt", correctsItem: a.id });
assert.equal(fix.id, "BBD-0413");
assert.equal(fix.corrects_item, a.id);

assert.equal(verifyItem(a.id)?.ok, true, "untouched evidence verifies");
fs.appendFileSync(a.file_path, "x");
assert.equal(verifyItem(a.id)?.ok, false, "changed file fails verify");

assert.equal(hashSelfTest().ok, true);
resetDemo();
assert.equal(saveItem({ riderId: "ravi", type: "voice", bytes, ext: "webm" }).id, "BBD-0412", "reset restarts numbering");

console.log("evidence check: all passed");
