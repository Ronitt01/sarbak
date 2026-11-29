// The rider conversation as a small state machine. Every channel (web chat now, WhatsApp later) calls handle().
import { db, nextId } from "../db";
import { saveItem, type Item } from "../evidence";
import { transcribe } from "../speech";
import { readPhotoSample, readScreenshot, type ScreenshotFields } from "../screenshots";
import { config } from "../config";
import { checkBlock, type BlockFacts, type RuleResult } from "../rules";
import { writeCasePdf } from "../pdf";
import { detectLang, isFileIt, isNo, isYes, words, type Lang } from "./lang";
import {
  classify, extractDate, extractFacts, extractOrderId, extractProfile, extractTime, formatTime, numbersToReadBack, timeDiff, todayIST,
  APPS, type Facts, type Profile, type Time,
} from "./extract";
import { fmtClock, fmtDate, orderName, t, type Key, type Vars } from "./strings";
import { getEntry, riderEntries, sealEntry, type Entry, type Location } from "../ledger";

// shortcut: one seeded rider and no login; add a session cookie when real riders sign up.
export const RIDER_ID = "ravi";

export type Card =
  | { kind: "receipt"; itemId: string; time: string; sha8: string; itemType: Item["type"] }
  | { kind: "facts"; title: string; rows: [string, string][] }
  | { kind: "buttons"; buttons: { label: string; send: string }[] }
  | { kind: "summary"; lines: { text: string; en: string }[] }
  | { kind: "case"; caseId: string }
  | { kind: "voice"; itemId: string | null }
  | { kind: "screenshot"; itemId: string }
  | { kind: "photo"; itemId: string }
  | { kind: "seal"; entryId: string; status: Entry["status"]; orderId: string | null; time: string; hash8: string; located: boolean }
  | { kind: "location"; buttons: { send: string; skip: string } }
  | { kind: "proof"; entries: { id: string; orderId: string | null; time: string; status: Entry["status"]; located: boolean }[] }
  | { kind: "outcome"; result: string };

export type Msg = {
  id: number; role: "rider" | "bot"; lang: Lang; text: string; text_en: string | null;
  cards: Card[]; created_at: string; ephemeral?: boolean; voiceKey?: string | null;
};

export type Step =
  | "consent" | "profile" | "profile_confirm" | "ready" | "readback" | "fix" | "mismatch"
  | "block_when" | "block_why" | "block_warned" | "block_warn_date" | "confirm_share";

type State = {
  step: Step; noise: number; profile: Profile; asking?: keyof Profile;
  statement?: { itemId: string; facts: Facts };
  mismatch?: { said: string; shown: string; saidTime: Time; shownTime: Time; shotId: string; back: Step };
  block?: BlockFacts & { itemId?: string; entries?: string[] }; // entries: black-box proof pulled for this block
  rule?: RuleResult;
  open: string[];
  lastLang?: Lang;
  // Delivery Diary pair waiting for its other half. location: undefined = not asked yet, null = rider skipped.
  diary?: {
    voiceItem?: string; photoItem?: string; orderId?: string; risky?: boolean;
    since: string; reminded?: boolean; askedLocation?: boolean; location?: Location | null;
  };
};

export type Input = {
  clientMsgId: string;
  kind: "text" | "chip" | "button" | "voice" | "screenshot" | "photo" | "location";
  location?: Location;
  text?: string; // typed text, demo phrase, button value, or the browser's transcript of a voice note
  display?: string; // what the rider's bubble shows when it differs from text (a button label)
  audio?: { bytes: Uint8Array; mime: string };
  image?: { bytes: Uint8Array; ext: string };
};

type Rider = {
  id: string; name: string | null; app: string | null; store: string | null; state: string;
  language: Lang; consent_at: string | null;
};

const QUESTION_STEPS: Partial<Record<Step, Key>> = {
  block_when: "block_when", block_why: "block_why", block_warned: "block_warned", block_warn_date: "block_warn_date",
};

// ---------- storage ----------

const getRider = () => db.prepare("SELECT * FROM riders WHERE id = ?").get(RIDER_ID) as Rider;

function loadState(): State {
  const row = db.prepare("SELECT step, pending_question FROM conversation_state WHERE rider_id = ?").get(RIDER_ID) as
    { step: Step; pending_question: string } | undefined;
  return row ? { ...(JSON.parse(row.pending_question) as State), step: row.step } : { step: "consent", noise: 0, profile: {}, open: [] };
}

function saveState(s: State) {
  const flow = s.step.startsWith("block") ? "block" : s.step === "confirm_share" ? "file" : ["consent", "profile", "profile_confirm"].includes(s.step) ? "onboard" : "report";
  db.prepare(`INSERT INTO conversation_state (rider_id, flow, step, pending_question) VALUES (?,?,?,?)
              ON CONFLICT(rider_id) DO UPDATE SET flow = excluded.flow, step = excluded.step, pending_question = excluded.pending_question`)
    .run(RIDER_ID, flow, s.step, JSON.stringify(s));
}

type Row = { id: number; role: "rider" | "bot"; lang: Lang; text: string; text_en: string | null; card_json: string | null; created_at: string; voice_key: string | null };
const toMsg = ({ id, role, lang, text, text_en, card_json, created_at, voice_key }: Row): Msg =>
  ({ id, role, lang, text, text_en, created_at, voiceKey: voice_key, cards: card_json ? (JSON.parse(card_json) as Card[]) : [] });

