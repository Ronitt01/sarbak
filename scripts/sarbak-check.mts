// Demo history, group alerts and recorded-voice keys: npm run check (throwaway DATA_DIR, mock mode).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bbd-sarbak-"));
process.env.MOCK_MODE = "true";

const { handle, ensureGreeting, listMessages, suggestions } = await import("../src/lib/chat/engine");
const { verifyChain } = await import("../src/lib/ledger");
const { ensureGroupSeed, groupAlerts } = await import("../src/lib/union");
const { readSample } = await import("../src/lib/screenshots");
const { todayIST } = await import("../src/lib/chat/extract");

let n = 0;
const send = (text: string, extra = {}) => handle({ clientMsgId: `s${++n}x`, kind: "chip", text, ...extra });

ensureGreeting();
assert.equal(listMessages()[0].voiceKey, "consent_ask", "fixed lines carry a voice key");
await send("Haan");
await send("Main Ravi, QuickBasket, Kondapur store.");
await send("Haan");

// Demo history: offered once, back-dated to yesterday evening, chained and sealed.
assert.ok(suggestions().some((c) => c.send === "demo:history"));
let out = await send("demo:history", { display: "Load yesterday's deliveries" });
assert.match(out.at(-1)!.text_en ?? out.at(-1)!.text, /added 2 deliveries from yesterday/);
const proof = out.at(-1)!.cards[0];
assert.ok(proof.kind === "proof" && proof.entries.length === 2 && proof.entries.every((e) => e.status === "sealed"));
assert.ok(proof.kind === "proof" && proof.entries.every((e) => e.time.slice(0, 10) <= todayIST(-1)), "sealed yesterday");
assert.equal(verifyChain().ok, true);
assert.ok(!suggestions().some((c) => c.send === "demo:history"), "not offered twice");
out = await send("demo:history");
assert.match(out.at(-1)!.text_en ?? out.at(-1)!.text, /already has deliveries/);

// Lines with an ID or time in them never get a voice key, so a recording can't read out the wrong one.
out = await send("Order 4821, gate 3 security ko diya.");
assert.equal(out.at(-1)!.voiceKey, null);

// Group alert: six seeded riders, one forwarded twice, counts as six; Ravi forwarding the same card makes seven.
ensureGroupSeed();
ensureGroupSeed(); // idempotent
let alerts = groupAlerts();
assert.equal(alerts.length, 1);
assert.deepEqual({ ...alerts[0], since: undefined }, { store: "Kondapur", riders: 6, rateOld: 25, rateNew: 18, since: undefined });
await handle({ clientMsgId: `s${++n}x`, kind: "screenshot", image: { bytes: new Uint8Array(readSample("rate-card")), ext: "svg" } });
alerts = groupAlerts();
assert.equal(alerts[0].riders, 7);

console.log("sarbak check: all passed");
