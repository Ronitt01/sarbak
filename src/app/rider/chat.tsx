"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Card, Chip, Msg, Step } from "@/lib/chat/engine";
import { Icon } from "../icons";

type View = { messages: Msg[]; step: Step; chips: Chip[] };
type Rec = "idle" | "recording" | "sending";

const SAMPLES = [
  { id: "order-qb-48213", label: "Sample: order screenshot" },
  { id: "id-blocked", label: "Sample: block notice" },
  { id: "rate-card", label: "Sample: rate card" },
] as const;
const PHOTO_SAMPLES = [
  { id: "handover-gate", label: "Sample photo: gate" },
  { id: "handover-door", label: "Sample photo: door" },
] as const;
const MAX_RECORD_MS = 30_000; // Sarvam's real-time limit
const now = () => Date.now(); // only called from event handlers, never during render

async function fetchView(): Promise<View> {
  const res = await fetch("/api/rider/messages");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
const SPEECH_LANG = { en: "en-IN", hi: "hi-IN", te: "te-IN" } as const;

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase();

// Minimal typing for the browser speech API (Chrome ships it prefixed).
type SpeechRec = {
  lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: (() => void) | null;
};
const speechCtor = () =>
  typeof window === "undefined" ? undefined
    : ((window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec })
      .SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition);