function insertMsg(role: "rider" | "bot", lang: Lang, text: string, textEn: string | null, cards: Card[], clientMsgId?: string, voiceKey?: string): Msg {
  const created_at = new Date().toISOString();
  const r = db.prepare(
    "INSERT INTO messages (rider_id, role, lang, text, text_en, card_json, client_msg_id, created_at, voice_key) VALUES (?,?,?,?,?,?,?,?,?)",
  ).run(RIDER_ID, role, lang, text, textEn, cards.length ? JSON.stringify(cards) : null, clientMsgId ?? null, created_at, voiceKey ?? null);
  return { id: Number(r.lastInsertRowid), role, lang, text, text_en: textEn, cards, created_at, voiceKey: voiceKey ?? null };
}

export function listMessages(afterId = 0): Msg[] {
  return (db.prepare("SELECT * FROM messages WHERE rider_id = ? AND id > ? ORDER BY id").all(RIDER_ID, afterId) as Row[]).map(toMsg);
}

/** First visit: the bot asks for consent before anything is saved. */
export function ensureGreeting() {
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM messages WHERE rider_id = ?").get(RIDER_ID) as { n: number };
  if (n === 0) {
    const lang = getRider().language;
    insertMsg("bot", lang, t("consent_ask", lang), lang === "en" ? null : t("consent_ask", "en"), [], undefined, "consent_ask");
  }
}

// ---------- helpers ----------

const receiptCard = (i: Item): Card => ({ kind: "receipt", itemId: i.id, time: i.received_at, sha8: i.sha256.slice(0, 8), itemType: i.type });

function factsCard(f: Facts): Card | null {
  const rows: [string, string][] = [];
  if (f.event) rows.push(["Event", { block: "ID blocked", pay: "Pay problem", delivery: "Delivery dispute" }[f.event]]);
  if (f.time) rows.push(["Time", formatTime(f.time)]);
  if (f.date) rows.push(["Date", f.date]);
  if (f.orderId) rows.push(["Order ID", f.orderId]);
  if (f.amount !== undefined) rows.push(["Amount", `₹${f.amount}`]);
  if (f.places.length) rows.push(["Place", f.places.join(", ")]);
  if (f.people.length) rows.push(["People", f.people.join(", ")]);
  return rows.length ? { kind: "facts", title: "Machine-read from your words", rows } : null;
}

function screenshotCard(f: ScreenshotFields): Card {
  const rows: [string, string][] = [];
  if (f.orderId) rows.push(["Order ID", f.orderId]);
  if (f.time) rows.push(["Time", formatTime(f.time)]);
  if (f.status) rows.push(["Status", f.status]);
  if (f.payout !== undefined) rows.push(["Payout", `₹${f.payout}`]);
  if (f.reason) rows.push(["Reason", f.reason]);
  return { kind: "facts", title: "Machine-read from the screenshot", rows };
}

