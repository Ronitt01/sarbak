import { config, whatsappLive } from "@/lib/config";
import { handle } from "@/lib/chat/engine";
import {
  addressOf, messagesOf, rememberAddress, seen, send, sendBotMessages, toInputs, verifySignature, type Webhook,
} from "@/lib/whatsapp";

// Meta's one-time webhook check: echo hub.challenge when the verify token matches.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (whatsappLive() && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === config.whatsapp.verifyToken) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// Meta retries slow or failed deliveries, so a message already being handled is skipped, not run twice.
const inFlight = new Set<string>();

export async function POST(req: Request) {
  if (!whatsappLive()) return new Response("WhatsApp key not set", { status: 404 });
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Bad signature", { status: 401 });
  let body: Webhook;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  for (const m of messagesOf(body)) { // status updates (delivered, read) carry no messages and fall through
    const address = addressOf(m);
    if (!address || inFlight.has(m.id) || seen(m.id)) continue;
    inFlight.add(m.id);
    try {
      rememberAddress(address);
      const inputs = await toInputs(m);
      if ("error" in inputs) {
        await send(address, [{ type: "text", text: { body: inputs.error } }]);
        continue;
      }
      for (const input of inputs) await sendBotMessages(address, await handle(input));
    } catch (e) {
      console.error("whatsapp message failed", m.id, e);
      await send(address, [{ type: "text", text: { body: "Something went wrong saving that. Please send it again." } }]).catch(() => {});
    } finally {
      inFlight.delete(m.id);
    }
  }
  return new Response("ok", { status: 200 });
}
