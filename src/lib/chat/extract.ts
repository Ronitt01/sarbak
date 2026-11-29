// Rule-based extractor: works with no API keys. Input is a transcript (usually romanised code-mixed text).
import { words } from "./lang";

export type Time = { h: number; m: number; ampm: "AM" | "PM" | null };
export type Event = "block" | "pay" | "delivery";
export type Facts = {
  event: Event | null; time?: Time; date?: string; orderId?: string; amount?: number;
  places: string[]; people: string[];
};

// Spoken numbers in Hindi, Telugu and English. shortcut: covers hours and common minute values only; extend if riders say other minutes.
const HOURS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12,
  okati: 1, rendu: 2, moodu: 3, mudu: 3, naalugu: 4, nalugu: 4, aidu: 5, ayidu: 5, aaru: 6, edu: 7, yedu: 7, enimidi: 8,
  enimidhi: 8, tommidi: 9, thommidi: 9, padi: 10, padakondu: 11, pannendu: 12,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};
const MINUTES: Record<string, number> = {
  pandrah: 15, bees: 20, pachchis: 25, tees: 30, paintis: 35, chalis: 40, chaalis: 40, paintalis: 45, pachas: 50, pachpan: 55,
  padihenu: 15, iravai: 20, muppai: 30, nalabhai: 40, nalabai: 40, yabhai: 50, yabai: 50,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, fifty: 50, "fifty-five": 55, das: 10, padi: 10, ten: 10,
};
const CLOCK = new Set(["baje", "bajke", "bajkar", "gantalaku", "gantalaki", "gantalu", "o'clock", "oclock", "ki", "ku"]);
const MORNING = ["subah", "morning", "podduna", "udayam", "am", "a.m"];
const EVENING = ["shaam", "sham", "raat", "night", "evening", "sayantram", "ratri", "pm", "p.m"];

const hourOf = (w: string) => (/^\d{1,2}$/.test(w) ? Number(w) : HOURS[w]);
const minOf = (w?: string) => (w === undefined ? undefined : /^\d{2}$/.test(w) ? Number(w) : MINUTES[w]);
const valid = (h?: number, m?: number) => h !== undefined && m !== undefined && h >= 0 && h <= 23 && m >= 0 && m < 60;

export function extractTime(text: string): Time | undefined {
  const lower = text.toLowerCase();
  const ampmWord = /\b(a\.?m\.?)\b/.test(lower) ? "AM" : /\b(p\.?m\.?)\b/.test(lower) ? "PM" : null;
  const w = words(text);
  const dayPart = w.some((x) => MORNING.includes(x)) ? "AM" : w.some((x) => EVENING.includes(x)) ? "PM" : null;
  const ampm = ampmWord ?? dayPart;

  const digits = lower.match(/\b(\d{1,2})[:.](\d{2})\b/);
  if (digits && valid(Number(digits[1]), Number(digits[2]))) return { h: Number(digits[1]), m: Number(digits[2]), ampm };

  for (let i = 0; i < w.length; i++) {
    const h = hourOf(w[i]);
    if (h === undefined || h > 12) continue;
    const next = w[i + 1];
    if (next && CLOCK.has(next)) {
      // "9 baje", "nau baje chalis", "8 gantalaku"; "ki" only counts after digits ("9 ki")
      if ((next === "ki" || next === "ku") && !/^\d/.test(w[i])) continue;
      return { h, m: minOf(w[i + 2]) ?? 0, ampm };
    }
    const m = minOf(next);
    if (m !== undefined && !/^\d/.test(w[i]) && w[i] !== "do") return { h, m, ampm }; // "nau chalis"
    if (/^\d{1,2}$/.test(w[i]) && (next === "am" || next === "pm")) return { h, m: 0, ampm: next.toUpperCase() as "AM" | "PM" };
  }
  const compact = lower.match(/\b(\d{1,2})\s?(am|pm)\b/);
  if (compact) return { h: Number(compact[1]), m: 0, ampm: compact[2].toUpperCase() as "AM" | "PM" };
  // "today at 8 in the morning": a bare hour counts only with a part of the day next to it
  const lone = w.find((x) => /^\d{1,2}$/.test(x) && Number(x) >= 1 && Number(x) <= 12);
  if (lone && dayPart) return { h: Number(lone), m: 0, ampm: dayPart };
  return undefined;
}

export const formatTime = (t: Time) => `${t.h}:${String(t.m).padStart(2, "0")}${t.ampm ? ` ${t.ampm}` : ""}`;

/** Minutes apart; compares on a 12-hour clock when either side has no AM/PM. */
export function timeDiff(a: Time, b: Time) {
  const both = a.ampm && b.ampm;
  const mins = (t: Time) =>
    both ? ((t.h % 12) + (t.ampm === "PM" ? 12 : 0)) * 60 + t.m : (t.h % 12) * 60 + t.m;
  return Math.abs(mins(a) - mins(b));
}

