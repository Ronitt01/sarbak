import type { OutcomeResult, Status } from "@/lib/union";

const STATUS: Record<Status, { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "border-line text-ink-muted" },
  sent: { label: "New", cls: "border-accent bg-accent text-accent-ink" },
  "in review": { label: "In review", cls: "border-warning text-warning" },
  resolved: { label: "Resolved", cls: "border-success bg-success-soft text-success" },
};

export function StatusBadge({ status }: { status: Status }) {
  const s = STATUS[status];
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>;
}

export const caseType = (t: "block" | "pay") => (t === "block" ? "Blocked ID" : "Pay");

export function outcomeLabel(result: OutcomeResult, amount: number | null) {
  if (result === "ID restored") return "ID restored";
  if (result === "pay recovered") return `₹${(amount ?? 0).toLocaleString("en-IN")} recovered`;
  return "Rejected";
}

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
