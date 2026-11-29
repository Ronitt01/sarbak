import os from "node:os";
import path from "node:path";

// Every variable is optional; the app must boot with no .env at all.
const env = process.env;

export const config = {
  mockMode: (env.MOCK_MODE ?? "true").toLowerCase() !== "false",
  sarvamKey: env.SARVAM_API_KEY?.trim() ?? "",
  anthropicKey: env.ANTHROPIC_API_KEY?.trim() ?? "",
  // Outside the project by default: SQLite touches its files on every read, and the dev server would reload in a loop.
  // Vercel functions can only write to /tmp. shortcut: /tmp is per-instance and wiped on cold start; move to a hosted DB for real use.
  dataDir: env.DATA_DIR || (env.VERCEL ? path.join(os.tmpdir(), "sarbak") : path.join(os.homedir(), ".sarbak", "data")),
  // Where verify links and PDF QR codes point. Set it to the public address when the app is hosted.
  publicUrl: (env.PUBLIC_URL || "http://localhost:3000").replace(/\/+$/, ""),
  // WhatsApp Cloud API (optional). All four values come from the Meta developer app; any one missing keeps WhatsApp off.
  whatsapp: {
    token: env.WHATSAPP_TOKEN?.trim() ?? "",
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID?.trim() ?? "",
    verifyToken: env.WHATSAPP_VERIFY_TOKEN?.trim() ?? "",
    appSecret: env.WHATSAPP_APP_SECRET?.trim() ?? "",
    graphVersion: env.WHATSAPP_GRAPH_VERSION?.trim() || "v27.0",
  },
};

export type ServiceMode = "Mock" | "Live" | "key not set" | "not built yet";

// Live needs the code, a key AND MOCK_MODE=false. The status page must never claim a live path that doesn't exist.
const modeFor = (key: string, built: boolean): ServiceMode =>
  !built ? "not built yet" : !key ? "key not set" : config.mockMode ? "Mock" : "Live";

export function services() {
  return [
    { name: "Speech-to-text", provider: "Sarvam", mode: modeFor(config.sarvamKey, true), fallback: "Browser speech, then demo phrases" },
    { name: "Text-to-speech", provider: "Sarvam", mode: modeFor(config.sarvamKey, false), fallback: "Browser voice, then text" },
    { name: "Screenshot reading", provider: "Claude", mode: modeFor(config.anthropicKey, true), fallback: "Bundled sample screenshots; other screenshots saved but not read" },
    { name: "Fact extraction from words", provider: "Claude", mode: modeFor(config.anthropicKey, false), fallback: "Rule-based extractor" },
    { name: "WhatsApp channel", provider: "Meta", mode: whatsappMode(), fallback: "Web chat (the WhatsApp simulator)" },
  ];
}

export const appMode = (): "Mock" | "Live" =>
  services().some((s) => s.mode === "Live" && s.provider !== "Meta") ? "Live" : "Mock"; // "Live" means paid AI is on; WhatsApp is a channel

// WhatsApp is a channel, not a paid AI call, so MOCK_MODE does not switch it off: it is live once all four values are set.
export const whatsappLive = () => Object.values(config.whatsapp).every(Boolean);
function whatsappMode(): ServiceMode {
  return whatsappLive() ? "Live" : "key not set";
}
