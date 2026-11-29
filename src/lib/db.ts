import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config";

export const evidenceDir = path.join(config.dataDir, "evidence");
export const casesDir = path.join(config.dataDir, "cases");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS riders (
  id TEXT PRIMARY KEY, phone TEXT, name TEXT, app TEXT, store TEXT,
  state TEXT, language TEXT, consent_at TEXT
);
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY, rider_id TEXT NOT NULL REFERENCES riders(id),
  type TEXT NOT NULL CHECK (type IN ('voice','text','photo','screenshot','correction')),
  file_path TEXT NOT NULL, transcript TEXT, facts_json TEXT,
  sha256 TEXT NOT NULL, received_at TEXT NOT NULL,
  corrects_item TEXT REFERENCES items(id), client_msg_id TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS cases (
  id TEXT PRIMARY KEY, rider_id TEXT NOT NULL REFERENCES riders(id),
  type TEXT NOT NULL CHECK (type IN ('block','pay')), facts_json TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','in review','resolved')),
  rule_version TEXT, deadline_at TEXT, pdf_path TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS case_items (
  case_id TEXT NOT NULL REFERENCES cases(id), item_id TEXT NOT NULL REFERENCES items(id),
  PRIMARY KEY (case_id, item_id)
);
CREATE TABLE IF NOT EXISTS outcomes (
  case_id TEXT NOT NULL REFERENCES cases(id),
  result TEXT NOT NULL CHECK (result IN ('ID restored','pay recovered','rejected')),
  amount_inr INTEGER, recorded_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversation_state (
  rider_id TEXT PRIMARY KEY REFERENCES riders(id), flow TEXT, step TEXT, pending_question TEXT
);
-- Chat history, so a reload resumes the conversation. client_msg_id makes a repeated send a no-op.
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, rider_id TEXT NOT NULL REFERENCES riders(id),
  role TEXT NOT NULL CHECK (role IN ('rider','bot')), lang TEXT, text TEXT NOT NULL, text_en TEXT,
  card_json TEXT, client_msg_id TEXT UNIQUE, created_at TEXT NOT NULL,
  voice_key TEXT -- bot line id, set only for fixed lines (no IDs or times) so a team recording can play instead
);
-- The Delivery Diary ledger: one row per handover, each carrying the hash of the row before it.
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY, rider_id TEXT NOT NULL REFERENCES riders(id), order_id TEXT,
  voice_item TEXT REFERENCES items(id), photo_item TEXT REFERENCES items(id), location_json TEXT,
  status TEXT NOT NULL CHECK (status IN ('sealed','voice only')), sealed_at TEXT NOT NULL,
  seq INTEGER NOT NULL UNIQUE, prev_hash TEXT NOT NULL, entry_hash TEXT NOT NULL
);
`;

// Demo numbering starts where the script expects: first item BBD-0412, first case CASE-0031.
const ID_BASE = {
  items: { prefix: "BBD", base: 411 }, cases: { prefix: "CASE", base: 30 }, entries: { prefix: "SRB", base: 0 },
} as const;

function seed(db: DatabaseSync) {
  db.prepare(
    "INSERT OR IGNORE INTO riders (id, phone, name, app, store, state, language) VALUES (?,?,?,?,?,?,?)",
  ).run("ravi", "+91-90000-00000", null, null, null, "Telangana", "te");
}

const SCHEMA_VERSION = 5;
const TABLES = ["entries", "outcomes", "case_items", "cases", "items", "conversation_state", "messages", "riders"];

function open() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(config.dataDir, "bbd.sqlite"));
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  if (user_version !== SCHEMA_VERSION) {
    // shortcut: prototype data is demo-only, so an old schema is rebuilt, not migrated. Write real migrations before pilots.
    db.exec(TABLES.map((t) => `DROP TABLE IF EXISTS ${t};`).join(" "));
    for (const dir of [evidenceDir, casesDir]) fs.rmSync(dir, { recursive: true, force: true });
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.mkdirSync(casesDir, { recursive: true });
  db.exec(SCHEMA);
  seed(db);
  return db;
}

// One connection per process, opened on first use (never at import: `next build` imports every route in parallel
// workers, and opening there raced on the schema). Survives dev hot reloads.
const g = globalThis as unknown as { bbdDb?: DatabaseSync };
const conn = () => (g.bbdDb ??= open());
export const db = new Proxy({} as DatabaseSync, {
  get(_, key) {
    const d = conn();
    const v = Reflect.get(d, key, d);
    return typeof v === "function" ? v.bind(d) : v;
  },
});

// Items, cases and entries are append-only, so the row count gives the next number.
export function nextId(table: keyof typeof ID_BASE) {
  const { prefix, base } = ID_BASE[table];
  const { n } = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
  return `${prefix}-${String(base + n + 1).padStart(4, "0")}`;
}

// Demo-only: wipes everything so the video can be retaken from a clean start.
export function resetDemo() {
  db.exec(`DELETE FROM entries; DELETE FROM outcomes; DELETE FROM case_items; DELETE FROM cases;
           DELETE FROM items; DELETE FROM conversation_state; DELETE FROM messages; DELETE FROM riders;`);
  for (const dir of [evidenceDir, casesDir]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
  seed(db);
}
