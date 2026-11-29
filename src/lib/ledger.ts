// SARBAK's black box: each Delivery Diary entry carries the hash of the entry before it, so changing any old
// entry (its row or its photo/voice file) breaks the chain visibly from that link on. No blockchain needed.
import fs from "node:fs";
import { config } from "./config";
import { db, nextId } from "./db";
import { sha256, verifyFile, type Item } from "./evidence";

export const GENESIS = "0".repeat(64);

export type EntryStatus = "sealed" | "voice only";
export type Location = { lat: number; lon: number; accuracy?: number };

export type Entry = {
  id: string; rider_id: string; order_id: string | null; voice_item: string | null; photo_item: string | null;
  location_json: string | null; status: EntryStatus; sealed_at: string; seq: number; prev_hash: string; entry_hash: string;
};

const itemSha = (id: string | null) =>
  id ? ((db.prepare("SELECT sha256 FROM items WHERE id = ?").get(id) as { sha256: string } | undefined)?.sha256 ?? "missing") : "";

/** The hash is over a fixed-order array, so the same entry always hashes the same way. */
function hashOf(e: Omit<Entry, "entry_hash" | "seq">) {
  return sha256(new TextEncoder().encode(JSON.stringify([
    e.prev_hash, e.id, e.rider_id, e.order_id, itemSha(e.voice_item), itemSha(e.photo_item), e.location_json, e.status, e.sealed_at,
  ])));
}

export function sealEntry(input: {
  riderId: string; orderId?: string | null; voiceItem?: string | null; photoItem?: string | null; location?: Location | null;
  sealedAt?: string; // demo history only; real entries are always sealed at server time now
}): Entry {
  if (!input.voiceItem && !input.photoItem) throw new Error("An entry needs a voice note or a photo.");
  db.exec("BEGIN IMMEDIATE"); // seq and prev_hash must come from the same moment
  try {
    const last = db.prepare("SELECT seq, entry_hash FROM entries ORDER BY seq DESC LIMIT 1").get() as
      { seq: number; entry_hash: string } | undefined;
    const base = {
      id: nextId("entries"), rider_id: input.riderId, order_id: input.orderId ?? null,
      voice_item: input.voiceItem ?? null, photo_item: input.photoItem ?? null,
      location_json: input.location ? JSON.stringify(input.location) : null,
      status: (input.voiceItem && input.photoItem ? "sealed" : "voice only") as EntryStatus,
      sealed_at: input.sealedAt ?? new Date().toISOString(), prev_hash: last?.entry_hash ?? GENESIS,
    };
    const entry: Entry = { ...base, seq: (last?.seq ?? 0) + 1, entry_hash: hashOf(base) };
    db.prepare(`INSERT INTO entries (id, rider_id, order_id, voice_item, photo_item, location_json, status, sealed_at, seq, prev_hash, entry_hash)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(entry.id, entry.rider_id, entry.order_id, entry.voice_item, entry.photo_item, entry.location_json,
           entry.status, entry.sealed_at, entry.seq, entry.prev_hash, entry.entry_hash);
    db.exec("COMMIT");
    return entry;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export type LinkState = "intact" | "broken" | "after break";
export type LinkCheck = {
  entry: Entry; state: LinkState;
  filesOk: boolean; rowOk: boolean; linkOk: boolean; // why a link is broken, for the union view
};

/** Walks the whole chain: files unchanged, each row re-hashes to itself, and each row points at the one before. */
export function verifyChain(): { ok: boolean; firstBroken: string | null; links: LinkCheck[] } {
  const entries = db.prepare("SELECT * FROM entries ORDER BY seq").all() as Entry[];
  let prev = GENESIS, broken: string | null = null;
  const links = entries.map((entry) => {
    const files = [entry.voice_item, entry.photo_item].filter(Boolean).map((id) =>
      db.prepare("SELECT file_path, sha256 FROM items WHERE id = ?").get(id) as Pick<Item, "file_path" | "sha256"> | undefined);
    const filesOk = files.every((f) => f && verifyFile(f.file_path, f.sha256).ok);
    const { entry_hash, ...rest } = entry; // seq is not hashed: order is already fixed by prev_hash
    const rowOk = hashOf(rest) === entry_hash;
    const linkOk = entry.prev_hash === prev;
    prev = entry_hash;
    const bad = !(filesOk && rowOk && linkOk);
    if (bad && !broken) broken = entry.id;
    const state: LinkState = bad ? "broken" : broken ? "after break" : "intact";
    return { entry, state, filesOk, rowOk, linkOk };
  });
  return { ok: !broken, firstBroken: broken, links };
}

export function getEntry(id: string) {
  return (db.prepare("SELECT * FROM entries WHERE id = ?").get(id) as Entry | undefined) ?? null;
}

export function riderEntries(riderId: string, fromIso: string, toIso: string) {
  return db.prepare("SELECT * FROM entries WHERE rider_id = ? AND sealed_at BETWEEN ? AND ? ORDER BY seq")
    .all(riderId, fromIso, toIso) as Entry[];
}

// ---- live tamper demo (mock mode only) ----
// It changes one byte of an old entry's photo, the way a forged edit would, and keeps the original beside it so
// Restore puts the exact bytes back. Real evidence is never touched outside this demo.

const photoPath = (e: Entry) =>
  (db.prepare("SELECT file_path FROM items WHERE id = ?").get(e.photo_item) as { file_path: string } | undefined)?.file_path;

export function tamperDemo(): { entryId: string } {
  if (!config.mockMode) throw new Error("The tamper demo only runs in mock mode.");
  const target = db.prepare("SELECT * FROM entries WHERE photo_item IS NOT NULL ORDER BY seq LIMIT 1").get() as Entry | undefined;
  const file = target && photoPath(target);
  if (!target || !file) throw new Error("Seal at least one delivery with a photo first.");
  if (!fs.existsSync(`${file}.orig`)) fs.copyFileSync(file, `${file}.orig`);
  const bytes = fs.readFileSync(file);
  bytes[bytes.length - 1] ^= 0xff; // flip the last byte: same size, different fingerprint
  fs.writeFileSync(file, bytes);
  return { entryId: target.id };
}

export function restoreTamper(): number {
  const entries = db.prepare("SELECT * FROM entries WHERE photo_item IS NOT NULL").all() as Entry[];
  let restored = 0;
  for (const e of entries) {
    const file = photoPath(e);
    if (file && fs.existsSync(`${file}.orig`)) {
      fs.renameSync(`${file}.orig`, file);
      restored++;
    }
  }
  return restored;
}

/** One entry's chain state, for the public verify page. Null when there is no such entry. */
export function verifyEntry(id: string): LinkCheck | null {
  return verifyChain().links.find((l) => l.entry.id === id) ?? null;
}

export const verifyUrl = (id: string) => `${config.publicUrl}/verify/${encodeURIComponent(id)}`;
