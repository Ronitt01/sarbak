// WhatsApp Cloud API channel: the same conversation engine as the web chat, behind Meta's webhook.
// Formats follow Meta's docs (Graph API v27.0, read 29 Nov 2026); the version is configurable.
import { createHmac, timingSafeEqual } from "node:crypto";
import { config, whatsappLive } from "./config";
import { db } from "./db";
import { imageExt } from "./evidence";
import { RIDER_ID, type Card, type Input, type Msg } from "./chat/engine";
import { fmtClock } from "./chat/strings";

const graph = (path: string) => `https://graph.facebook.com/${config.whatsapp.graphVersion}/${path}`;
const auth = () => ({ Authorization: `Bearer ${config.whatsapp.token}` });

const MAX_AUDIO = 16 * 1024 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;

/** Meta signs every webhook POST: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(raw body, app secret). */
export function verifySignature(rawBody: string, header: string | null) {
  if (!header?.startsWith("sha256=") || !config.whatsapp.appSecret) return false;
  const expected = Buffer.from(createHmac("sha256", config.whatsapp.appSecret).update(rawBody, "utf8").digest("hex"));
  const got = Buffer.from(header.slice(7));
  return got.length === expected.length && timingSafeEqual(got, expected);
}

// Who to reply to. Some users are known only by a business-scoped user id (no phone number in the webhook).
export type Address = { to: string } | { recipient: string };
const addressKey = (a: Address) => ("to" in a ? `wa:${a.to}` : `bsuid:${a.recipient}`);
const addressFromKey = (k: string | null): Address | null =>
  k?.startsWith("wa:") ? { to: k.slice(3) } : k?.startsWith("bsuid:") ? { recipient: k.slice(6) } : null;

type WaMessage = {
  id: string; from?: string; from_user_id?: string; type: string;
  text?: { body: string };
  audio?: { id: string; mime_type?: string };
  image?: { id: string; mime_type?: string; caption?: string };
  location?: { latitude: number; longitude: number };
  interactive?: { type: string; button_reply?: { id: string; title: string } };
};
type Webhook = { entry?: { changes?: { value?: { messages?: WaMessage[] } }[] }[] };

async function downloadMedia(id: string, max: number): Promise<{ bytes: Uint8Array; mime: string }> {
  const meta = await fetch(graph(id), { headers: auth(), signal: AbortSignal.timeout(15_000) });
  if (!meta.ok) throw new Error(`media lookup ${meta.status}`);
  const { url, mime_type, file_size } = (await meta.json()) as { url: string; mime_type: string; file_size?: number };
  if (file_size && file_size > max) throw new Error("media too large");
  const bin = await fetch(url, { headers: auth(), signal: AbortSignal.timeout(30_000) });
  if (!bin.ok) throw new Error(`media download ${bin.status}`);
  const bytes = new Uint8Array(await bin.arrayBuffer());
  if (bytes.length > max) throw new Error("media too large");
  return { bytes, mime: mime_type };
}

const SCREENSHOT_CAPTION = /screen|\bss\b|स्क्रीन|స్క్రీన్/i;

/**
 * One WhatsApp message becomes one or two engine inputs (a photo with a caption is the photo, then the caption as text).
 * shortcut: a WhatsApp image is a handover photo unless its caption says "screenshot"; ask riders to caption app
 * screenshots, or add a "is this a screenshot?" button, before pilots.
 */
export async function toInputs(m: WaMessage): Promise<Input[] | { error: string }> {
  const id = m.id;
  switch (m.type) {
    case "text":
      return [{ clientMsgId: id, kind: "text", text: m.text?.body ?? "" }];
    case "interactive":
      return m.interactive?.button_reply
        ? [{ clientMsgId: id, kind: "button", text: m.interactive.button_reply.id, display: m.interactive.button_reply.title }]
        : { error: "unsupported interactive reply" };
    case "location":
      return m.location
        ? [{ clientMsgId: id, kind: "location", location: { lat: m.location.latitude, lon: m.location.longitude }, display: "Location shared" }]
        : { error: "empty location" };
    case "audio": {
      const { bytes, mime } = await downloadMedia(m.audio!.id, MAX_AUDIO);
      return [{ clientMsgId: id, kind: "voice", text: "", audio: { bytes, mime: mime || m.audio!.mime_type || "audio/ogg" } }];
    }
    case "image": {
      const { bytes } = await downloadMedia(m.image!.id, MAX_IMAGE);
      const ext = imageExt(bytes);
      if (!ext) return { error: "Send the photo as a normal JPEG or PNG image." };
      const caption = m.image!.caption?.trim() ?? "";
      const isShot = SCREENSHOT_CAPTION.test(caption);
      const inputs: Input[] = [{ clientMsgId: id, kind: isShot ? "screenshot" : "photo", image: { bytes, ext } }];
      if (caption && !isShot) inputs.push({ clientMsgId: `${id}:caption`, kind: "text", text: caption });
      return inputs;
    }
    default:
      return { error: "I can read text, voice notes, photos and locations." };
  }
}

