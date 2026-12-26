import { useContext, useEffect, useReducer, useRef, useState } from "react";
import { voiceCheckinBaseUrl, voiceCheckinConsent, voiceCheckinConsentHeader, type VoiceCheckinAvailability } from "../../src/labs/voice-checkin";
import { maxReportChars } from "../../src/project";
import { AgentStage, type OrbState } from "./Agent";
import { addressProblem, clock, microphoneProblem, secondsLeft, voiceOrb, voiceSession, type VoiceEvent } from "./voice-session";

export type VoiceAvailability = VoiceCheckinAvailability | "offline";
const unavailable: Record<Exclude<VoiceAvailability, "available">, string> = {
  offline: "Voice check-in runs only on the private local operator",
  refused: "Voice check-in is not available on this shared demo",
  not_configured: "Private operator has no voice agent configured",
};
const ending = { learner: "", limit: "The 90 seconds are up. ", agent: "The voice agent ended the check-in. ", dropped: "The voice connection dropped. " };
const agentLabel = { connecting: "Connecting", listening: "Listening", speaking: "Agent speaking" };

type Props = {
  availability: VoiceAvailability;
  /** The learner chose to use their own spoken words as the typed question. Nothing is sent. */
  onUse: (words: string) => void;
  /** What the persistent agent should show while a session is really running. */
  onVoice: (voice: { state: OrbState; line?: string } | null) => void;
};

/**
 * "Talk it through": one short, consented voice session in which a Sarvam voice agent asks a
 * clarifying question. Only the learner's own words can come out of it, and only into the typed
 * question field, where the learner still decides whether to send them.
 */
