"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

// New cases from riders appear without a reload. One server render every few seconds is fine at union scale.
export function AutoRefresh({ ms = 5000 }: { ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => router.refresh(), ms);
    return () => window.clearInterval(id);
  }, [router, ms]);
  return null;
}