const unclear = (text: string) => (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 2;
const capWords = (s: string) => s.trim().split(/\s+/).slice(0, 3).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

// ---------- the conversation ----------

class Turn {
  out: Msg[] = [];
  diaryUsed = false;
  constructor(public rider: Rider, public st: State, public lang: Lang) {}

  say(key: Key, vars: Vars = {}, cards: Card[] = []) {
    const text = t(key, this.lang, vars);
    // Only fixed lines get a voice key: a recording must never read out a different ID, time or name.
    this.out.push(insertMsg("bot", this.lang, text, this.lang === "en" ? null : t(key, "en", vars), cards, undefined, Object.keys(vars).length ? undefined : key));
  }

  /** A bot message built from several lines, each with its English version. */
  sayLines(lines: { key: Key; vars?: Vars }[], cards: Card[] = []) {
    const text = lines.map((l) => t(l.key, this.lang, l.vars)).join(" ");
    const en = lines.map((l) => t(l.key, "en", l.vars)).join(" ");
    this.out.push(insertMsg("bot", this.lang, text, this.lang === "en" ? null : en, cards));
  }

  buttons(...keys: [Key, string][]): Card {
    return { kind: "buttons", buttons: keys.map(([k, send]) => ({ label: t(k, this.lang), send })) };
  }
}

export async function handle(input: Input): Promise<Msg[]> {
  // A repeated send (same client message ID) is stored once; return what it produced the first time.
  const dup = db.prepare("SELECT id FROM messages WHERE client_msg_id = ?").get(input.clientMsgId) as { id: number } | undefined;
  if (dup) return listMessages(dup.id - 1);

  // Speech layers: Sarvam (key) -> browser transcript sent with the audio -> nothing (treated as noise).
  // Transcribe before loading state: nothing may await between load and save, or a poll's tick() could be overwritten.
  let text = (input.text ?? "").trim();
  if (input.kind === "voice" && input.audio) {
    const stt = await transcribe(new Blob([new Uint8Array(input.audio.bytes)], { type: input.audio.mime }));
    if (stt) text = stt.text;
  }
  // Same rule for reading a screenshot with Claude (a network call): do it before loading state.
  const shotFields = input.kind === "screenshot" && input.image ? await readScreenshot(input.image.bytes, input.image.ext) : null;
  const rider = getRider();
  const st = loadState();
  // Reply in this message's language; short replies ("haan", "file it") keep the last one.
  // The rider's saved language (used for the PDF) stays the profile language.
  const detected = detectLang(text);
  if (detected) st.lastLang = detected;
  const turn = new Turn(rider, st, detected ?? st.lastLang ?? rider.language ?? "en");

  if (!rider.consent_at) return consentTurn(turn, input, text);

  expireDiary(turn); // a note that waited too long for its photo is reminded or kept as voice only

  // Screenshots, handover photos and location shares can arrive at any step after consent.
  if (input.kind === "screenshot" && input.image) {
    screenshotTurn(turn, input, shotFields);
    saveState(st);
    return turn.out;
  }
  if (input.kind === "photo" && input.image) {
    diaryPhoto(turn, input);
    saveState(st);
    return turn.out;
  }
  if (input.kind === "location" || text === "location:skip") {
    diaryLocation(turn, input);
    saveState(st);
    return turn.out;
  }
  if (text === "demo:history" && config.mockMode) {
    demoHistory(turn, input);
    saveState(st);
    return turn.out;
  }

  // Voice notes are evidence the moment they arrive (after consent), even when unclear.
  let voiceItem: Item | undefined;
  if (input.kind === "voice" && input.audio) {
    voiceItem = saveItem({
      riderId: RIDER_ID, type: "voice", bytes: input.audio.bytes, ext: input.audio.mime.split("/")[1]?.split(";")[0] ?? "webm",
      clientMsgId: input.clientMsgId, transcript: text, facts: text ? extractFacts(text) : undefined,
    });
  }

  const isVoice = input.kind === "voice";
  const riderText = isVoice && unclear(text) ? "(voice note, not clear)" : (input.display ?? text);
  turn.out.push(insertMsg("rider", turn.lang, riderText, null, isVoice ? [{ kind: "voice", itemId: voiceItem?.id ?? null }] : [], input.clientMsgId));

  // The audio is the evidence: a note sent right after a handover photo seals even if nobody could transcribe it.
  const completesPhoto = isVoice && st.step === "ready" && pendingPhoto(st);
  if (isVoice && unclear(text) && !completesPhoto) {
    st.noise += 1;
    if (st.noise >= 2) {
      turn.say("noise_buttons", {}, [turn.buttons(["btn_delivery", "intent:delivery"], ["btn_block", "intent:block"], ["btn_pay", "intent:pay"])]);
    } else turn.say("noise_retry");
    saveState(st);
    return turn.out;
  }
  st.noise = 0;

  const ctx = { text, input, voiceItem };
  if (isFileIt(text) && !["profile", "profile_confirm", "confirm_share"].includes(st.step)) startFile(turn);
  else if (st.step === "ready" && wantsDiary(st, text)) diaryNote(turn, ctx);
  else await STEPS[st.step](turn, ctx);

  // Any other voice answer is still the rider's evidence for the next case (diary notes live in the ledger instead).
  if (voiceItem && !turn.diaryUsed && !st.open.includes(voiceItem.id)) st.open.push(voiceItem.id);
  saveState(st);
  return turn.out;
}

type Ctx = { text: string; input: Input; voiceItem?: Item };

function consentTurn(turn: Turn, input: Input, text: string): Msg[] {
  // Nothing is saved before consent: the rider's own message is shown but not stored.
  const shown: Msg = { id: 0, role: "rider", lang: turn.lang, text: input.display ?? (text || "(voice note)"), text_en: null, cards: [], created_at: new Date().toISOString(), ephemeral: true };
  if (input.kind === "text" || input.kind === "chip" || input.kind === "button" || input.kind === "voice") {
    if (isYes(text)) {
      db.prepare("UPDATE riders SET consent_at = ? WHERE id = ?").run(new Date().toISOString(), RIDER_ID);
      turn.out.push(insertMsg("rider", turn.lang, text, null, [], input.clientMsgId));
      turn.st.step = "profile";
      turn.say("profile_ask");
      saveState(turn.st);
      return turn.out;
    }
  }
  turn.out.unshift(shown);
  turn.say(isNo(text) ? "consent_declined" : "consent_ask");
  return turn.out;
}

function saveStatement(turn: Turn, ctx: Ctx, type: "text" | "correction" = "text", correctsItem?: string): Item {
  if (ctx.voiceItem && type === "text") return ctx.voiceItem;
  const item = saveItem({
    riderId: RIDER_ID, type, bytes: new TextEncoder().encode(ctx.text), ext: "txt",
    clientMsgId: type === "text" ? `${ctx.input.clientMsgId}:item` : `${ctx.input.clientMsgId}:fix`,
    transcript: ctx.text, facts: extractFacts(ctx.text), correctsItem,
  });
  turn.st.open.push(item.id);
  return item;
}

const receiptKey = (i: Item): Key => (i.type === "voice" ? "receipt_voice" : "receipt_text");

function askProfile(turn: Turn) {
  const p = turn.st.profile;
  const missing = (["name", "app", "store"] as const).find((k) => !p[k]);
  if (missing) {
    turn.st.asking = missing;
    turn.st.step = "profile";
    turn.say(`profile_field_${missing}` as Key);
    return;
  }
  turn.st.asking = undefined;
  turn.st.step = "profile_confirm";
  turn.say("profile_confirm", { name: p.name!, app: p.app!, store: p.store! });
}

function profileAnswer(turn: Turn, text: string) {
  const found = extractProfile(text);
  const p = turn.st.profile;
  for (const k of ["name", "app", "store"] as const) if (found[k]) p[k] = found[k];
  // Asked for one field and got a short free answer: take it as that field, in the rider's own words.
  const asked = turn.st.asking;
  if (asked && !found[asked] && words(text).length <= 3 && !isYes(text) && !isNo(text)) {
    p[asked] = asked === "app" ? (APPS.find((a) => a.toLowerCase() === text.toLowerCase().replace(/\s/g, "")) ?? capWords(text)) : capWords(text.replace(/\bstore\b/i, ""));
  }
  askProfile(turn);
}

function enterReady(turn: Turn) {
  turn.st.step = "ready";
}

function handleStatement(turn: Turn, ctx: Ctx) {
  const facts = extractFacts(ctx.text);
  if (facts.event === "block") {
    const item = saveStatement(turn, ctx);
    if (!turn.st.open.includes(item.id)) turn.st.open.push(item.id);
    turn.st.block = { itemId: item.id };
    turn.say(receiptKey(item), { id: item.id, time: fmtClock(item.received_at) }, [receiptCard(item)]);
    turn.st.step = "block_when";
    turn.say("block_when");
    return;
  }
  if (facts.event || words(ctx.text).length >= 4) {
    const item = saveStatement(turn, ctx);
    if (!turn.st.open.includes(item.id)) turn.st.open.push(item.id);
    turn.st.statement = { itemId: item.id, facts };
    const fc = factsCard(facts);
    turn.say(receiptKey(item), { id: item.id, time: fmtClock(item.received_at) }, fc ? [receiptCard(item), fc] : [receiptCard(item)]);
    const nums = numbersToReadBack(facts);
    if (nums) {
      turn.st.step = "readback";
      turn.say("readback", { facts: nums });
    } else {
      enterReady(turn);
      turn.say("send_screenshot");
    }
    return;
  }
  turn.say("what_happened", {}, [turn.buttons(["btn_delivery", "intent:delivery"], ["btn_block", "intent:block"], ["btn_pay", "intent:pay"])]);
}

function saveCorrection(turn: Turn, ctx: Ctx, transcript: string, facts: Partial<Facts>) {
  const target = turn.st.statement!;
  const item = saveItem({
    riderId: RIDER_ID, type: "correction", bytes: new TextEncoder().encode(transcript), ext: "txt",
    clientMsgId: `${ctx.input.clientMsgId}:fix`, transcript, facts, correctsItem: target.itemId,
  });
  turn.st.open.push(item.id);
  target.facts = { ...target.facts, ...Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined)) } as Facts;
  turn.say("fix_saved", { id: item.id }, [receiptCard(item)]);
}