// Dates are server-side India time.
export function todayIST(offsetDays = 0) {
  const d = new Date(Date.now() + 330 * 60_000 + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function extractDate(text: string): string | undefined {
  const lower = text.toLowerCase();
  const w = words(text);
  // Whole words for romanised terms ("kal" must not match "kalyan"); substring for phrases and Indic script.
  const has = (...xs: string[]) => xs.some((x) => (/[\s\u0080-￿]/.test(x) ? lower.includes(x) : w.includes(x)));
  const ago = lower.match(/(\d+)\s*(din|days?|rojula|rojulu|roju)\s*(pehle|pahle|ago|mundu|kritham|back)/);
  if (ago) return todayIST(-Number(ago[1]));
  const named = lower.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/);
  const numeric = lower.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (named || numeric) {
    const day = Number(named ? named[1] : numeric![1]);
    const month = named ? MONTHS.indexOf(named[2]) + 1 : Number(numeric![2]);
    const yearRaw = numeric?.[3];
    let year = yearRaw ? Number(yearRaw.length === 2 ? `20${yearRaw}` : yearRaw) : Number(todayIST().slice(0, 4));
    if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
    let iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!yearRaw && iso > todayIST()) iso = `${--year}${iso.slice(4)}`; // a date in the future means last year
    return iso;
  }
  if (has("parso", "monna", "day before yesterday", "परसों", "మొన్న")) return todayIST(-2);
  if (has("yesterday", "kal", "ninna", "कल", "నిన్న")) return todayIST(-1);
  if (has("today", "aaj", "ivala", "eeroju", "ee roju", "आज", "ఈరోజు", "ఇవాళ")) return todayIST();
  return undefined;
}

export function extractAmount(text: string) {
  const m = text.match(/(?:₹|\brs\.?|\binr)\s?(\d[\d,]*)/i) ?? text.match(/\b(\d[\d,]*)\s?(?:rupees|rupaye|rupay|rupayalu|rs)\b/i);
  return m ? Number(m[1].replace(/,/g, "")) : undefined;
}

export function extractOrderId(text: string) {
  const code = text.match(/\b([a-z]{2,5}-?\d{4,})\b/i);
  if (code) return code[1].toUpperCase();
  const num = text.match(/(?:order|ऑर्डर|ఆర్డర్)\s*(?:id|no\.?|number)?\s*[:#]?\s*(\d{4,})/i); // "Order 4821" as riders say it
  return num?.[1];
}

export function classify(text: string): Event | null {
  const t = text.toLowerCase();
  if (/(\bid\b|account|ఐడీ|आईडी).{0,25}(block|band|deactivat|suspend|బ్లాక్|ब्लॉक)|blocked|deactivated|suspended|block (ayindi|ho|kar|chesaru|hua|hogaya)|ब्लॉक|బ్లాక్/.test(t)) return "block";
  if (/\bpay\b|payout|rate card|incentive|paisa|paise|dabbulu|salary|deduct|kata|katti|\bcut\b|kam (diya|mila)|पैसे|డబ్బు/.test(t)) return "pay";
  if (/deliver|complaint|order|customer|parcel|not received|डिलीवरी|డెలివరీ/.test(t)) return "delivery";
  return null;
}

const PLACES: [RegExp, string][] = [
  [/gate|गेट|గేట్/, "gate"], [/lift|elevator/, "lift"], [/reception|lobby/, "reception"],
  [/store|dark ?store|hub/, "store"], [/apartment|society|building|flat/, "apartment"],
];
const PEOPLE: [RegExp, string][] = [
  [/security|guard|watchman|సెక్యూరిటీ|सिक्योरिटी/, "security guard"], [/customer|कस्टमर|కస్టమర్/, "customer"],
  [/store manager|manager/, "store manager"], [/team lead|\btl\b/, "team lead"], [/support|customer care|helpline/, "platform support"],
];

export function extractFacts(text: string): Facts {
  const lower = text.toLowerCase();
  return {
    event: classify(text), time: extractTime(text), date: extractDate(text),
    orderId: extractOrderId(text), amount: extractAmount(text),
    places: PLACES.filter(([re]) => re.test(lower)).map(([, p]) => p),
    people: PEOPLE.filter(([re]) => re.test(lower)).map(([, p]) => p),
  };
}

/** The numbers worth reading back before they are trusted: "9:40, order QB-48213, ₹38". */
export function numbersToReadBack(f: Facts) {
  return [f.time && formatTime(f.time), f.date, f.orderId && `order ${f.orderId}`, f.amount !== undefined && `₹${f.amount}`]
    .filter(Boolean).join(", ");
}

// ---- profile ----
export const APPS = ["QuickBasket", "Swiggy", "Zomato", "Zepto", "Blinkit", "Instamart", "BigBasket", "Dunzo", "Uber", "Ola",
  "Rapido", "Porter", "Amazon", "Flipkart"];
export const AREAS = ["Kondapur", "Gachibowli", "Madhapur", "Kukatpally", "Ameerpet", "Banjara Hills", "Jubilee Hills",
  "Hitech City", "Miyapur", "Begumpet", "Secunderabad", "LB Nagar", "Dilsukhnagar", "Kothaguda", "Manikonda", "Tolichowki",
  "Mehdipatnam", "Uppal", "Habsiguda", "Nallagandla", "Chandanagar"];
const NOT_NAMES = new Set(["a", "an", "the", "ek", "rider", "delivery", "from", "at", "in", "with", "here", "ravi's"]);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

export type Profile = { name?: string; app?: string; store?: string };

export function extractProfile(text: string): Profile {
  const lower = text.toLowerCase();
  const app = APPS.find((a) => lower.replace(/\s/g, "").includes(a.toLowerCase()));
  const area = AREAS.find((a) => lower.includes(a.toLowerCase()));
  const storeWord = lower.match(/\b([a-z]{3,})\s+store\b/)?.[1];
  const store = area ?? (storeWord && !NOT_NAMES.has(storeWord) && storeWord !== app?.toLowerCase() ? cap(storeWord) : undefined);
  const nameMatch = lower.match(/\b(?:my name is|naa peru|na peru|mera naam|name is|i am|i'm|main|mai|nenu)\s+([a-z]{2,})/);
  const name = nameMatch && !NOT_NAMES.has(nameMatch[1]) && !APPS.some((a) => a.toLowerCase() === nameMatch[1])
    ? cap(nameMatch[1]) : undefined;
  return { name, app, store };
}