// ---- outbound: engine messages → WhatsApp messages ----

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const publicLink = (p: string) => `${config.publicUrl}${p}`;

function cardLine(c: Card): string | null {
  switch (c.kind) {
    case "receipt": return `Locked: ${c.itemId} · ${fmtClock(c.time)} · SHA-256 ${c.sha8}…`;
    case "seal":
      return `${c.status === "sealed" ? "Sealed" : "Voice only, not sealed"}: ${c.entryId}${c.orderId ? ` · Order ${c.orderId}` : ""} · ` +
        `${fmtClock(c.time)} · chain ${c.hash8}…\nCheck: ${publicLink(`/verify/${c.entryId}`)}`;
    case "facts": return `${c.title}: ${c.rows.map(([k, v]) => `${k} ${v}`).join(" · ")}`;
    case "summary": return c.lines.map((l, i) => `${i + 1}. ${l.text}`).join("\n");
    case "proof":
      return c.entries.map((e) => `${e.id}${e.orderId ? ` · Order ${e.orderId}` : ""} · ${fmtClock(e.time)} · ${e.status === "sealed" ? "sealed" : "voice only"}`).join("\n");
    case "case": return `Complaint PDF: ${publicLink(`/api/cases/${c.caseId}/pdf`)}`;
    default: return null; // buttons and location become interactive messages; media cards are the rider's own
  }
}

/** The WhatsApp message bodies for one engine message (text, reply buttons or a location request). */
export function toWhatsApp(m: Msg): Record<string, unknown>[] {
  const lines = (kinds: (c: Card) => boolean) => m.cards.filter(kinds).map(cardLine).filter(Boolean);
  const isSummary = (c: Card) => c.kind === "summary"; // read before the question, as in the web chat
  const text = [...lines(isSummary), m.text + (m.text_en ? `\n_${m.text_en}_` : ""), ...lines((c) => !isSummary(c))].join("\n\n");
  const buttons = m.cards.find((c) => c.kind === "buttons");
  const location = m.cards.find((c) => c.kind === "location");
  if (location) {
    return [{ type: "interactive", interactive: { type: "location_request_message", body: { text: clip(text, 1024) }, action: { name: "send_location" } } }];
  }
  if (buttons && buttons.kind === "buttons" && buttons.buttons.length) {
    const seen = new Set<string>();
    const replies = buttons.buttons.slice(0, 3).map((b) => {
      let title = clip(b.label, 20);
      while (seen.has(title)) title = clip(`${title}.`, 20); // titles must be unique
      seen.add(title);
      return { type: "reply", reply: { id: clip(b.send, 256), title } };
    });
    return [{ type: "interactive", interactive: { type: "button", body: { text: clip(text, 1024) }, action: { buttons: replies } } }];
  }
  return [{ type: "text", text: { preview_url: false, body: clip(text, 4096) } }];
}

export async function send(address: Address, bodies: Record<string, unknown>[]) {
  for (const body of bodies) {
    const res = await fetch(graph(`${config.whatsapp.phoneNumberId}/messages`), {
      method: "POST", headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...address, ...body }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) console.error("whatsapp send failed", res.status, await res.text().catch(() => ""));
  }
}

export const sendBotMessages = (address: Address, msgs: Msg[]) =>
  send(address, msgs.filter((m) => m.role === "bot").flatMap(toWhatsApp));

/** Remember where the (single, prototype) rider talks from, so union outcomes can be pushed to WhatsApp. */
export function rememberAddress(a: Address) {
  db.prepare("UPDATE riders SET phone = ? WHERE id = ?").run(addressKey(a), RIDER_ID);
}

/** Push messages the rider didn't ask for (a union outcome) to WhatsApp, if that's where the rider is. */
export async function pushToRider(msgs: Msg[]) {
  if (!whatsappLive()) return;
  const row = db.prepare("SELECT phone FROM riders WHERE id = ?").get(RIDER_ID) as { phone: string | null } | undefined;
  const address = addressFromKey(row?.phone ?? null);
  if (address) await sendBotMessages(address, msgs);
}

export const seen = (clientMsgId: string) =>
  Boolean(db.prepare("SELECT 1 FROM messages WHERE client_msg_id = ?").get(clientMsgId));

export type { WaMessage, Webhook };
export const messagesOf = (w: Webhook) =>
  (w.entry ?? []).flatMap((e) => e.changes ?? []).flatMap((c) => c.value?.messages ?? []);
export const addressOf = (m: WaMessage): Address | null =>
  m.from ? { to: m.from } : m.from_user_id ? { recipient: m.from_user_id } : null;