function finishBlock(turn: Turn) {
  const rule = checkBlock(turn.rider.state, turn.st.block!);
  turn.st.rule = rule;
  enterReady(turn);
  const card: Card = { kind: "facts", title: `Rule check: ${rule.state} (${rule.ruleVersion})`, rows: [["Result", rule.verdict], ...rule.findings.map((f) => ["Finding", f] as [string, string])] };
  if (rule.verdict === "notice may be missing") {
    if (rule.daysGiven !== undefined) turn.say("rule_short", { days: rule.daysGiven, need: rule.noticeDays ?? "" }, [card]);
    else turn.say("rule_missing", {}, [card]);
  } else turn.say("rule_review", {}, [card]);
}

function blockedOnLabel(b: BlockFacts, lang: Lang) {
  return b.blockedOn ? fmtDate(b.blockedOn, lang) : (b.blockedOnText ?? "?");
}

function startFile(turn: Turn) {
  const st = turn.st;
  if (st.open.length === 0) {
    turn.say("nothing_to_file");
    return;
  }
  const r = turn.rider;
  const who = { name: r.name ?? "?", app: r.app ?? "?", store: r.store ?? "?" };
  const lines: { key: Key; vars?: Vars }[][] = [];
  if (st.block) {
    lines.push([{ key: "sum_block", vars: { ...who, date: (l: Lang) => blockedOnLabel(st.block!, l) } }]);
    lines.push([
      st.block.reasonGiven === false || st.block.reasonGiven == null ? { key: "sum_reason_no" } : { key: "sum_reason_yes", vars: { reason: st.block.reason ?? "" } },
      st.block.noticeGiven ? { key: "sum_notice_yes", vars: { date: (l: Lang) => (st.block!.noticeDate ? fmtDate(st.block!.noticeDate, l) : "?") } } : { key: "sum_notice_no" },
    ]);
  } else {
    const f = st.statement?.facts;
    lines.push([{ key: "sum_pay", vars: { ...who, date: (l: Lang) => fmtDate(f?.date ?? todayIST(), l) } }]);
    lines.push([{ key: "sum_statement", vars: { facts: (f && numbersToReadBack(f)) || "-" } }]);
  }
  const proof = proofEntries(st);
  lines.push([
    { key: "sum_evidence", vars: { ids: st.open.join(", "), n: st.open.length } },
    ...(proof.length ? [{ key: "sum_proof" as Key, vars: { ids: proof.map((e) => e.id).join(", "), sealed: proof.filter((e) => e.status === "sealed").length } }] : []),
  ]);
  const summary: Card = {
    kind: "summary",
    lines: lines.map((parts) => ({
      text: parts.map((p) => t(p.key, turn.lang, p.vars)).join(" "),
      en: parts.map((p) => t(p.key, "en", p.vars)).join(" "),
    })),
  };
  st.step = "confirm_share";
  turn.say("confirm_share", {}, [summary]);
}

