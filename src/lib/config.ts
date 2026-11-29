import os from "node:os";
import path from "node:path";

// Every variable is optional; the app must boot with no .env at all.
const env = process.env;

export const config = {
  mockMode: (env.MOCK_MODE ?? "true").toLowerCase() !== "false",
  sarvamKey: env.SARVAM_API_KEY?.trim() ?? "",
  anthropicKey: env.ANTHROPIC_API_KEY?.trim() ?? "",
  // Outside the project by default: SQLite touches its files on every read, and the dev server would reload in a loop.
  dataDir: env.DATA_DIR || path.join(os.homedir(), ".sarbak", "data"),
  // Where verify links and PDF QR codes point. Set it to the public address when the app is hosted.
  publicUrl: (env.PUBLIC_URL || "http://localhost:3000").replace(/\/+$/, ""),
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
  ];
}

export const appMode = (): "Mock" | "Live" =>
  services().some((s) => s.mode === "Live") ? "Live" : "Mock";
