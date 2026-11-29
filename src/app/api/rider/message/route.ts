import { z } from "zod";
import { handle, suggestions, currentStep, type Input } from "@/lib/chat/engine";
import { isPhotoSampleId, isSampleId, readPhotoSample, readSample } from "@/lib/screenshots";

const MAX_AUDIO = 5 * 1024 * 1024; // 30 s of Opus is ~200 KB
const MAX_IMAGE = 8 * 1024 * 1024;

const Fields = z.object({
  clientMsgId: z.string().min(8).max(80).regex(/^[\w-]+$/),
  kind: z.enum(["text", "chip", "button", "voice", "screenshot", "photo", "location"]),
  text: z.string().max(2000).optional(),
  display: z.string().max(200).optional(),
  sample: z.string().max(40).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
  accuracy: z.coerce.number().min(0).max(100_000).optional(),
});

// Only real image formats from riders; the magic bytes decide, not the browser's claimed type.
function imageExt(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "webp";
  return null;
}

const bad = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return bad("Expected form data");
  }
  const parsed = Fields.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
  if (!parsed.success) return bad("Invalid message");
  const f = parsed.data;
  const input: Input = { clientMsgId: f.clientMsgId, kind: f.kind, text: f.text, display: f.display };

  if (f.kind === "voice") {
    const audio = form.get("audio");
    if (audio instanceof File && audio.size > 0) {
      if (audio.size > MAX_AUDIO) return bad("Voice note too long", 413);
      if (!audio.type.startsWith("audio/")) return bad("Not an audio file", 415);
      input.audio = { bytes: new Uint8Array(await audio.arrayBuffer()), mime: audio.type };
    }
  }

  if (f.kind === "location") {
    if (f.lat === undefined || f.lon === undefined) return bad("Location needs a latitude and longitude");
    input.location = { lat: f.lat, lon: f.lon, accuracy: f.accuracy };
  }

  if (f.kind === "screenshot" || f.kind === "photo") {
    const what = f.kind === "photo" ? "photo" : "screenshot";
    if (f.sample) {
      const bytes = f.kind === "photo"
        ? (isPhotoSampleId(f.sample) ? readPhotoSample(f.sample) : null)
        : (isSampleId(f.sample) ? readSample(f.sample) : null);
      if (!bytes) return bad("Unknown sample");
      input.image = { bytes: new Uint8Array(bytes), ext: "svg" };
    } else {
      const image = form.get("image");
      if (!(image instanceof File) || image.size === 0) return bad(`No ${what} attached`);
      if (image.size > MAX_IMAGE) return bad(`That ${what} is too large (8 MB max)`, 413);
      const bytes = new Uint8Array(await image.arrayBuffer());
      const ext = imageExt(bytes);
      if (!ext) return bad(`Send the ${what} as PNG, JPEG or WebP`, 415);
      input.image = { bytes, ext };
    }
  }

  try {
    const messages = await handle(input);
    return Response.json({ messages, step: currentStep(), chips: suggestions() });
  } catch (e) {
    console.error("rider message failed", e);
    return bad("Could not process the message. Nothing was lost; try again.", 500);
  }
}
