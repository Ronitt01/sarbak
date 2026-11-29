import { config } from "./config";

export const sarvamLive = () => Boolean(config.sarvamKey) && !config.mockMode;

/**
 * Speech-to-text, layer 1. Returns null when Sarvam is not live or fails, so the caller
 * falls back to the browser transcript (layer 2) and then demo phrases (layer 3).
 */
export async function transcribe(audio: Blob): Promise<{ text: string; lang: string | null } | null> {
  if (!sarvamLive()) return null;
  const form = new FormData();
  form.append("file", audio, "note.webm");
  form.append("model", "saaras:v4");
  form.append("mode", "translit"); // Roman script output, which the rule-based extractor reads
  form.append("language_code", "unknown");
  try {
    const res = await fetch("https://api.sarvam.ai/speech-to-text", {
      method: "POST", headers: { "api-subscription-key": config.sarvamKey }, body: form,
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      console.error("sarvam stt failed", res.status, await res.text().catch(() => ""));
      return null;
    }
    const data = (await res.json()) as { transcript?: string; language_code?: string | null };
    return { text: data.transcript?.trim() ?? "", lang: data.language_code ?? null };
  } catch (e) {
    console.error("sarvam stt error", e);
    return null;
  }
}