export default function VoiceCheckin({ availability, onUse, onVoice }: Props) {
  const [session, dispatch] = useReducer(voiceSession, { phase: "idle" });
  const [left, setLeft] = useState(0);
  const [asking, setAsking] = useState(false);
  const orb = useContext(AgentStage)?.orb;
  const agent = useRef<{ stop: () => Promise<void> } | null>(null);
  // Every start and every stop takes a new number, so work left over from an earlier session can tell it is stale.
  const run = useRef(0);
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const transcript = useRef<HTMLOListElement>(null);

  /** Ends whatever is running: closes the socket and releases the microphone. Safe to call at any time. */
  function stop() {
    run.current++;
    const live = agent.current;
    agent.current = null;
    orb?.current?.style.setProperty("--level", "0");
    void live?.stop();
  }
  function finish(event: VoiceEvent) {
    stop();
    dispatch(event);
  }

  async function begin() {
    if (session.phase !== "consent" || !session.agreed || asking) return;
    const mine = ++run.current;
    const current = () => mine === run.current;
    setAsking(true);
    try {
      // The microphone is asked for before any session address, so a refusal costs nothing.
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
      probe.getTracks().forEach(track => track.stop());
    } catch (error) {
      if (current()) { setAsking(false); finish({ type: "refuse", problem: microphoneProblem(error) }); }
      return;
    }
    if (!current()) return;
    setAsking(false);
    dispatch({ type: "start", at: Date.now() });
    let release: (() => Promise<void>) | undefined;
    try {
      // Loaded only here, after consent: the studio and the static demo never download the voice SDK.
      const sdk = await import("@sarvam/voice-agents-sdk/browser");
      if (!current()) return;
      const moving = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      // The SDK's stop() releases only a microphone it already holds. When a session ends while the microphone
      // is still being opened, the stream arrives afterwards and would stay live. So the opening is remembered,
      // and the audio is stopped once more after it has settled.
      const audio = new sdk.BrowserAudioInterface(16000), openMicrophone = audio.start.bind(audio);
      let opening: Promise<void> = Promise.resolve();
      audio.start = (...input: Parameters<typeof openMicrophone>) => opening = openMicrophone(...input).catch(error => {
        if (current()) finish({ type: "refuse", problem: microphoneProblem(error) });
      });
      const live = new sdk.ConversationAgent({
        // The operator holds the key and the agent's identifiers; the values here are placeholders it ignores.
        apiKey: "",
        baseUrl: voiceCheckinBaseUrl,
        customHeaders: { [voiceCheckinConsentHeader]: voiceCheckinConsent },
        config: {
          org_id: "local", workspace_id: "local", app_id: "local", version: 1,
          interaction_type: sdk.InteractionType.CALL, user_identifier_type: "custom", user_identifier: "practice-learner",
          input_sample_rate: 16000, output_sample_rate: 16000,
        },
        audioInterface: audio,
        transcriptCallback: async message => { if (current()) dispatch({ type: "line", role: message.role, content: message.content }); },
        stateCallback: state => {
          if (!current()) return;
          if (state === sdk.AgentState.ERROR) finish({ type: "end", reason: "dropped" });
          else dispatch({ type: "agent", state });
        },
        audioLevelCallback: level => { if (current() && moving) orb?.current?.style.setProperty("--level", Math.min(1, level.rms * 5).toFixed(2)); },
        endCallback: async () => { if (current()) finish({ type: "end", reason: "agent" }); },
      });
      release = async () => {
        await live.stop().catch(() => undefined);
        await opening;
        await audio.stop().catch(() => undefined);
      };
      agent.current = { stop: release };
      await live.start();
      // start() opens the socket even if the session was ended while its address was being fetched.
      if (!current()) { await release(); return; }
      void live.waitForDisconnect().then(() => { if (current()) finish({ type: "end", reason: "dropped" }); });
    } catch (error) {
      if (current()) finish({ type: "refuse", problem: addressProblem(error) });
      else void release?.();
    }
  }

  // The countdown is also the limit: the operator cannot end a session, so this screen does.
  const startedAt = session.phase === "live" ? session.startedAt : undefined;
  useEffect(() => {
    if (startedAt === undefined) return;
    const tick = () => {
      const seconds = secondsLeft(startedAt, Date.now());
      setLeft(seconds);
      if (seconds <= 0) finish({ type: "end", reason: "limit" });
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [startedAt]);

  // Leaving the step, the release, Learn or the page ends the session and frees the microphone.
  useEffect(() => {
    const leave = () => finish({ type: "end", reason: "learner" });
    addEventListener("pagehide", leave);
    return () => { removeEventListener("pagehide", leave); stop(); onVoice(null); };
  }, []);

  const voice = voiceOrb(session);
  useEffect(() => { onVoice(voice ? { state: voice.state, line: voice.line } : null); }, [voice?.state, voice?.line]);
  const failed = session.phase === "idle" && !!session.failed;
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => dispatch({ type: "settle" }), 1800);
    return () => clearTimeout(timer);
  }, [failed]);

  const lines = session.phase === "live" || session.phase === "review" ? session.lines : [];
  useEffect(() => { transcript.current?.scrollTo({ top: transcript.current.scrollHeight }); }, [lines.length]);
  // When a step of the flow leaves the screen with the focus in it, focus returns to where the flow began.
  const phase = session.phase;
  useEffect(() => {
    if (phase === "idle") { if (document.activeElement === document.body) opener.current?.focus({ preventScroll: true }); }
    else panel.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [phase]);

  if (availability !== "available") return <p className="talk-off"><b>Talk it through</b> {unavailable[availability]}</p>;

  const said = lines.length > 0 && <ol ref={transcript} className="talk-transcript" aria-label="Check-in transcript" aria-live="polite" tabIndex={0}>
    {lines.map((line, index) => <li key={index} className={line.role === "user" ? "from-learner" : "from-agent"}>
      <span className="meta">{line.role === "user" ? "You" : "Voice agent"}</span><p>{line.content}</p>
    </li>)}
  </ol>;

  return (
    <div ref={panel} className="talk" data-phase={session.phase}>
      {session.phase === "live" ? <>
        <div className="talk-status">
          <span className="talk-state" data-agent={session.agent} role="status">{agentLabel[session.agent]}</span>
          <span className="talk-clock" role="timer" aria-label="Time left in this check-in">{clock(left)}</span>
        </div>
        {/* Above the transcript, so a growing transcript never pushes it out of reach. */}
        <button type="button" className="btn secondary" autoFocus onClick={() => finish({ type: "end", reason: "learner" })}>End check-in</button>
        {said || <p className="field-note">The transcript appears here as you and the voice agent speak.</p>}
      </> : session.phase === "review" ? <form className="talk-review" onSubmit={(event) => {
        event.preventDefault();
        const words = session.words.trim();
        dispatch({ type: "done" });
        onUse(words);
      }}>
        {said}
        <label className="field">Your words
          <textarea data-testid="voice-words" rows={3} maxLength={maxReportChars} autoFocus required value={session.words}
            onChange={(event) => dispatch({ type: "words", words: event.target.value })} />
        </label>
        <p className="field-note">{ending[session.ended]}Only what you said is kept, never the agent’s words. Edit it, then decide. Nothing has been sent.</p>
        <div className="button-row">
          <button type="submit" className="btn secondary" disabled={!session.words.trim()}>Use as my question</button>
          <button type="button" className="text-button" onClick={() => dispatch({ type: "done" })}>Discard</button>
        </div>
      </form> : <>
        <button ref={opener} type="button" className="btn secondary" aria-expanded={session.phase === "consent"} aria-controls="talk-consent"
          disabled={asking} onClick={() => dispatch({ type: session.phase === "consent" ? "close" : "open" })}>Talk it through</button>
        <p className="field-note">A voice agent asks one clarifying question to help you word what is unclear. It does not teach, and it cannot change the lesson.</p>
        {session.phase === "consent" && <form id="talk-consent" className="talk-consent" onSubmit={(event) => { event.preventDefault(); void begin(); }}>
          <label className="consent"><input type="checkbox" autoFocus checked={session.agreed} disabled={asking}
            onChange={(event) => dispatch({ type: "agree", agreed: event.target.checked })} />
            I agree to send my voice to Sarvam, where it is cloud-processed, for this one check-in of at most 90 seconds. Nothing is saved to the lesson unless I confirm it.</label>
          <button type="submit" className="btn secondary" disabled={!session.agreed || asking}>{asking ? "Waiting for the microphone…" : "Start voice check-in"}</button>
        </form>}
      </>}
      <p role="status" className="talk-note">{session.phase === "idle" ? session.note : ""}</p>
    </div>
  );
}