const proofEntries = (st: State) => (st.block?.entries ?? []).map(getEntry).filter((e): e is Entry => e !== null);

async function createCase(turn: Turn) {
  const st = turn.st;
  const id = nextId("cases");
  const facts = { profile: { name: turn.rider.name, app: turn.rider.app, store: turn.rider.store }, statement: st.statement?.facts, block: st.block, rule: st.rule };
  db.prepare("INSERT INTO cases (id, rider_id, type, facts_json, status, rule_version, created_at) VALUES (?,?,?,?,?,?,?)")
    .run(id, RIDER_ID, st.block ? "block" : "pay", JSON.stringify(facts), "sent", st.rule?.ruleVersion ?? null, new Date().toISOString());
  const link = db.prepare("INSERT OR IGNORE INTO case_items (case_id, item_id) VALUES (?, ?)");
  for (const itemId of st.open) link.run(id, itemId);
  // The sealed photos and notes travel with the case, so the union's Verify and the PDF cover them too.
  for (const e of proofEntries(st)) for (const itemId of [e.voice_item, e.photo_item]) if (itemId) link.run(id, itemId);
  try {
    const pdf = await writeCasePdf(id);
    db.prepare("UPDATE cases SET pdf_path = ? WHERE id = ?").run(pdf, id);
  } catch (e) {
    console.error("pdf failed; case is still sent and the PDF can be rebuilt", id, e); // never lose the case over a PDF
  }
  Object.assign(st, { open: [], statement: undefined, block: undefined, rule: undefined, mismatch: undefined });
  return id;
}

function screenshotTurn(turn: Turn, input: Input, shotFields: ScreenshotFields | null) {
  const st = turn.st;
  const img = input.image!;
  const fields = shotFields;
  const item = saveItem({ riderId: RIDER_ID, type: "screenshot", bytes: img.bytes, ext: img.ext, clientMsgId: input.clientMsgId, facts: fields ?? undefined });
  st.open.push(item.id);
  turn.out.push(insertMsg("rider", turn.lang, "", null, [{ kind: "screenshot", itemId: item.id }], input.clientMsgId));

  const parent = st.statement?.itemId ?? st.block?.itemId;
  const cards: Card[] = [receiptCard(item)];
  if (fields) cards.push(screenshotCard(fields));
  turn.say(parent ? "screenshot_added" : "screenshot_saved", { parent: parent ?? "", id: item.id }, cards);
  if (!fields) turn.say("screenshot_unread");

  const said = st.statement?.facts.time;
  if (fields?.time && said && timeDiff(said, fields.time) > 2 && !["consent", "profile", "profile_confirm", "confirm_share"].includes(st.step)) {
    st.mismatch = { said: formatTime(said), shown: formatTime(fields.time), saidTime: said, shownTime: fields.time, shotId: item.id, back: st.step === "mismatch" ? "ready" : st.step };
    st.step = "mismatch";
    turn.say("mismatch", { said: st.mismatch.said, shown: st.mismatch.shown }, [
      { kind: "buttons", buttons: [{ label: st.mismatch.said, send: st.mismatch.said }, { label: st.mismatch.shown, send: st.mismatch.shown }] },
    ]);
    return;
  }
  reask(turn);
}

/** After a side trip (screenshot, mismatch), repeat the open question so the rider knows where they are. */
function reask(turn: Turn) {
  const st = turn.st;
  const q = QUESTION_STEPS[st.step];
  if (q) turn.say(q);
  else if (st.step === "profile") askProfile(turn);
  else if (st.step === "profile_confirm") askProfile(turn);
  else if (st.step === "readback" && st.statement) turn.say("readback", { facts: numbersToReadBack(st.statement.facts) });
  else if (st.step === "confirm_share") turn.say("confirm_share");
}

// ---------- Delivery Diary: photo + voice, sealed into the ledger ----------

const PAIR_MS = 3 * 60_000; // the photo and the note must arrive within 3 minutes of each other
const now = () => new Date().toISOString();
const fresh = (iso: string) => Date.now() - Date.parse(iso) <= PAIR_MS;
const pendingPhoto = (st: State) => Boolean(st.diary?.photoItem && !st.diary.voiceItem && fresh(st.diary.since));

const COMPLAINT = /complaint|not deliver|deliver nahi|nahi mila|not received|raledu|cheyaledu|block|pay cut|kata/i;
const HANDOVER = /\b(diya|de diya|di|diye|rakh diya|ichanu|ichhanu|icchanu|ichesanu|gave|given|handed|delivered|left it|deliver kiya|deliver chesanu)\b/i;
// Left with someone other than the customer: worth a location.
const RISKY = /security|guard|watchman|gate|reception|neighbou?r|padosi|not answer|no answer|phone nahi|call nahi|ఎత్తలేదు/i;

/** A handover note ("Order 4821, gate 3 security ko diya"), not a complaint about one. */
export const isDiaryNote = (text: string) => !COMPLAINT.test(text) && (Boolean(extractOrderId(text)) || HANDOVER.test(text));

const wantsDiary = (st: State, text: string) =>
  !text.startsWith("intent:") && classify(text) !== "block" && (pendingPhoto(st) || isDiaryNote(text));

const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const isoDayBefore = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

