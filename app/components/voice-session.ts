import { learnerWordsFromTranscript, voiceCheckinMaxSessionMs } from "../../src/labs/voice-checkin";

// Pure state for the voice check-in in Learn: no SDK, no browser API, so it is tested without either.

export type VoiceLine = { role: "user" | "bot"; content: string };
/** Who or what ended a session that had started. */
export type VoiceEnd = "learner" | "limit" | "agent" | "dropped";
export type VoiceSession =
  /** note: one sentence about how the last attempt went. failed: it could not run, so the orb shows that for a moment. */
  | { phase: "idle"; note?: string; failed?: boolean }
  | { phase: "consent"; agreed: boolean }
  | { phase: "live"; agent: "connecting" | "listening" | "speaking"; startedAt: number; lines: VoiceLine[] }
  /** The learner's own words, to edit and then use or discard. Never the agent's. */
  | { phase: "review"; ended: VoiceEnd; lines: VoiceLine[]; words: string };
export type VoiceEvent =
  | { type: "open" | "close" | "settle" | "done" }
  | { type: "agree"; agreed: boolean }
  | { type: "start"; at: number }
  /** The session could not start or connect: the microphone was refused or the address was. */
  | { type: "refuse"; problem: string }
  | { type: "agent"; state: string }
  | { type: "line"; role: string; content: unknown }
  | { type: "end"; reason: VoiceEnd }
  | { type: "words"; words: string };

const maxLines = 200;
export const nothingCaptured = "Nothing was captured. Type your question instead.";

export function voiceSession(session: VoiceSession, event: VoiceEvent): VoiceSession {
  switch (event.type) {
    case "open": return session.phase === "idle" ? { phase: "consent", agreed: false } : session;
    case "close": return session.phase === "consent" ? { phase: "idle" } : session;
    case "agree": return session.phase === "consent" ? { phase: "consent", agreed: event.agreed } : session;
    case "start": return session.phase === "consent" && session.agreed
      ? { phase: "live", agent: "connecting", startedAt: event.at, lines: [] } : session;
    case "refuse": return session.phase === "consent" || session.phase === "live"
      ? { phase: "idle", note: event.problem, failed: true } : session;
    case "settle": return session.phase === "idle" && session.failed ? { phase: "idle", note: session.note } : session;
    case "agent": return session.phase === "live" && (event.state === "listening" || event.state === "speaking")
      ? { ...session, agent: event.state } : session;
    case "line": {
      const role = event.role === "user" ? "user" : event.role === "bot" ? "bot" : undefined;
      if (session.phase !== "live" || !role) return session;
      const content = typeof event.content === "string" ? event.content.replace(/[\p{Cc}\s]+/gu, " ").trim() : "";
      const line: VoiceLine = { role, content };
      return content ? { ...session, lines: [...session.lines, line].slice(-maxLines) } : session;
    }
    case "end": {
      if (session.phase !== "live") return session;
      const words = learnerWordsFromTranscript(session.lines);
      if (words) return { phase: "review", ended: event.reason, lines: session.lines, words };
      // A socket that closed before the agent ever listened is a failure to connect, not a quiet learner.
      return event.reason === "dropped" && session.agent === "connecting" && !session.lines.length
        ? { phase: "idle", note: "The voice check-in could not connect. Type your question instead.", failed: true }
        : { phase: "idle", note: event.reason === "dropped" ? "The voice connection dropped. " + nothingCaptured : nothingCaptured };
    }
    case "words": return session.phase === "review" ? { ...session, words: event.words } : session;
    case "done": return session.phase === "review" ? { phase: "idle" } : session;
  }
}

/** Whole seconds left of the session limit. The screen ends the session at 0; nothing else can. */
export function secondsLeft(startedAt: number, now: number): number {
  return Math.max(0, Math.ceil((voiceCheckinMaxSessionMs - Math.max(0, now - startedAt)) / 1000));
}

export function clock(seconds: number): string {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

/** What the persistent agent shows while a session is really running, or just failed to. */
export function voiceOrb(session: VoiceSession): { state: "thinking" | "listening" | "speaking" | "error"; line?: string } | null {
  if (session.phase === "idle") return session.failed ? { state: "error" } : null;
  if (session.phase !== "live") return null;
  return session.agent === "connecting" ? { state: "thinking", line: "Opening the voice check-in." }
    : session.agent === "listening" ? { state: "listening", line: "The voice agent is listening. Say what is unclear." }
    : { state: "speaking", line: "The voice agent is asking its question." };
}

const name = (error: unknown) => error && typeof error === "object" && "name" in error ? String(error.name) : "";

export function microphoneProblem(error: unknown): string {
  return ["NotAllowedError", "SecurityError"].includes(name(error))
    ? "Microphone permission was refused. Type your question instead."
    : "No microphone could be opened. Type your question instead.";
}

/**
 * The operator's own words for refusing a session address. The SDK wraps the JSON reply body in
 * its error message ("Server error: {"error":"..."}"), so the text is read back out of it.
 */
export function addressProblem(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  try {
    const reply = JSON.parse(message.slice(message.indexOf("{"), message.lastIndexOf("}") + 1)) as { error?: unknown };
    if (typeof reply.error === "string" && reply.error.trim()) return reply.error.trim().slice(0, 300);
  } catch { /* not the operator's JSON */ }
  return "The voice check-in could not start. Type your question instead.";
}
