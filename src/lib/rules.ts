// Rule engine: never gives a verdict, only "notice may be missing" or "needs human review".
import telangana from "../../rules/telangana.json";
import karnataka from "../../rules/karnataka.json";
import tamilNadu from "../../rules/tamil-nadu.json";

type Pack = {
  state: string; version: string; enabled: boolean; notice_days?: number;
  written_reasons_required?: boolean; source_url?: string; section?: string;
};
const PACKS: Pack[] = [telangana, karnataka, tamilNadu];

export type BlockFacts = {
  blockedOn?: string; blockedOnText?: string;
  reasonGiven?: boolean | null; reason?: string;
  noticeGiven?: boolean | null; noticeDate?: string;
};

export type RuleResult = {
  verdict: "notice may be missing" | "needs human review";
  findings: string[]; ruleVersion: string; state: string;
  noticeDays?: number; daysGiven?: number; sourceUrl?: string;
};

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function checkBlock(state: string, f: BlockFacts): RuleResult {
  const pack = PACKS.find((p) => p.state === state);
  const base = { ruleVersion: pack?.version ?? "none", state, sourceUrl: pack?.source_url, noticeDays: pack?.notice_days };
  if (!pack?.enabled || !pack.notice_days) {
    return { ...base, verdict: "needs human review", findings: [`No active rule pack for ${state}; a person must review this.`] };
  }
  const findings: string[] = [];
  if (pack.written_reasons_required && f.reasonGiven === false) {
    findings.push("No reason was given. The rules may require written reasons.");
  }
  if (f.noticeGiven === false) {
    findings.push(`No warning before the block. The rules may require ${pack.notice_days} days' notice.`);
    return { ...base, verdict: "notice may be missing", findings };
  }
  if (f.noticeGiven && f.noticeDate && f.blockedOn) {
    const days = daysBetween(f.noticeDate, f.blockedOn);
    if (days < pack.notice_days) {
      findings.push(`Warning came ${days} days before the block. The rules may require ${pack.notice_days}.`);
      return { ...base, verdict: "notice may be missing", findings, daysGiven: days };
    }
    findings.push(`Warning came ${days} days before the block, which may meet the ${pack.notice_days}-day rule.`);
    return { ...base, verdict: "needs human review", findings, daysGiven: days };
  }
  findings.push("Notice details are incomplete; a person must review this.");
  return { ...base, verdict: "needs human review", findings };
}
