import { ensureGreeting, listMessages, suggestions, currentStep, tick } from "@/lib/chat/engine";

// Chat history and the current step; the client polls this to see outcomes the union records.
export async function GET(req: Request) {
  const after = Number(new URL(req.url).searchParams.get("after") ?? 0) || 0;
  ensureGreeting();
  tick(); // diary reminders and voice-only expiry happen on the poll, no background job
  return Response.json({ messages: listMessages(after), step: currentStep(), chips: suggestions() });
}