function sealNow(turn: Turn) {
  const d = turn.st.diary!;
  const e = sealEntry({ riderId: RIDER_ID, orderId: d.orderId ?? null, voiceItem: d.voiceItem, photoItem: d.photoItem, location: d.location ?? null });
  turn.st.diary = undefined;
  const card: Card = {
    kind: "seal", entryId: e.id, status: e.status, orderId: e.order_id, time: e.sealed_at,
    hash8: e.entry_hash.slice(0, 8), located: Boolean(e.location_json),
  };
  if (e.status === "sealed") {
    turn.say("diary_sealed", { order: (l: Lang) => capFirst(orderName(e.order_id)(l)), time: fmtClock(e.sealed_at), id: e.id }, [card]);
  } else turn.say("diary_voice_only", { order: orderName(e.order_id), id: e.id }, [card]);
}

function trySeal(turn: Turn) {
  const d = turn.st.diary!;
  if (!d.voiceItem || !d.photoItem) return;
  if (d.risky && d.location === undefined) {
    d.askedLocation = true;
    d.since = now();
    return turn.say("diary_location_ask", {}, [{ kind: "location", buttons: { send: t("btn_location", turn.lang), skip: t("btn_skip", turn.lang) } }]);
  }
  sealNow(turn);
}

function diaryNote(turn: Turn, ctx: Ctx) {
  const st = turn.st;
  turn.diaryUsed = true;
  const item = ctx.voiceItem ?? saveItem({
    riderId: RIDER_ID, type: "text", bytes: new TextEncoder().encode(ctx.text), ext: "txt",
    clientMsgId: `${ctx.input.clientMsgId}:item`, transcript: ctx.text, facts: extractFacts(ctx.text),
  });
  const note = { voiceItem: item.id, orderId: extractOrderId(ctx.text), risky: RISKY.test(ctx.text), since: now() };
  if (pendingPhoto(st)) {
    Object.assign(st.diary!, note);
    return trySeal(turn);
  }
  if (st.diary?.voiceItem) sealNow(turn); // an earlier note still waiting for its photo is kept as voice only
  st.diary = note;
  turn.say("diary_voice_first", { order: orderName(note.orderId) });
}

function diaryPhoto(turn: Turn, input: Input) {
  const st = turn.st;
  const item = saveItem({ riderId: RIDER_ID, type: "photo", bytes: input.image!.bytes, ext: input.image!.ext, clientMsgId: input.clientMsgId });
  turn.out.push(insertMsg("rider", turn.lang, "", null, [{ kind: "photo", itemId: item.id }], input.clientMsgId));
  const d = st.diary;
  if (d?.voiceItem && !d.photoItem && fresh(d.since)) {
    d.photoItem = item.id;
    return trySeal(turn);
  }
  if (d?.voiceItem) sealNow(turn);
  st.diary = { photoItem: item.id, since: now() };
  turn.say("diary_photo_first");
}

function diaryLocation(turn: Turn, input: Input) {
  const shared = input.kind === "location" && input.location ? input.location : null;
  turn.out.push(insertMsg("rider", turn.lang, input.display ?? (shared ? "Location shared" : "Location not shared"), null, [], input.clientMsgId));
  const d = turn.st.diary;
  if (!d?.voiceItem || !d.photoItem) return; // nothing is waiting for a location
  d.location = shared;
  trySeal(turn);
}

/** One reminder for a missing photo, then the note is kept as voice only. An unanswered location prompt seals without it. */
function expireDiary(turn: Turn) {
  const d = turn.st.diary;
  if (!d?.voiceItem || fresh(d.since)) return false;
  if (d.photoItem) {
    d.location ??= null;
    sealNow(turn);
  } else if (!d.reminded) {
    d.reminded = true;
    d.since = now();
    turn.say("diary_remind", { order: orderName(d.orderId) });
  } else sealNow(turn);
  return true;
}

/** Called on every chat poll, so the 3-minute window needs no background job. */
export function tick() {
  const rider = getRider();
  if (!rider.consent_at) return;
  const st = loadState();
  if (expireDiary(new Turn(rider, st, st.lastLang ?? rider.language ?? "en"))) saveState(st);
}

