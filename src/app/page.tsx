import Link from "next/link";
import { appMode } from "@/lib/config";

export default function Home() {
  const mode = appMode();
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8 px-6 py-16">
      <p role="status" className="self-start rounded border border-line bg-surface px-3 py-1 text-sm">
        <strong>{mode} mode</strong>
        {mode === "Mock" && " · works with no API keys"} ·{" "}
        <Link href="/status" className="underline">status</Link>
      </p>
      <div>
        <h1 className="text-5xl font-semibold tracking-tight">SARBAK</h1>
        <p className="mt-2 font-medium">Saboot Rahega, Bas Kaho · Rider ka Black Box</p>
        <p className="mt-3 text-xl text-ink-muted">
          A rider&apos;s handover photo and voice note, sealed the moment the parcel changes hands. When an ID is blocked, the proof is already there, and the union gets the case.
        </p>
      </div>
      <nav className="flex flex-wrap gap-3" aria-label="Choose your role">
        <Link href="/rider" className="rounded bg-accent px-5 py-3 font-medium text-accent-ink">
          I&apos;m a rider
        </Link>
        <Link href="/union" className="rounded border border-ink px-5 py-3 font-medium">
          I&apos;m a union
        </Link>
      </nav>
    </main>
  );
}
