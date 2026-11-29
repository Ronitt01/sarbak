import Link from "next/link";
import { config, services } from "@/lib/config";
import { SelfTest } from "./self-test";

const tone = { Live: "text-success", Mock: "text-ink", "key not set": "text-warning", "not built yet": "text-ink-muted" } as const;

export default function StatusPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-12">
      <Link href="/" className="text-sm underline">← Home</Link>
      <h1 className="mt-4 text-3xl font-semibold">Status</h1>
      <p className="mt-1 text-ink-muted">MOCK_MODE is {config.mockMode ? "on" : "off"}.</p>
      <table className="mt-6 w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-line text-sm text-ink-muted">
            <th className="py-2 font-medium">Service</th>
            <th className="py-2 font-medium">Mode</th>
            <th className="py-2 font-medium">Fallback</th>
          </tr>
        </thead>
        <tbody>
          {services().map((s) => (
            <tr key={s.name} className="border-b border-line">
              <td className="py-3">{s.name} <span className="text-ink-muted">({s.provider})</span></td>
              <td className={`py-3 font-medium ${tone[s.mode]}`}>{s.mode}</td>
              <td className="py-3 text-ink-muted">{s.fallback}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <SelfTest />
    </main>
  );
}