const STEPS: Record<Step, (turn: Turn, ctx: Ctx) => void | Promise<void>> = {
  consent: (turn, { text }) => profileAnswer(turn, text), // consented but no saved state yet: carry on with the profile

  profile: (turn, { text }) => profileAnswer(turn, text),

  profile_confirm: (turn, { text }) => {
    if (isYes(text)) {
      const p = turn.st.profile;
      db.prepare("UPDATE riders SET name = ?, app = ?, store = ? WHERE id = ?").run(p.name!, p.app!, p.store!, RIDER_ID);
      turn.rider = getRider();
      enterReady(turn);
      turn.say("profile_saved", { name: p.name! });
    } else if (isNo(text) && Object.values(extractProfile(text)).every((v) => !v)) {
      turn.st.profile = {};
      turn.st.step = "profile";
      turn.say("profile_ask");
    } else profileAnswer(turn, text);
  },

  ready: (turn, ctx) => {
    const intent = ctx.text.match(/^intent:(delivery|block|pay)$/)?.[1];
    if (intent === "delivery") return turn.say("ask_delivery");
    if (intent === "pay") return turn.say("ask_pay");
    if (intent === "block") {
      turn.st.block = {};
      turn.st.step = "block_when";
      return turn.say("block_when");
    }
    handleStatement(turn, ctx);
  },

  readback: (turn, ctx) => {
    const { text } = ctx;
    const fixed = extractFacts(text);
    const hasNumbers = Boolean(numbersToReadBack(fixed));
    if (isYes(text) && !hasNumbers) {
      enterReady(turn);
      return turn.say("send_screenshot");
    }
    if (hasNumbers) {
      saveCorrection(turn, ctx, text, { time: fixed.time, date: fixed.date, orderId: fixed.orderId, amount: fixed.amount });
      enterReady(turn);
      return turn.say("send_screenshot");
    }
    if (isNo(text)) {
      turn.st.step = "fix";
      return turn.say("fix_ask");
    }
    turn.say("yes_or_no");
  },

  fix: (turn, ctx) => {
    const fixed = extractFacts(ctx.text);
    saveCorrection(turn, ctx, ctx.text, { time: fixed.time, date: fixed.date, orderId: fixed.orderId, amount: fixed.amount });
    enterReady(turn);
    turn.say("send_screenshot");
  },

  mismatch: (turn, ctx) => {
    const m = turn.st.mismatch!;
    const said = extractTime(ctx.text);
    const lower = ctx.text.toLowerCase();
    let chosen: Time | undefined;
    if (said && timeDiff(said, m.shownTime) === 0) chosen = m.shownTime;
    else if (said && timeDiff(said, m.saidTime) === 0) chosen = m.saidTime;
    else if (/screenshot|screen|स्क्रीन|స్క్రీన్/.test(lower)) chosen = m.shownTime;
    else if (/i said|maine|nenu cheppina|first|pehla|mera/.test(lower)) chosen = m.saidTime;
    if (!chosen) {
      return turn.say("mismatch_unclear", { said: m.said, shown: m.shown }, [
        { kind: "buttons", buttons: [{ label: m.said, send: m.said }, { label: m.shown, send: m.shown }] },
      ]);
    }
    const note = `Rider confirmed the time is ${formatTime(chosen)}. Statement ${turn.st.statement!.itemId} said ${m.said}; screenshot ${m.shotId} shows ${m.shown}.`;
    saveCorrection(turn, ctx, note, { time: chosen });
    turn.st.step = m.back;
    turn.st.mismatch = undefined;
    reask(turn);
  },

  block_when: (turn, { text }) => {
    const b = (turn.st.block ??= {});
    const time = extractTime(text);
    b.blockedOn = extractDate(text) ?? (time ? todayIST() : undefined);
    b.blockedOnText = text;
    turn.st.step = "block_why";
    // Pull the black box for the block day and the day before, when the complained-about deliveries happened.
    const to = b.blockedOn ?? todayIST();
    const from = isoDayBefore(to);
    const found = riderEntries(RIDER_ID, new Date(`${from}T00:00:00+05:30`).toISOString(), new Date(`${to}T23:59:59.999+05:30`).toISOString());
    b.entries = found.map((e) => e.id);
    const range = (l: Lang) => `${fmtDate(from, l)} – ${fmtDate(to, l)}`;
    const sealed = found.filter((e) => e.status === "sealed").length;
    turn.sayLines([
      { key: "noted", vars: { what: (l: Lang) => `${blockedOnLabel(b, l)}${time ? `, ${formatTime(time)}` : ""}` } },
      found.length ? { key: "proof_found", vars: { n: found.length, sealed, range } } : { key: "proof_none", vars: { range } },
      { key: "block_why" },
    ], found.length ? [proofCard(found)] : []);
  },

  block_why: (turn, { text }) => {
    const b = turn.st.block!;
    if (isNo(text)) b.reasonGiven = false;
    else {
      b.reasonGiven = true;
      b.reason = text.replace(/^(haan?|yes|avunu|ha)[,\s]*/i, "") || "given, not stated";
    }
    turn.st.step = "block_warned";
    turn.say("block_warned");
  },

  block_warned: (turn, { text }) => {
    const b = turn.st.block!;
    const date = extractDate(text);
    if (isNo(text) && !date) {
      b.noticeGiven = false;
      return finishBlock(turn);
    }
    if (isYes(text) || date) {
      b.noticeGiven = true;
      if (date) {
        b.noticeDate = date;
        return finishBlock(turn);
      }
      turn.st.step = "block_warn_date";
      return turn.say("block_warn_date");
    }
    turn.say("yes_or_no");
  },

  block_warn_date: (turn, { text }) => {
    const b = turn.st.block!;
    b.noticeDate = extractDate(text);
    finishBlock(turn);
  },

  confirm_share: async (turn, { text }) => {
    if (isYes(text)) {
      const caseId = await createCase(turn);
      enterReady(turn);
      return turn.say("sent", { case: caseId }, [{ kind: "case", caseId }]);
    }
    if (isNo(text)) {
      enterReady(turn);
      return turn.say("share_declined");
    }
    turn.say("yes_or_no");
  },
};

/** Called by the union side when it records an outcome. */
export function notifyOutcome(caseId: string, result: "ID restored" | "pay recovered" | "rejected", amount?: number): Msg {
  const lang = getRider().language;
  const key: Key = result === "ID restored" ? "outcome_restored" : result === "pay recovered" ? "outcome_paid" : "outcome_rejected";
  const vars = { amount: amount ?? 0 };
  return insertMsg("bot", lang, t(key, lang, vars), lang === "en" ? null : t(key, "en", vars), [{ kind: "outcome", result }, { kind: "case", caseId }],
    undefined, result === "pay recovered" ? undefined : key);
}

// ---------- demo phrases (mock mode) ----------

export type Chip = { text: string; tag: string; send?: string }; // send: value sent instead of the label

