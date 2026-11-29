"use server";
import { hashSelfTest } from "@/lib/evidence";

export async function runSelfTest() {
  return hashSelfTest();
}
