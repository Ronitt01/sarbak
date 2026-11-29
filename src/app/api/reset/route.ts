import { resetDemo } from "@/lib/db";

// Demo-only reset so the video can be retaken: POST /api/reset
export async function POST() {
  resetDemo();
  return Response.json({ ok: true });
}
