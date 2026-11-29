import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import { casesDir, db } from "./db";
import type { Item } from "./evidence";
import type { Lang } from "./chat/lang";
import type { RuleResult, BlockFacts } from "./rules";
import { formatTime, type Facts } from "./chat/extract";
import type { ScreenshotFields } from "./screenshots";
import QRCode from "qrcode";
import { getEntry, verifyUrl, type Entry } from "./ledger";

const FONT = (f: string) => path.join(/*turbopackIgnore: true*/ process.cwd(), "fonts", `${f}-Regular.ttf`);
const LATIN = FONT("NotoSans"), DEVA = FONT("NotoSansDevanagari"), TELU = FONT("NotoSansTelugu");

/** Customer phone numbers never leave the app. */
export const redactPhones = (s: string) => s.replace(/(\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/g, "[phone removed]");

const L: Record<string, Record<Exclude<Lang, "en">, string>> = {
  title_block: { hi: "शिकायत: आईडी ब्लॉक", te: "ఫిర్యాదు: ఐడీ బ్లాక్" },
  title_pay: { hi: "शिकायत: भुगतान", te: "ఫిర్యాదు: చెల్లింపు" },
  rider: { hi: "राइडर", te: "రైడర్" },
  rule: { hi: "नियम की जाँच", te: "నియమ తనిఖీ" },
  words: { hi: "राइडर के अपने शब्द", te: "రైడర్ సొంత మాటలు" },
  facts: { hi: "मशीन से पढ़े गए तथ्य", te: "యంత్రం చదివిన వివరాలు" },
  corrections: { hi: "सुधार", te: "సవరణలు" },
  evidence: { hi: "सबूत और फ़िंगरप्रिंट", te: "సాక్ష్యం, ఫింగర్‌ప్రింట్‌లు" },
  proof: { hi: "सील की गई डिलीवरी (ब्लैक बॉक्स)", te: "సీల్ అయిన డెలివరీలు (బ్లాక్ బాక్స్)" },
  footer: { hi: "यह कानूनी सलाह नहीं है। अपनी यूनियन से पुष्टि करें।", te: "ఇది న్యాయ సలహా కాదు. మీ యూనియన్‌తో నిర్ధారించుకోండి." },
};

const ist = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) + " IST";

type Doc = InstanceType<typeof PDFDocument>;

// PDFKit needs the right font per script, so split mixed text into runs.
function write(doc: Doc, text: string, opts: PDFKit.Mixins.TextOptions = {}) {
  const runs = text.split(/([ऀ-ॿఀ-౿‌‍]+)/).filter((r) => r !== "");
  runs.forEach((run, i) => {
    const font = /[ఀ-౿]/.test(run) ? TELU : /[ऀ-ॿ]/.test(run) ? DEVA : LATIN;
    doc.font(font).text(run, { ...opts, continued: Boolean(opts.continued) || i < runs.length - 1 });
  });
  if (runs.length === 0) doc.text("", opts);
}

function heading(doc: Doc, en: string, key: string, lang: Lang) {
  doc.moveDown(0.8).fontSize(13).fillColor("#1c1b19");
  write(doc, lang === "en" ? en : `${en} / ${L[key][lang]}`);
  doc.moveTo(doc.page.margins.left, doc.y + 2).lineTo(doc.page.width - doc.page.margins.right, doc.y + 2).strokeColor("#ddd6cb").stroke();
  doc.moveDown(0.4).fontSize(10).fillColor("#1c1b19");
}

const row = (doc: Doc, label: string, value: string) => {
  doc.fontSize(10).fillColor("#5c5852");
  write(doc, `${label}: `, { continued: true });
  doc.fillColor("#1c1b19");
  write(doc, value);
};

