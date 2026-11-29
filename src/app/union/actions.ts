"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { verifyItem } from "@/lib/evidence";
import { OutcomeError, recordOutcome } from "@/lib/union";
import { restoreTamper, tamperDemo } from "@/lib/ledger";

// shortcut: no auth on union actions (a role switch stands in for login, per the PRD); add union logins before any pilot.

export type VerifyState = { ok: boolean; expected: string; actual: string | null; checkedAt: string } | { error: string } | null;

export async function verifyAction(_prev: VerifyState, form: FormData): Promise<VerifyState> {
  const id = z.string().regex(/^BBD-\d{4,}$/).safeParse(form.get("id"));
  if (!id.success) return { error: "Unknown item." };
  const r = verifyItem(id.data);
  if (!r) return { error: "Item not found." };
  return { ...r, checkedAt: new Date().toISOString() };
}

export type OutcomeState = { ok: true } | { error: string } | null;

const Outcome = z.object({
  caseId: z.string().regex(/^CASE-\d{4,}$/),
  result: z.enum(["ID restored", "pay recovered", "rejected"]),
  amount: z.string().optional(),
});

export async function outcomeAction(_prev: OutcomeState, form: FormData): Promise<OutcomeState> {
  const parsed = Outcome.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Choose an outcome." };
  const { caseId, result, amount } = parsed.data;
  const rupees = amount ? Number(amount.replace(/[,₹\s]/g, "")) : undefined;
  try {
    recordOutcome(caseId, result, rupees);
  } catch (e) {
    if (e instanceof OutcomeError) return { error: e.message };
    console.error("outcome failed", caseId, e);
    return { error: "Could not save the outcome. Nothing was changed; try again." };
  }
  refresh();
  return { ok: true };
}

// ---- live tamper demo (mock mode only; ledger.ts refuses otherwise) ----
export type TamperState = { ok: string } | { error: string } | null;

export async function tamperAction(): Promise<TamperState> {
  try {
    const { entryId } = tamperDemo();
    refresh();
    return { ok: `Changed one byte of ${entryId}'s handover photo.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Tamper demo failed." };
  }
}

export async function restoreAction(): Promise<TamperState> {
  const n = restoreTamper();
  refresh();
  return n ? { ok: "Original bytes put back." } : { error: "Nothing to restore." };
}
