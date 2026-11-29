export type Lang = "en" | "hi" | "te";

// Romanised marker words. Shared or ambiguous words ("ki", "ka", "ho") are left out on purpose.
const TE = new Set(["nenu", "naa", "nannu", "chesaru", "chesanu", "chesindi", "ichanu", "ichhanu", "ayindi", "ledu", "ledhu",
  "kaadu", "avunu", "aunu", "cheppandi", "cheppaledu", "chepparu", "daggara", "ani", "enti", "ela", "ninna", "ivala", "eeroju",
  "roju", "gantalu", "gantalaku", "peru", "emi", "undi", "vachindi", "raledu", "ivvaledu", "podduna", "sare", "lo", "pani", "chestanu"]);
const HI = new Set(["main", "mai", "mera", "meri", "mujhe", "hai", "hain", "gaya", "gayi", "nahi", "nahin", "koi", "aaya", "kya",
  "kab", "kuch", "bataya", "aaj", "subah", "baje", "tha", "thi", "bhi", "haan", "diya", "kar", "karo", "se", "pe", "ko", "ne",
  "lekin", "hua", "huyi", "mila", "sahi", "theek"]);

export const words = (text: string) =>
  text.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{M}\p{N}:.₹\s-]/gu, " ").split(/\s+/)
    .map((x) => x.replace(/^[.:-]+|[.:-]+$/g, "")).filter(Boolean);

/** Dominant language of one message, or null when it is too short or mixed to tell. */
export function detectLang(text: string): Lang | null {
  if (/[ఀ-౿]/.test(text)) return "te";
  if (/[ऀ-ॿ]/.test(text)) return "hi";
  const w = words(text);
  if (w.length < 3) return null; // "haan", "file it", "no" keep the current language
  const te = w.filter((x) => TE.has(x)).length;
  const hi = w.filter((x) => HI.has(x)).length;
  if (te > hi) return "te";
  if (hi > te) return "hi";
  return te === 0 ? "en" : null;
}

const clean = (t: string) => t.toLowerCase().normalize("NFC").replace(/[.!?,।]/g, " ").replace(/\s+/g, " ").trim();

const YES = /^(haan?|haa|han|ha|hanji|yes|yeah|yep|ya|ok|okay|avunu|aunu|sare|sari|theek|thik|correct|sahi|ji|हाँ|हां|हा|जी|ठीक|सही|అవును|సరే|ఓకే)(\s|$)/;
const NEG = /(^|\s)(no|nope|not|nahi|nahin|nai|na|kaadu|ledu|ledhu|vaddu|galat|wrong|नहीं|नही|ना|गलत|లేదు|కాదు|వద్దు)(\s|$)|ledu\b|ledhu\b/;

export const isYes = (t: string) => YES.test(clean(t)) && !NEG.test(clean(t));
export const isNo = (t: string) => !YES.test(clean(t)) && NEG.test(clean(t));

/** "file it" only as a standalone command, never inside a longer sentence. */
export const isFileIt = (t: string) =>
  /^(please |plz )?(file it|file karo|file kar do|file kardo|file cheyyi|file cheyyandi|file chey|फाइल करो|ఫైల్ చేయి)( please| plz)?$/.test(clean(t));
