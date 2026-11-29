import fs from "node:fs";
import { db } from "@/lib/db";
import { writeCasePdf } from "@/lib/pdf";

export async function GET(_req: Request, ctx: RouteContext<"/api/cases/[id]/pdf">) {
  const { id } = await ctx.params;
  const c = db.prepare("SELECT pdf_path FROM cases WHERE id = ?").get(id) as { pdf_path: string | null } | undefined;
  if (!c) return new Response("Not found", { status: 404 });
  let file = c.pdf_path;
  if (!file || !fs.existsSync(file)) {
    file = await writeCasePdf(id); // rebuild if it failed at filing time
    db.prepare("UPDATE cases SET pdf_path = ? WHERE id = ?").run(file, id);
  }
  return new Response(fs.readFileSync(file), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${id}.pdf"` },
  });
}
