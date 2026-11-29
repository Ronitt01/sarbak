import fs from "node:fs";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/evidence";

const TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml",
  webm: "audio/webm", ogg: "audio/ogg", mp4: "audio/mp4", mpeg: "audio/mpeg", txt: "text/plain; charset=utf-8",
};

// Serves an evidence file exactly as stored. shortcut: no auth (role switch stands in for login); add it with real logins.
export async function GET(req: Request, ctx: RouteContext<"/api/evidence/[id]">) {
  const { id } = await ctx.params;
  const item = db.prepare("SELECT file_path, sha256 FROM items WHERE id = ?").get(id) as { file_path: string; sha256: string } | undefined;
  if (!item || !fs.existsSync(item.file_path)) return new Response("Not found", { status: 404 });
  // Revalidate on every view, keyed on the arrival fingerprint: "Reset demo" reuses IDs, and a tampered
  // file must never be hidden behind a cached copy of the original.
  const etag = `"${item.sha256}"`;
  const bytes = fs.readFileSync(item.file_path);
  const headers = {
    "Content-Type": TYPES[item.file_path.split(".").pop() ?? ""] ?? "application/octet-stream",
    "Content-Security-Policy": "sandbox", // uploaded content can never run script on our origin
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-cache",
    ETag: etag,
  };
  const intact = sha256(bytes) === item.sha256;
  if (intact && req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(bytes, { headers: intact ? headers : { ...headers, ETag: `"changed-${Date.now()}"` } });
}