const proofCard = (entries: Entry[]): Card => ({
  kind: "proof",
  entries: entries.map((e) => ({ id: e.id, orderId: e.order_id, time: e.sealed_at, status: e.status, located: Boolean(e.location_json) })),
});

// Demo only (mock mode): two sealed deliveries from yesterday evening, so the "blocked this morning" story has
// history without waiting a day. Offered after consent, so nothing is saved before the rider agrees.
const HISTORY = [
  { order: "4819", time: "21:41", photo: "handover-door", note: "Order 4819, customer ko haath mein diya.", location: null },
  { order: "4820", time: "22:05", photo: "handover-gate", note: "Order 4820, gate 2 security ko diya, customer ne phone nahi uthaya.",
    location: { lat: 17.4652, lon: 78.3639, accuracy: 20 } },
] as const;

function demoHistory(turn: Turn, input: Input) {
  turn.out.push(insertMsg("rider", turn.lang, input.display ?? "Load yesterday's deliveries (demo)", null, [], input.clientMsgId));
  if (db.prepare("SELECT 1 FROM entries WHERE rider_id = ?").get(RIDER_ID)) return turn.say("demo_history_exists");
  const day = todayIST(-1);
  const sealed = HISTORY.map((h, i) => {
    const at = new Date(`${day}T${h.time}:00+05:30`).toISOString();
    const note = saveItem({
      riderId: RIDER_ID, type: "text", bytes: new TextEncoder().encode(h.note), ext: "txt", transcript: h.note,
      facts: extractFacts(h.note), receivedAt: at, clientMsgId: `${input.clientMsgId}:n${i}`,
    });
    const photo = saveItem({
      riderId: RIDER_ID, type: "photo", bytes: new Uint8Array(readPhotoSample(h.photo)), ext: "svg", receivedAt: at,
      clientMsgId: `${input.clientMsgId}:p${i}`,
    });
    return sealEntry({ riderId: RIDER_ID, orderId: h.order, voiceItem: note.id, photoItem: photo.id, location: h.location, sealedAt: at });
  });
  turn.say("demo_history", {}, [proofCard(sealed)]);
}

export function suggestions(): Chip[] {
  const st = loadState();
  const yesNo = [{ text: "Haan", tag: "Hinglish" }, { text: "Avunu", tag: "Telugu" }, { text: "No", tag: "English" }];
  switch (st.step) {
    case "consent": return [{ text: "Haan", tag: "Hinglish" }, { text: "Avunu", tag: "Telugu" }, { text: "Yes", tag: "English" }];
    case "profile": return [
      { text: "Main Ravi, QuickBasket, Kondapur store.", tag: "Hinglish" },
      { text: "Naa peru Ravi, QuickBasket, Kondapur store lo pani chestanu.", tag: "Telugu-English" },
      { text: "I am Ravi, QuickBasket, Kondapur store.", tag: "English" },
    ];
    case "profile_confirm": case "confirm_share": return yesNo;
    case "readback": return [{ text: "Haan, correct", tag: "Hinglish" }, { text: "No", tag: "English" }];
    case "fix": return [{ text: "9:45 ki", tag: "Telugu-English" }];
    case "mismatch": return [];
    case "block_when": return [
      { text: "Ivala podduna 8 gantalaku", tag: "Telugu" }, { text: "Aaj subah 8 baje", tag: "Hinglish" }, { text: "Today at 8 in the morning", tag: "English" },
    ];
    case "block_why": return [
      { text: "Cheppaledu", tag: "Telugu" }, { text: "Nahi, kuch nahi bataya", tag: "Hinglish" }, { text: "No reason given", tag: "English" },
    ];
    case "block_warned": return [
      { text: "Ledu, emi warning ivvaledu", tag: "Telugu" }, { text: "Nahi, koi warning nahi", tag: "Hinglish" }, { text: "No warning", tag: "English" },
    ];
    case "block_warn_date": return [{ text: "25 Nov", tag: "English" }];
    case "ready": {
      // Handover notes first: the Delivery Diary is the everyday flow. Complaints and commands follow.
      const chips: Chip[] = st.diary?.voiceItem ? [] : [
        { text: "Order 4821, gate 3 security ko diya.", tag: "Diary · Hinglish" },
        { text: "Order 4822, customer ki direct ga ichanu.", tag: "Diary · Telugu-English" },
        { text: "Order 4823, handed to the customer at the door.", tag: "Diary · English" },
      ];
      if (config.mockMode && !db.prepare("SELECT 1 FROM entries WHERE rider_id = ?").get(RIDER_ID)) {
        chips.unshift({ text: "Load yesterday's deliveries", tag: "Demo", send: "demo:history" });
      }
      if (!st.statement && !st.block) chips.push(
        { text: "Customer not delivered ani complaint chesaru, but nenu gate daggara security ki ichanu, 9:40 ki.", tag: "Telugu-English" },
        { text: "Customer ne bola deliver nahi hua, lekin maine 9:40 baje gate pe security ko de diya.", tag: "Hinglish" },
        { text: "Customer said not delivered, but I gave it to security at the gate at 9:40.", tag: "English" },
      );
      if (!st.block) chips.push({ text: "ID block ho gaya, koi notice nahi aaya.", tag: "Hinglish" });
      if (st.open.length) chips.push({ text: "File it", tag: "Command" });
      return chips;
    }
  }
}

export const currentStep = () => loadState().step;