export function RiderChat({ mode, sarvamLive, voices }: { mode: "Mock" | "Live"; sarvamLive: boolean; voices: string[] }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [chips, setChips] = useState<Chip[]>([]);
  const [step, setStep] = useState<Step>("consent");
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ form: FormData; error: string } | null>(null);
  const [text, setText] = useState("");
  const [rec, setRec] = useState<Rec>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const [micBlocked, setMicBlocked] = useState(false);
  const [speaking, setSpeaking] = useState<number | null>(null);

  const logRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastIdRef = useRef(0);
  const tempIdRef = useRef(-1);
  const recRef = useRef<{ mr: MediaRecorder; chunks: Blob[]; sr?: SpeechRec; finals: string[]; srDone: Promise<void>; started: number; timer: number } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const holdingRef = useRef(false);

  const merge = useCallback((incoming: Msg[]) => {
    const fixed = incoming.map((m) => (m.ephemeral ? { ...m, id: tempIdRef.current-- } : m));
    for (const m of fixed) if (m.id > lastIdRef.current) lastIdRef.current = m.id;
    setMsgs((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      return [...prev, ...fixed.filter((m) => !seen.has(m.id))];
    });
  }, []);

  // Replaces the whole thread (first load, retry, demo reset).
  const apply = useCallback((v: View) => {
    lastIdRef.current = Math.max(0, ...v.messages.map((m) => m.id));
    setMsgs(v.messages);
    setChips(v.chips);
    setStep(v.step);
    setStatus("ready");
  }, []);
  const load = useCallback(() => fetchView().then(apply, () => setStatus("error")), [apply]);

  useEffect(() => {
    let alive = true;
    fetchView().then((v) => alive && apply(v), () => alive && setStatus("error"));
    return () => { alive = false; };
  }, [apply]);

  // Poll for messages the union side adds (outcomes). Cheap: one indexed query every 4 s.
  useEffect(() => {
    if (status !== "ready") return;
    const id = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/rider/messages?after=${lastIdRef.current}`);
        if (res.ok) {
          const v = (await res.json()) as View;
          if (v.messages.length) merge(v.messages);
        }
      } catch { /* offline for a moment; the next poll catches up */ }
    }, 4000);
    return () => window.clearInterval(id);
  }, [status, merge]);

  useEffect(() => {
    const log = logRef.current; // instant: smooth scrolling gets cut short when cards grow the last bubble
    if (log) log.scrollTop = log.scrollHeight;
  }, [msgs.length, busy]);

  const post = useCallback(async (form: FormData) => {
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch("/api/rider/message", { method: "POST", body: form });
      const body = await res.json().catch(() => ({ error: "The server sent an unreadable reply." }));
      if (!res.ok) throw new Error(body.error ?? "Could not send.");
      const v = body as View;
      merge(v.messages);
      setChips(v.chips);
      setStep(v.step);
    } catch (e) {
      // Retry re-sends the same form, with the same message ID, so the server stores it once.
      setFailed({ form, error: e instanceof Error && e.message !== "Failed to fetch" ? e.message : "No connection." });
    } finally {
      setBusy(false);
    }
  }, [merge]);

  const send = useCallback((fields: Record<string, string>, file?: { field: string; blob: Blob; name: string }) => {
    const form = new FormData();
    form.set("clientMsgId", crypto.randomUUID());
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    if (file) form.set(file.field, file.blob, file.name);
    return post(form);
  }, [post]);

  const sendText = (value: string, kind: "text" | "chip" = "text") => {
    const v = value.trim();
    if (!v || busy) return;
    send({ kind, text: v });
  };

  // ---------- hold-to-talk ----------
  const startRec = async () => {
    if (busy || rec !== "idle") return;
    holdingRef.current = true;
    setHint(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicBlocked(true);
      return;
    }
    try {
      streamRef.current ??= await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setMicBlocked(true);
      return;
    }
    if (!holdingRef.current) {
      setHint("Mic is ready. Hold the button while you speak.");
      return;
    }
    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
    const mr = new MediaRecorder(streamRef.current, mime ? { mimeType: mime } : undefined);
    const state = { mr, chunks: [] as Blob[], finals: [] as string[], started: now(), timer: 0, sr: undefined as SpeechRec | undefined, srDone: Promise.resolve() };
    mr.ondataavailable = (e) => e.data.size && state.chunks.push(e.data);
    mr.start();
    // Layer 2: browser speech recognition, only when Sarvam is not live. It runs beside the recorder;
    // the recording itself is what gets fingerprinted. shortcut: en-IN reads code-mixed speech best in Chrome; offer a language picker later.
    const SR = speechCtor();
    if (!sarvamLive && SR) {
      const sr = new SR();
      sr.lang = SPEECH_LANG.en;
      sr.continuous = true;
      sr.interimResults = false;
      sr.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) state.finals.push(e.results[i][0].transcript);
      };
      state.srDone = new Promise((resolve) => {
        sr.onend = () => resolve();
        sr.onerror = () => resolve();
      });
      try { sr.start(); state.sr = sr; } catch { /* already running or unsupported */ }
    }
    state.timer = window.setInterval(() => {
      const ms = now() - state.started;
      setElapsed(ms);
      if (ms >= MAX_RECORD_MS) stopRec();
    }, 250);
    recRef.current = state;
    setElapsed(0);
    setRec("recording");
  };

  const stopRec = async () => {
    holdingRef.current = false;
    const state = recRef.current;
    if (!state) return;
    recRef.current = null;
    window.clearInterval(state.timer);
    const stopped = new Promise<void>((resolve) => (state.mr.onstop = () => resolve()));
    state.mr.stop();
    state.sr?.stop();
    setRec("sending");
    await stopped;
    await Promise.race([state.srDone, new Promise((r) => setTimeout(r, 1500))]);
    if (now() - state.started < 600) {
      setRec("idle");
      setHint("Too short. Hold the button while you speak.");
      return;
    }
    const blob = new Blob(state.chunks, { type: state.mr.mimeType || "audio/webm" });
    await send({ kind: "voice", text: state.finals.join(" ").trim() }, { field: "audio", blob, name: "note.webm" });
    setRec("idle");
  };

  // ---------- spoken replies (browser voice; Sarvam TTS is P1) ----------
  const speak = (m: Msg) => {
    const synth = window.speechSynthesis;
    const stopAll = () => { synth?.cancel(); audioRef.current?.pause(); audioRef.current = null; };
    if (speaking === m.id) {
      stopAll();
      return setSpeaking(null);
    }
    stopAll();
    // A team recording of this exact fixed line in this language plays first; the browser voice is the fallback.
    const file = m.voiceKey && voices.find((f) => f.startsWith(`${m.voiceKey}.${m.lang}.`));
    if (file) {
      const a = new Audio(`/voices/${file}`);
      audioRef.current = a;
      a.onended = a.onerror = () => setSpeaking(null);
      setSpeaking(m.id);
      a.play().catch(() => setSpeaking(null));
      return;
    }
    if (!synth) return setHint("This browser cannot read messages aloud.");
    const want = SPEECH_LANG[m.lang];
    const voice = synth.getVoices().find((v) => v.lang === want || v.lang.startsWith(m.lang));
    // No Telugu or Hindi voice installed: read the English line instead of mispronouncing.
    const u = new SpeechSynthesisUtterance(voice || !m.text_en ? m.text : m.text_en);
    u.lang = voice ? want : "en-IN";
    if (voice) u.voice = voice;
    u.onend = () => setSpeaking(null);
    u.onerror = () => setSpeaking(null);
    setSpeaking(m.id);
    synth.speak(u);
  };

  const onImage = (kind: "screenshot" | "photo") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) return setHint(`That ${kind} is over 8 MB.`);
    send({ kind }, { field: "image", blob: f, name: f.name });
  };

  // One tap, only when SARBAK asks (a parcel left with someone other than the customer).
  const shareLocation = () => {
    const skip = (why: string) => send({ kind: "button", text: "location:skip", display: `Location not shared (${why})` });
    if (!navigator.geolocation) return skip("not supported here");
    setHint("Getting your location…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHint(null);
        send({
          kind: "location", lat: String(p.coords.latitude), lon: String(p.coords.longitude),
          accuracy: String(Math.round(p.coords.accuracy)), display: "Location shared",
        });
      },
      () => { setHint(null); skip("blocked"); },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const resetDemo = async () => {
    if (!window.confirm("Reset the demo? This deletes every message, item and case.")) return;
    await fetch("/api/reset", { method: "POST" });
    window.speechSynthesis?.cancel();
    setStatus("loading");
    load();
  };

  const consented = step !== "consent";
  const reporting = !["consent", "profile", "profile_confirm"].includes(step);
  const showDemo = mode === "Mock" || micBlocked;
  const lastBotWithButtons = [...msgs].reverse().find((m) => m.role === "bot")?.id;

  return (
    <div className="flex justify-center gap-12">
      <Progress msgs={msgs} step={step} />
    <div className="flex h-dvh w-full max-w-[440px] flex-col bg-chat-bg sm:my-4 sm:h-[calc(100dvh-2rem)] sm:overflow-hidden sm:rounded-2xl sm:border sm:border-line sm:shadow-[0_12px_40px_-12px_rgb(28_27_25/0.25)]">
      <header className="flex items-center gap-3 border-b border-line bg-surface px-3 py-2.5">
        <Link href="/" className="grid size-10 place-items-center rounded-full hover:bg-paper" aria-label="Back to home">
          <Icon name="back" />
        </Link>
        <div className="grid size-10 place-items-center rounded-full bg-ink font-mono text-[10px] font-semibold text-surface" aria-hidden>
          SRBK
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base leading-tight font-semibold">SARBAK</h1>
          <p className="truncate text-xs text-ink-muted">Union helper · {mode} mode</p>
        </div>
        {mode === "Mock" && (
          <button onClick={resetDemo} className="rounded-md px-2 py-2 text-xs text-ink-muted underline-offset-2 hover:underline">
            Reset demo
          </button>
        )}
      </header>

      <div ref={logRef} role="log" aria-live="polite" aria-label="Conversation" className="flex-1 space-y-2 overflow-y-auto px-3 py-4">
        {status === "loading" && <p className="py-10 text-center text-sm text-ink-muted">Loading your chat…</p>}
        {status === "error" && (
          <div className="mx-auto mt-10 max-w-xs rounded-lg border border-line bg-surface p-4 text-center">
            <p className="text-sm">Couldn&apos;t load the chat.</p>
            <button onClick={() => { setStatus("loading"); load(); }} className="mt-3 rounded-md border border-ink px-4 py-2 text-sm font-medium">Try again</button>
          </div>
        )}
        {msgs.map((m) => (
          <Bubble key={m.id} m={m} speaking={speaking === m.id} onSpeak={() => speak(m)}
            onButton={lastBotWithButtons === m.id && !busy ? (label, value) => send({ kind: "button", text: value, display: label }) : undefined}
            onShareLocation={lastBotWithButtons === m.id && !busy ? shareLocation : undefined} />
        ))}
        {busy && (
          <div className="msg-in flex" aria-label="SARBAK is replying">
            <span className="rounded-2xl rounded-tl-sm bg-bubble-bot px-4 py-2.5 text-ink-muted">
              {rec === "sending" ? "Sending voice note…" : "…"}
            </span>
          </div>
        )}
      </div>

      {failed && (
        <div role="alert" className="flex items-center gap-3 border-t border-line bg-error-soft px-3 py-2 text-sm text-error">
          <span className="flex-1">Not sent: {failed.error}</span>
          <button onClick={() => post(failed.form)} className="rounded-md bg-surface px-3 py-1.5 font-medium text-ink">Retry</button>
        </div>
      )}

      {showDemo && status === "ready" && (
        <section aria-label="Demo phrases" className="border-t border-line bg-surface/70 px-3 pt-2 pb-1">
          <p className="mb-1.5 text-[11px] font-medium tracking-wide text-ink-muted uppercase">
            {micBlocked ? "Mic is blocked. Tap a phrase or type below" : "Demo phrases (mock mode)"}
          </p>
          <div className="-mx-3 flex snap-x gap-2 overflow-x-auto px-3 pb-2">
            {step === "ready" && PHOTO_SAMPLES.map((s) => (
              <button key={s.id} disabled={busy} onClick={() => send({ kind: "photo", sample: s.id })}
                className="flex w-40 shrink-0 snap-start items-center gap-2 rounded-xl border border-accent/40 bg-surface px-3 py-2 text-left text-sm hover:border-accent disabled:opacity-50">
                <Icon name="camera" size={18} />
                <span>{s.label}</span>
              </button>
            ))}
            {chips.map((c) => (
              <button key={c.text} disabled={busy} onClick={() => (c.send ? send({ kind: "chip", text: c.send, display: c.text }) : sendText(c.text, "chip"))}
                className="max-w-60 min-w-24 shrink-0 snap-start rounded-xl border border-line bg-surface px-3 py-2 text-left text-sm leading-snug hover:border-ink disabled:opacity-50">
                <span className="block text-[11px] text-ink-muted">{c.tag}</span>
                <span className="line-clamp-2">{c.text}</span>
              </button>
            ))}
            {consented && step === "ready" && (
              <button disabled={busy} onClick={() => send({ kind: "voice", text: "" })}
                className="w-44 shrink-0 snap-start rounded-xl border border-dashed border-line px-3 py-2 text-left text-sm hover:border-ink disabled:opacity-50">
                <span className="block text-[11px] text-ink-muted">Failure test</span>
                Noisy voice note
              </button>
            )}
            {reporting && SAMPLES.map((s) => (
              <button key={s.id} disabled={busy} onClick={() => send({ kind: "screenshot", sample: s.id })}
                className="flex w-44 shrink-0 snap-start items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-left text-sm hover:border-ink disabled:opacity-50">
                <Icon name="image" size={18} />
                <span>{s.label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {hint && <p role="status" className="bg-surface px-4 pt-2 text-xs text-ink-muted">{hint}</p>}

      <form onSubmit={(e) => { e.preventDefault(); sendText(text); setText(""); }}
        className="flex items-end gap-2 border-t border-line bg-surface px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} onChange={onImage("screenshot")} aria-hidden />
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} onChange={onImage("photo")} aria-hidden />
        <button type="button" disabled={!consented || busy} onClick={() => fileRef.current?.click()}
          className="grid size-11 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-paper disabled:opacity-40" aria-label="Attach a screenshot">
          <Icon name="clip" />
        </button>
        <button type="button" disabled={!reporting || busy} onClick={() => camRef.current?.click()}
          className="grid size-11 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-paper disabled:opacity-40" aria-label="Take a handover photo">
          <Icon name="camera" />
        </button>
        {rec === "recording" ? (
          <p className="flex h-11 flex-1 items-center gap-2 rounded-full bg-error-soft px-4 text-sm text-error" role="status">
            <span className="size-2 rounded-full bg-error" aria-hidden />
            Recording {Math.floor(elapsed / 1000)}s · release to send
          </p>
        ) : (
          <label className="flex-1">
            <span className="sr-only">Type a message</span>
            <input value={text} onChange={(e) => setText(e.target.value)} disabled={busy || status !== "ready"} placeholder="Type a message"
              className="h-11 w-full rounded-full border border-line bg-paper px-4 text-[16px] outline-none focus-visible:border-ink" />
          </label>
        )}
        {text.trim() ? (
          <button type="submit" disabled={busy} className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-accent-ink disabled:opacity-50" aria-label="Send">
            <Icon name="send" />
          </button>
        ) : (
          <button type="button" disabled={busy || status !== "ready"}
            aria-label={rec === "recording" ? "Recording. Release to send" : "Hold to talk"}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); startRec(); }}
            onPointerUp={stopRec} onPointerCancel={stopRec}
            onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); startRec(); } }}
            onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") stopRec(); }}
            onContextMenu={(e) => e.preventDefault()}
            className={`grid size-12 shrink-0 touch-none place-items-center rounded-full text-accent-ink select-none disabled:opacity-50 ${rec === "recording" ? "rec-pulse bg-error" : "bg-accent"}`}>
            <Icon name="mic" size={22} />
          </button>
        )}
      </form>
    </div>
    </div>
  );
}

type Actions = { onButton?: (label: string, value: string) => void; onShareLocation?: () => void };

function Bubble({ m, speaking, onSpeak, onButton, onShareLocation }: { m: Msg; speaking: boolean; onSpeak: () => void } & Actions) {
  const rider = m.role === "rider";
  const first = (c: Card) => ["voice", "screenshot", "photo", "summary"].includes(c.kind); // shown above the text
  const media = m.cards.filter(first);
  const rest = m.cards.filter((c) => !first(c));
  return (
    <div className={`msg-in flex ${rider ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] space-y-2 rounded-2xl px-3.5 py-2.5 shadow-[0_1px_0_rgb(28_27_25/0.06)] ${rider ? "rounded-tr-sm bg-bubble-rider" : "rounded-tl-sm bg-bubble-bot"}`}>
        {media.map((c, i) => <CardView key={i} c={c} />)}
        {m.text && (
          <p lang={m.lang} className="text-[15px] leading-relaxed whitespace-pre-line">{m.text}</p>
        )}
        {m.text_en && <p lang="en" className="text-[13px] leading-snug text-ink-muted">{m.text_en}</p>}
        {rest.map((c, i) => <CardView key={i} c={c} onButton={onButton} onShareLocation={onShareLocation} />)}
        <div className="flex items-center justify-end gap-2 text-[11px] text-ink-muted">
          {m.ephemeral && <span>not saved (no consent yet)</span>}
          {!rider && (
            <button onClick={onSpeak} className="-my-1 inline-flex items-center gap-1 rounded-full px-2 py-1 hover:bg-paper"
              aria-label={speaking ? "Stop reading aloud" : "Read this message aloud"}>
              <Icon name={speaking ? "stop" : "play"} size={13} /> {speaking ? "Stop" : "Play"}
            </button>
          )}
          <time dateTime={m.created_at}>{clock(m.created_at)}</time>
        </div>
      </div>
    </div>
  );
}

function CardView({ c, onButton, onShareLocation }: { c: Card } & Actions) {
  switch (c.kind) {
    case "seal": {
      const sealed = c.status === "sealed";
      return (
        <div className={`rounded-lg border px-3 py-2 ${sealed ? "border-success/40 bg-success-soft" : "border-dashed border-warning/60 bg-receipt"}`}>
          <p className={`flex items-center gap-1.5 text-[11px] font-semibold tracking-wide uppercase ${sealed ? "text-success" : "text-warning"}`}>
            <Icon name={sealed ? "lock" : "x"} size={13} /> {sealed ? "Sealed in your black box" : "Voice only, not sealed"}
          </p>
          <p className="mt-0.5 font-mono text-lg font-semibold">{c.entryId}</p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-xs">
            {c.orderId && <><dt className="text-ink-muted">Order</dt><dd>{c.orderId}</dd></>}
            <dt className="text-ink-muted">Server time</dt><dd>{clock(c.time)}</dd>
            <dt className="text-ink-muted">Chain link</dt><dd className="font-mono">{c.hash8}…</dd>
            <dt className="text-ink-muted">Location</dt><dd>{c.located ? "Shared" : "Not shared"}</dd>
          </dl>
          <a href={`/verify/${c.entryId}`} target="_blank" rel="noopener" className="mt-1.5 inline-block text-xs font-medium underline underline-offset-2">
            Public check for {c.entryId}
          </a>
        </div>
      );
    }
    case "proof":
      return (
        <ul className="divide-y divide-line rounded-lg border border-line bg-paper text-xs">
          {c.entries.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-1.5">
              <span className="font-mono font-semibold">{e.id}</span>
              <span>{e.orderId ? `Order ${e.orderId}` : "No order no."}</span>
              <span className="text-ink-muted">{clock(e.time)}</span>
              <span className={`ml-auto inline-flex items-center gap-1 font-semibold ${e.status === "sealed" ? "text-success" : "text-warning"}`}>
                <Icon name={e.status === "sealed" ? "lock" : "x"} size={12} />{e.status === "sealed" ? "Sealed" : "Voice only"}
                {e.located && <Icon name="pin" size={12} label="Location shared" />}
              </span>
            </li>
          ))}
        </ul>
      );
    case "location":
      return (
        <div className="flex flex-wrap gap-2">
          <button disabled={!onShareLocation} onClick={onShareLocation}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink disabled:opacity-40">
            <Icon name="pin" size={16} /> {c.buttons.send}
          </button>
          <button disabled={!onButton} onClick={() => onButton?.(c.buttons.skip, "location:skip")}
            className="min-h-10 rounded-full border border-ink px-4 text-sm font-medium disabled:border-line disabled:text-ink-muted">
            {c.buttons.skip}
          </button>
        </div>
      );
    case "receipt":
      return (
        <div className="rounded-lg border border-dashed border-ink/30 bg-receipt px-3 py-2">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-success uppercase">
            <Icon name="lock" size={13} /> Evidence locked
          </p>
          <p className="mt-0.5 font-mono text-lg font-semibold">{c.itemId}</p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-xs">
            <dt className="text-ink-muted">Server time</dt><dd>{clock(c.time)}</dd>
            <dt className="text-ink-muted">SHA-256</dt><dd className="font-mono">{c.sha8}…</dd>
          </dl>
        </div>
      );
    case "facts":
      return (
        <div className="rounded-lg border border-line px-3 py-2">
          <p className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-warning uppercase">
              {c.title.startsWith("Rule check") ? "Flag for review, not a verdict" : "Machine-read"}
            </span>
            <span className="text-ink-muted">{c.title}</span>
          </p>
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
            {c.rows.map(([k, v], i) => (
              <div key={i} className="contents"><dt className="text-ink-muted">{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
        </div>
      );
    case "summary":
      return (
        <ol className="space-y-1.5 rounded-lg border border-line bg-paper px-3 py-2 text-sm">
          {c.lines.map((l, i) => (
            <li key={i} className="flex gap-2">
              <span className="font-mono text-ink-muted">{i + 1}</span>
              <span>{l.text}{l.en !== l.text && <span lang="en" className="block text-xs text-ink-muted">{l.en}</span>}</span>
            </li>
          ))}
        </ol>
      );
    case "buttons":
      return (
        <div className="flex flex-wrap gap-2">
          {c.buttons.map((b) => (
            <button key={b.send} disabled={!onButton} onClick={() => onButton?.(b.label, b.send)}
              className="min-h-10 rounded-full border border-ink px-4 text-sm font-medium hover:bg-ink hover:text-surface disabled:border-line disabled:text-ink-muted disabled:hover:bg-transparent">
              {b.label}
            </button>
          ))}
        </div>
      );
    case "case":
      return (
        <a href={`/api/cases/${c.caseId}/pdf`} target="_blank" rel="noopener"
          className="flex items-center gap-3 rounded-lg border border-line bg-paper px-3 py-2 hover:border-ink">
          <Icon name="file" />
          <span className="flex-1">
            <span className="block font-mono text-sm font-semibold">{c.caseId}</span>
            <span className="block text-xs text-ink-muted">Complaint PDF · opens in a new tab</span>
          </span>
        </a>
      );
    case "outcome":
      return (
        <p className="flex items-center gap-2 rounded-lg bg-success-soft px-3 py-2 text-sm font-semibold text-success">
          <Icon name="check" size={18} /> {c.result === "ID restored" ? "ID restored" : c.result === "pay recovered" ? "Pay recovered" : "Case closed"}
        </p>
      );
    case "voice":
      return c.itemId ? (
        <div className="space-y-1">
          <audio controls preload="none" src={`/api/evidence/${c.itemId}`} className="h-9 w-56 max-w-full" aria-label={`Voice note ${c.itemId}`} />
          <p className="flex items-center gap-1 font-mono text-[11px] text-ink-muted"><Icon name="lock" size={12} /> {c.itemId}</p>
        </div>
      ) : (
        <p className="text-xs text-ink-muted">Voice note (simulated, no audio)</p>
      );
    case "screenshot":
    case "photo":
      return (
        <a href={`/api/evidence/${c.itemId}`} target="_blank" rel="noopener" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element -- evidence must be shown byte-for-byte, not re-encoded */}
          <img src={`/api/evidence/${c.itemId}`} alt={`${c.kind === "photo" ? "Handover photo" : "Screenshot"} ${c.itemId}`} className="max-h-64 rounded-lg border border-line"
            onLoad={(e) => { const log = e.currentTarget.closest("[role=log]"); if (log) log.scrollTop = log.scrollHeight; }} />
          <span className="mt-1 flex items-center gap-1 font-mono text-[11px] text-ink-muted"><Icon name="lock" size={12} /> {c.itemId}</span>
        </a>
      );
  }
}

// Desktop only: where Ravi's case stands, read from the live chat. Gives the wide screen a job during the demo.
const STAGES = [
  { title: "Consent", detail: "Nothing is saved until the rider says yes." },
  { title: "Profile", detail: "Name, app and store, read back to confirm." },
  { title: "Delivery sealed", detail: "A handover photo and voice note, chained into the black box before any dispute." },
  { title: "Block check", detail: "Three questions, then Telangana's notice rule. Never a verdict." },
  { title: "Filed to union", detail: "Only after an explicit yes. Bilingual complaint PDF." },
  { title: "Outcome", detail: "The union records it; the rider hears it here." },
];

function Progress({ msgs, step }: { msgs: Msg[]; step: Step }) {
  const has = (kind: Card["kind"], test: (c: Card) => boolean = () => true) =>
    msgs.some((m) => m.cards.some((c) => c.kind === kind && test(c)));
  const done = [
    step !== "consent",
    !["consent", "profile", "profile_confirm"].includes(step),
    has("seal", (c) => c.kind === "seal" && c.status === "sealed"),
    has("facts", (c) => c.kind === "facts" && c.title.startsWith("Rule check")),
    has("case"),
    has("outcome"),
  ];
  const current = done.indexOf(false);
  return (
    <aside aria-label="Case progress" className="hidden w-72 shrink-0 self-center lg:block">
      <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">Ravi&apos;s case</p>
      <ol className="mt-4 space-y-5">
        {STAGES.map((s, i) => (
          <li key={s.title} className="flex gap-3" aria-current={i === current ? "step" : undefined}>
            <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold ${
              done[i] ? "border-success bg-success text-surface" : i === current ? "border-accent text-accent" : "border-line text-ink-muted"}`}>
              {done[i] ? <Icon name="check" size={14} /> : i + 1}
            </span>
            <span>
              <span className={`block text-sm font-semibold ${!done[i] && i !== current ? "text-ink-muted" : ""}`}>{s.title}</span>
              <span className="block text-sm leading-snug text-ink-muted">{s.detail}</span>
            </span>
          </li>
        ))}
      </ol>
    </aside>
  );
}
