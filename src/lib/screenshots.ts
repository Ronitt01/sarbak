import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { config } from "./config";
import { sha256 } from "./evidence";
import { extractTime, type Time } from "./chat/extract";

export type ScreenshotFields = {
  orderId?: string; time?: Time; status?: string; payout?: number; reason?: string;
  rateOld?: number; rateNew?: number; store?: string; // rate card: per-order pay before and after a cut
};

// Mock mode reads only these bundled samples, matched by fingerprint so a re-upload of the same file still reads.
export const SAMPLES = {
  "order-qb-48213": {
    file: "order-qb-48213.svg", label: "Order screenshot",
    fields: { orderId: "QB-48213", time: { h: 9, m: 55, ampm: "PM" }, status: "Delivered; customer reported not received", payout: 38 },
  },
  "id-blocked": {
    file: "id-blocked.svg", label: "Block notice screenshot",
    fields: { status: "Account deactivated", reason: "none shown" },
  },
  "rate-card": {
    file: "rate-card-kondapur.svg", label: "Rate card screenshot",
    fields: { status: "New rate card", rateOld: 25, rateNew: 18, store: "Kondapur" },
  },
} satisfies Record<string, { file: string; label: string; fields: ScreenshotFields }>;

export type SampleId = keyof typeof SAMPLES;
export const isSampleId = (s: string): s is SampleId => s in SAMPLES;

const samplePath = (id: SampleId) => path.join(process.cwd(), "public", "samples", SAMPLES[id].file);
export const readSample = (id: SampleId) => fs.readFileSync(samplePath(id));

let byHash: Map<string, ScreenshotFields> | undefined;

export const claudeLive = () => Boolean(config.anthropicKey) && !config.mockMode;

/**
 * Fields read from a screenshot. Bundled samples always read from fixtures; any other image is read by Claude
 * when the key is set and MOCK_MODE=false. Null means "can't read it", and the screenshot is still kept as evidence.
 */
export async function readScreenshot(bytes: Uint8Array, ext: string): Promise<ScreenshotFields | null> {
  byHash ??= new Map(Object.keys(SAMPLES).map((id) => [sha256(readSample(id as SampleId)), SAMPLES[id as SampleId].fields]));
  const fixture = byHash.get(sha256(bytes));
  if (fixture) return fixture;
  const media = ({ png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const)[ext as "png" | "jpg" | "webp"];
  if (!claudeLive() || !media) return null;
  try {
    return await readWithClaude(bytes, media);
  } catch (e) {
    console.error("claude screenshot read failed; continuing without fields", e); // the evidence is saved either way
    return null;
  }
}

const Read = z.object({
  order_id: z.string().nullable(),
  time_shown: z.string().nullable().describe("Delivery or event time exactly as shown, e.g. '9:55 PM'"),
  status: z.string().nullable(),
  payout_inr: z.number().nullable(),
  block_reason: z.string().nullable().describe("Reason shown for an ID block or deactivation, or null if none is shown"),
  rate_old_inr: z.number().nullable().describe("Per-order pay before a rate change, if this is a rate card"),
  rate_new_inr: z.number().nullable().describe("Per-order pay after a rate change, if this is a rate card"),
  store: z.string().nullable(),
});

let client: Anthropic | undefined;

async function readWithClaude(bytes: Uint8Array, media: "image/png" | "image/jpeg" | "image/webp"): Promise<ScreenshotFields | null> {
  client ??= new Anthropic({ apiKey: config.anthropicKey, timeout: 60_000 });
  const res = await client.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 4000,
    output_config: { effort: "low", format: zodOutputFormat(Read) }, // a short extraction; low effort keeps the rider waiting less
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: media, data: Buffer.from(bytes).toString("base64") } },
        {
          type: "text",
          text: "This is a screenshot from a delivery rider's app in India. Read only what is visibly shown: order ID, time, " +
            "status, payout in rupees, any reason given for an ID block, and old and new per-order rates if it is a rate card. " +
            "Use null for anything not shown. Never guess.",
        },
      ],
    }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) return null;
  const r = res.parsed_output;
  const fields: ScreenshotFields = {
    orderId: r.order_id ?? undefined, time: r.time_shown ? extractTime(r.time_shown) : undefined, status: r.status ?? undefined,
    payout: r.payout_inr ?? undefined, reason: r.block_reason ?? undefined, rateOld: r.rate_old_inr ?? undefined,
    rateNew: r.rate_new_inr ?? undefined, store: r.store ?? undefined,
  };
  return Object.values(fields).some((v) => v !== undefined) ? fields : null;
}

// Sample handover photos for the Delivery Diary. shortcut: drawn placeholders; swap in the team's real photos (same ids).
export const PHOTO_SAMPLES = {
  "handover-gate": { file: "handover-gate.svg", label: "Sample photo: gate" },
  "handover-door": { file: "handover-door.svg", label: "Sample photo: door" },
} as const;
export type PhotoSampleId = keyof typeof PHOTO_SAMPLES;
export const isPhotoSampleId = (s: string): s is PhotoSampleId => s in PHOTO_SAMPLES;
export const readPhotoSample = (id: PhotoSampleId) =>
  fs.readFileSync(path.join(process.cwd(), "public", "samples", PHOTO_SAMPLES[id].file));
