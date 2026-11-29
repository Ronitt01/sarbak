import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { appMode } from "@/lib/config";
import { sarvamLive } from "@/lib/speech";
import { RiderChat } from "./chat";

export const metadata: Metadata = { title: "Rider chat · SARBAK" };

// Team recordings of fixed bot lines, e.g. "consent_ask.te.mp3". Read per request so new files show up without a rebuild.
function recordedVoices(): string[] {
  try {
    return fs.readdirSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "voices"))
      .filter((f) => /^[a-z_]+\.(te|hi|en)\.(mp3|m4a|ogg|webm)$/.test(f));
  } catch {
    return [];
  }
}

export default function RiderPage() {
  return (
    <main className="flex flex-1 flex-col">
      <RiderChat mode={appMode()} sarvamLive={sarvamLive()} voices={recordedVoices()} />
    </main>
  );
}
