// WhatsApp channel against Meta-shaped webhooks, with the network mocked: npm run check (no real Meta calls).
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bbd-wa-"));
Object.assign(process.env, {
  MOCK_MODE: "true", WHATSAPP_TOKEN: "test-token", WHATSAPP_PHONE_NUMBER_ID: "1234567890",
  WHATSAPP_VERIFY_TOKEN: "verify-me", WHATSAPP_APP_SECRET: "app-secret",
});

// Fake Graph API: media lookups and downloads, and a record of everything we send.
const sent: Record<string, unknown>[] = [];
const photo = fs.readFileSync(path.join("public", "samples", "handover-gate.svg")); // not a real image: should be refused
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1]); // minimal JPEG header bytes
const voice = new TextEncoder().encode("OggS fake opus bytes");
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer test-token");
  if (u.endsWith("/messages")) {
    sent.push(JSON.parse(String(init!.body)));
    return Response.json({ messages: [{ id: "wamid.out" }] });
  }
  if (u.includes("/media-jpeg")) return Response.json({ url: "https://cdn.test/jpeg", mime_type: "image/jpeg", file_size: jpeg.length });
  if (u.includes("/media-svg")) return Response.json({ url: "https://cdn.test/svg", mime_type: "image/jpeg", file_size: photo.length });
  if (u.includes("/media-voice")) return Response.json({ url: "https://cdn.test/voice", mime_type: "audio/ogg; codecs=opus", file_size: voice.length });
  if (u === "https://cdn.test/jpeg") return new Response(jpeg);
  if (u === "https://cdn.test/svg") return new Response(photo);
  if (u === "https://cdn.test/voice") return new Response(voice);
  throw new Error(`unexpected fetch ${u}`);
}) as typeof fetch;

const route = await import("../src/app/api/whatsapp/route");
const { db } = await import("../src/lib/db");
const { verifyChain } = await import("../src/lib/ledger");
const { recordOutcome } = await import("../src/lib/union");

const sign = (raw: string) => `sha256=${createHmac("sha256", "app-secret").update(raw).digest("hex")}`;
let n = 0;
const deliver = async (message: Record<string, unknown>, signature?: string) => {
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
    messaging_product: "whatsapp", metadata: { phone_number_id: "1234567890" }, contacts: [{ wa_id: "919000000001" }],
    messages: [{ id: `wamid.in${++n}`, from: "919000000001", timestamp: "1764400000", ...message }],
  } }] }] });
  const before = sent.length;
  const res = await route.POST(new Request("http://x/api/whatsapp", { method: "POST", body: raw, headers: { "x-hub-signature-256": signature ?? sign(raw) } }));
  return { status: res.status, replies: sent.slice(before) as { to?: string; type: string; text?: { body: string }; interactive?: { type: string; action: { buttons?: { reply: { id: string; title: string } }[] } } }[] };
};
const lastText = (r: Awaited<ReturnType<typeof deliver>>) => JSON.stringify(r.replies.at(-1));

// Webhook verification handshake.
let res = await route.GET(new Request("http://x/api/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42"));
assert.equal(await res.text(), "42");
res = await route.GET(new Request("http://x/api/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42"));
assert.equal(res.status, 403);

// Forged signature is refused and nothing is sent.
let r = await deliver({ type: "text", text: { body: "Haan" } }, "sha256=00");
assert.deepEqual([r.status, r.replies.length], [401, 0]);

// Consent comes back as reply buttons? No: the greeting only exists in the web chat; "Haan" gives consent directly.
r = await deliver({ type: "text", text: { body: "Haan" } });
assert.equal(r.status, 200);
assert.match(lastText(r), /Tell me your name, app and store/);
assert.equal(r.replies[0].to, "919000000001");
r = await deliver({ type: "text", text: { body: "Main Ravi, QuickBasket, Kondapur store." } });
r = await deliver({ type: "interactive", interactive: { type: "button_reply", button_reply: { id: "Haan", title: "Haan" } } });
assert.match(lastText(r), /handover photo/);

// Delivery Diary over WhatsApp: a photo with a caption seals in one message; a risky handover asks for location
// with WhatsApp's own location request, and the shared location completes the seal.
r = await deliver({ type: "image", image: { id: "media-jpeg", mime_type: "image/jpeg", caption: "Order 4821, gate 3 security ko diya." } });
assert.equal(r.replies.at(-1)!.interactive?.type, "location_request_message");
r = await deliver({ type: "location", location: { latitude: 17.4663, longitude: 78.3647 } });
assert.match(lastText(r), /Order 4821 sealed .* SRB-0001/);
assert.match(lastText(r), /verify\/SRB-0001/);
assert.equal(verifyChain().ok, true);
const entry = db.prepare("SELECT status, location_json FROM entries WHERE id = 'SRB-0001'").get() as { status: string; location_json: string };
assert.equal(entry.status, "sealed");
assert.equal(JSON.parse(entry.location_json).lat, 17.4663);

// A file that isn't a real image is refused with a plain reply, and nothing is stored.
const items = (db.prepare("SELECT COUNT(*) c FROM items").get() as { c: number }).c;
r = await deliver({ type: "image", image: { id: "media-svg", mime_type: "image/jpeg" } });
assert.match(lastText(r), /JPEG or PNG/);
assert.equal((db.prepare("SELECT COUNT(*) c FROM items").get() as { c: number }).c, items);

// A voice note is downloaded and fingerprinted as received; without Sarvam it can't be transcribed, so it gets a retry ask.
r = await deliver({ type: "audio", audio: { id: "media-voice", mime_type: "audio/ogg; codecs=opus", voice: true } });
assert.match(lastText(r), /couldn't hear that clearly/);
assert.ok(db.prepare("SELECT 1 FROM items WHERE type = 'voice' AND file_path LIKE '%.ogg'").get());

// Block flow with reply buttons for yes/no-style answers, then file it and share.
for (const t of ["ID block ho gaya, koi notice nahi aaya.", "Aaj subah 8 baje", "Nahi, kuch nahi bataya", "Nahi, koi warning nahi", "File it"]) {
  r = await deliver({ type: "text", text: { body: t } });
}
assert.match(lastText(r), /SRB-0001/); // the summary names the sealed proof (in the rider's language)
r = await deliver({ type: "text", text: { body: "Haan" } });
assert.match(lastText(r), /Case CASE-0031/);
assert.match(lastText(r), /api\/cases\/CASE-0031\/pdf/);

// Meta retries: the same message id is not processed or answered twice.
const dupBody = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: `wamid.in${n}`, from: "919000000001", type: "text", text: { body: "Haan" } }] } }] }] });
const before = sent.length;
await route.POST(new Request("http://x/api/whatsapp", { method: "POST", body: dupBody, headers: { "x-hub-signature-256": sign(dupBody) } }));
assert.equal(sent.length, before, "retried delivery sends nothing");

// The union's outcome is pushed to the rider's WhatsApp.
recordOutcome("CASE-0031", "ID restored");
await new Promise((ok) => setTimeout(ok, 50));
assert.match(JSON.stringify(sent.at(-1)), /Your ID is back/);
assert.equal((sent.at(-1) as { to: string }).to, "919000000001");

console.log("whatsapp check: all passed");
