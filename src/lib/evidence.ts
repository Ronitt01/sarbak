import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { db, evidenceDir, nextId } from "./db";

export type ItemType = "voice" | "text" | "photo" | "screenshot" | "correction"; // text: typed or demo phrase; photo: handover photo

export type Item = {
  id: string; rider_id: string; type: ItemType; file_path: string;
  transcript: string | null; facts_json: string | null; sha256: string;
  received_at: string; corrects_item: string | null; client_msg_id: string | null;
};

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

// Saves the exact original bytes, fingerprints them, and stamps server time.
// A repeated clientMsgId returns the first item instead of storing a second one.
export function saveItem(input: {
  riderId: string; type: ItemType; bytes: Uint8Array; ext: string;
  clientMsgId?: string; transcript?: string; facts?: unknown; correctsItem?: string;
  receivedAt?: string; // demo history only; real evidence is always stamped with server time now
}): Item {
  if (input.clientMsgId) {
    const dup = db.prepare("SELECT * FROM items WHERE client_msg_id = ?").get(input.clientMsgId);
    if (dup) return dup as Item;
  }
  const ext = input.ext.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin";
  const id = nextId("items");
  const filePath = path.join(/*turbopackIgnore: true*/ evidenceDir, `${id}.${ext}`);
  fs.writeFileSync(filePath, input.bytes, { flag: "wx" }); // wx: never overwrite evidence
  const item: Item = {
    id, rider_id: input.riderId, type: input.type, file_path: filePath,
    transcript: input.transcript ?? null,
    facts_json: input.facts === undefined ? null : JSON.stringify(input.facts),
    sha256: sha256(input.bytes), received_at: input.receivedAt ?? new Date().toISOString(),
    corrects_item: input.correctsItem ?? null, client_msg_id: input.clientMsgId ?? null,
  };
  try {
    db.prepare(
      `INSERT INTO items (id, rider_id, type, file_path, transcript, facts_json, sha256, received_at, corrects_item, client_msg_id)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ).run(item.id, item.rider_id, item.type, item.file_path, item.transcript, item.facts_json,
          item.sha256, item.received_at, item.corrects_item, item.client_msg_id);
  } catch (e) {
    fs.rmSync(filePath, { force: true }); // no row, so the file would block this ID forever
    throw e;
  }
  return item;
}

export function verifyFile(filePath: string, expected: string) {
  if (!fs.existsSync(filePath)) return { ok: false, expected, actual: null };
  const actual = sha256(fs.readFileSync(filePath));
  return { ok: actual === expected, expected, actual };
}

export function verifyItem(id: string) {
  const item = db.prepare("SELECT * FROM items WHERE id = ?").get(id) as Item | undefined;
  if (!item) return null;
  return verifyFile(item.file_path, item.sha256);
}

// Status-page self-test: known digest, then the same verify path on an untouched and a tampered file.
export function hashSelfTest() {
  const known = sha256(new TextEncoder().encode("abc")) ===
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bbd-")), "sample.txt");
  const bytes = new TextEncoder().encode("Customer not delivered, 9:40 ki security ki ichanu");
  fs.writeFileSync(file, bytes);
  const untouched = verifyFile(file, sha256(bytes)).ok;
  fs.appendFileSync(file, "!");
  const tamperCaught = !verifyFile(file, sha256(bytes)).ok;
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  return { ok: known && untouched && tamperCaught, known, untouched, tamperCaught };
}

/** Only real image formats count as photos or screenshots: the magic bytes decide, not the sender's claimed type. */
export function imageExt(b: Uint8Array): "png" | "jpg" | "webp" | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "webp";
  return null;
}