export async function writeCasePdf(caseId: string): Promise<string> {
  const c = db.prepare("SELECT * FROM cases WHERE id = ?").get(caseId) as
    { id: string; rider_id: string; type: "block" | "pay"; facts_json: string; created_at: string; rule_version: string };
  const rider = db.prepare("SELECT * FROM riders WHERE id = ?").get(c.rider_id) as
    { name: string; app: string; store: string; state: string; language: Lang };
  const items = db.prepare(
    "SELECT i.* FROM items i JOIN case_items ci ON ci.item_id = i.id WHERE ci.case_id = ? ORDER BY i.received_at",
  ).all(caseId) as Item[];
  const facts = JSON.parse(c.facts_json) as { statement?: Facts; block?: BlockFacts & { entries?: string[] }; rule?: RuleResult };
  const lang = rider.language ?? "en";

  const file = path.join(casesDir, `${caseId}.pdf`);
  const doc = new PDFDocument({ size: "A4", margin: 48, font: LATIN, info: { Title: `${caseId} complaint` } });
  const done = new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(file);
    out.on("finish", () => resolve());
    out.on("error", reject);
    doc.pipe(out);
  });

  const titleEn = c.type === "block" ? "Complaint: blocked ID" : "Complaint: pay";
  doc.fontSize(20).fillColor("#1c1b19");
  write(doc, lang === "en" ? titleEn : `${titleEn} / ${L[c.type === "block" ? "title_block" : "title_pay"][lang]}`);
  doc.fontSize(10).fillColor("#5c5852").font(LATIN)
    .text(`Case ${caseId} · Filed ${ist(c.created_at)} · Prepared by SARBAK for the rider's union`);

  heading(doc, "Rider", "rider", lang);
  row(doc, "Name", rider.name ?? "not given");
  row(doc, "Platform", rider.app ?? "not given");
  row(doc, "Store", rider.store ?? "not given");
  row(doc, "State", rider.state);
  const incident = facts.block?.blockedOn ?? facts.statement?.date;
  row(doc, "Incident date", incident ?? facts.block?.blockedOnText ?? "not given");

  if (facts.rule) {
    heading(doc, "Rule check", "rule", lang);
    row(doc, "Result", `${facts.rule.verdict} (this is a flag for review, not a verdict)`);
    facts.rule.findings.forEach((f) => row(doc, "Finding", f));
    row(doc, "Rule pack", `${facts.rule.state}, ${facts.rule.ruleVersion}`);
    if (facts.rule.sourceUrl) row(doc, "Source", facts.rule.sourceUrl);
  }

  // Black-box proof: sealed before anyone complained, each one a link in the hash chain.
  const proof = (facts.block?.entries ?? []).map(getEntry).filter((e): e is Entry => e !== null);
  const diaryItems = new Set(proof.flatMap((e) => [e.voice_item, e.photo_item]));
  if (proof.length) {
    heading(doc, "Sealed deliveries (black box)", "proof", lang);
    doc.fontSize(9).fillColor("#5c5852").font(LATIN)
      .text("Recorded by the rider at handover, before any complaint. Each entry carries the fingerprint of the one before it.");
    for (const e of proof) {
      const note = items.find((i) => i.id === e.voice_item);
      const photo = items.find((i) => i.id === e.photo_item);
      doc.moveDown(0.4).fontSize(11).fillColor("#1c1b19").font(LATIN)
        .text(`${e.id} · ${e.order_id ? `Order ${e.order_id}` : "no order number"} · ${e.status === "sealed" ? "sealed" : "voice only, not sealed"} · ${ist(e.sealed_at)}`);
      let embedded = false;
      if (photo && /\.(jpe?g|png)$/i.test(photo.file_path) && fs.existsSync(photo.file_path)) {
        try {
          doc.image(photo.file_path, { fit: [140, 140] }); // real photos only; the drawn SVG samples can't be embedded
          embedded = true;
        } catch {
          // A photo PDFKit can't decode (CMYK, unusual JPEG) must not sink the whole complaint.
        }
      }
      if (photo && !embedded) row(doc, "Handover photo", `${photo.id} (in the evidence list)`);
      if (note?.transcript) {
        doc.fontSize(10).fillColor("#1c1b19");
        write(doc, `“${redactPhones(note.transcript)}”`);
      }
      if (e.location_json) {
        const loc = JSON.parse(e.location_json) as { lat: number; lon: number; accuracy?: number };
        row(doc, "Location", `${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}${loc.accuracy ? ` (±${loc.accuracy} m)` : ""}`);
      }
      doc.fontSize(8).fillColor("#5c5852").font(LATIN).text(`Chain fingerprint ${e.entry_hash}`);
      // Anyone the union shares this with can scan it and check the entry without seeing the rider's data.
      const url = verifyUrl(e.id);
      doc.moveDown(0.3).image(await QRCode.toBuffer(url, { margin: 1, width: 144, errorCorrectionLevel: "M" }), { width: 72 });
      doc.fontSize(8).fillColor("#1c1b19").text(`Scan or open to verify: ${url}`, { link: url, underline: true });
    }
  }

  heading(doc, "Rider's own words", "words", lang);
  for (const i of items.filter((x) => x.transcript && x.type !== "correction" && !diaryItems.has(x.id))) {
    doc.fontSize(9).fillColor("#5c5852").font(LATIN).text(`${i.id} · ${ist(i.received_at)} · ${i.type === "voice" ? "voice note" : "typed / demo phrase"}`);
    doc.fontSize(11).fillColor("#1c1b19");
    write(doc, `“${redactPhones(i.transcript!)}”`);
    doc.moveDown(0.3);
  }

  heading(doc, "Machine-read facts", "facts", lang);
  doc.fontSize(9).fillColor("#5c5852").font(LATIN).text("Read by software from the rider's words and screenshots. Check against the evidence.");
  const s = facts.statement;
  if (s) {
    if (s.event) row(doc, "Event", s.event);
    if (s.time) row(doc, "Time", formatTime(s.time));
    if (s.date) row(doc, "Date", s.date);
    if (s.orderId) row(doc, "Order ID", s.orderId);
    if (s.amount !== undefined) row(doc, "Amount", `₹${s.amount}`);
    if (s.places.length) row(doc, "Place", s.places.join(", "));
    if (s.people.length) row(doc, "People", s.people.join(", "));
  }
  const b = facts.block;
  if (b) {
    row(doc, "Blocked on", b.blockedOn ?? b.blockedOnText ?? "not given");
    row(doc, "Reason given", b.reasonGiven === false ? "no" : b.reasonGiven ? `yes: ${redactPhones(b.reason ?? "")}` : "unclear");
    row(doc, "Warned before", b.noticeGiven === false ? "no" : b.noticeGiven ? `yes${b.noticeDate ? `, on ${b.noticeDate}` : ", date not given"}` : "unclear");
  }
  for (const i of items.filter((x) => x.type === "screenshot" && x.facts_json)) {
    const f = JSON.parse(i.facts_json!) as ScreenshotFields;
    const parts = [f.orderId && `order ${f.orderId}`, f.time && formatTime(f.time), f.status, f.payout !== undefined && `payout ₹${f.payout}`, f.reason && `reason: ${f.reason}`];
    row(doc, `Screenshot ${i.id}`, parts.filter(Boolean).join("; "));
  }

  const corrections = items.filter((x) => x.type === "correction");
  if (corrections.length) {
    heading(doc, "Corrections", "corrections", lang);
    doc.fontSize(9).fillColor("#5c5852").font(LATIN).text("Originals are never changed. Each correction is a new item that points to the one it corrects.");
    corrections.forEach((i) => row(doc, `${i.id} corrects ${i.corrects_item}`, redactPhones(i.transcript ?? "")));
  }

  heading(doc, "Evidence and fingerprints", "evidence", lang);
  for (const i of items) {
    doc.fontSize(10).fillColor("#1c1b19").font(LATIN).text(`${i.id} · ${i.type} · received ${ist(i.received_at)}`);
    doc.fontSize(8).fillColor("#5c5852").text(`SHA-256 ${i.sha256}`).moveDown(0.3);
  }

  doc.moveDown(1).fontSize(10).fillColor("#1c1b19");
  write(doc, lang === "en" ? "Not legal advice. Confirm with your union." : `Not legal advice. Confirm with your union. / ${L.footer[lang]}`);
  doc.end();
  await done;
  return file;
}
