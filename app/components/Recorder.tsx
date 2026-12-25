import { useEffect, useRef, useState } from "react";
import { Icon } from "./common";

const limitSeconds = 25;

type Phase = "idle" | "requesting" | "recording";
type Props = {
  onClip?: (clip: Blob | null) => void;
  disabled?: boolean;
  open?: boolean;
  /** Tells the agent when the microphone is really recording, and how loud it is (0 to 1). */
  onRecording?: (recording: boolean) => void;
  onLevel?: (level: number) => void;
};

export default function Recorder({ onClip, disabled = false, open = false, onRecording, onLevel }: Props = {}) {
  const [phase, setPhaseState] = useState<Phase>("idle");
  function setPhase(next: Phase) { setPhaseState(next); onRecording?.(next === "recording"); }
  const [seconds, setSeconds] = useState(0);
  const [clip, setClip] = useState<{ url: string; extension: string } | null>(null);
  const [notice, setNotice] = useState("");
  const session = useRef(0);
  const active = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const countdown = useRef<number | undefined>(undefined);
  const clipUrl = useRef("");
  const meter = useRef<{ context: AudioContext; frame: number } | null>(null);

  // The level only moves the orb. Recording works the same without it.
  function startMeter(device: MediaStream) {
    if (!onLevel || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    try {
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(device).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const read = () => {
        if (!meter.current) return;
        analyser.getByteTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128));
        onLevel(Math.min(1, peak / 64));
        meter.current.frame = requestAnimationFrame(read);
      };
      meter.current = { context, frame: 0 };
      read();
    } catch { /* No meter in this browser. */ }
  }

  function stopDevices() {
    if (meter.current) {
      cancelAnimationFrame(meter.current.frame);
      void meter.current.context.close().catch(() => undefined);
      meter.current = null;
      onLevel?.(0);
    }
    window.clearTimeout(timer.current);
    window.clearInterval(countdown.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }

  useEffect(() => () => {
    session.current += 1;
    if (active.current?.state === "recording") active.current.stop();
    stopDevices();
    if (clipUrl.current) URL.revokeObjectURL(clipUrl.current);
  }, []);

  function stop() {
    if (active.current?.state === "recording") active.current.stop();
    stopDevices();
  }

  async function record() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNotice("Recording is unavailable in this browser. The text lesson is ready to use.");
      return;
    }
    const request = ++session.current;
    setNotice("");
    setPhase("requesting");
    try {
      const device = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session.current !== request) {
        device.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = device;
      const recorder = new MediaRecorder(device);
      active.current = recorder;
      const parts: BlobPart[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) parts.push(event.data);
      };
      recorder.onerror = () => {
        if (session.current !== request) return;
        session.current += 1;
        stopDevices();
        active.current = null;
        setPhase("idle");
        setNotice("The recording was interrupted. You can try again.");
      };
      recorder.onstop = () => {
        if (session.current !== request) return;
        stopDevices();
        active.current = null;
        setPhase("idle");
        const blob = new Blob(parts, { type: recorder.mimeType || "audio/webm" });
        if (!blob.size) {
          setNotice("The microphone returned an empty clip. You can try again.");
          return;
        }
        if (clipUrl.current) URL.revokeObjectURL(clipUrl.current);
        clipUrl.current = URL.createObjectURL(blob);
        const extension = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
        setClip({ url: clipUrl.current, extension });
        onClip?.(blob);
        setNotice("Clip ready in this tab.");
      };
      recorder.start();
      startMeter(device);
      setSeconds(0);
      setPhase("recording");
      const started = Date.now();
      countdown.current = window.setInterval(() => {
        setSeconds(Math.min(limitSeconds, Math.floor((Date.now() - started) / 1000)));
      }, 250);
      timer.current = window.setTimeout(stop, limitSeconds * 1000);
    } catch {
      if (session.current !== request) return;
      stopDevices();
      active.current = null;
      setPhase("idle");
      setNotice("Microphone access or recording failed. Check browser permission to try again.");
    }
  }

  function discard() {
    if (clipUrl.current) URL.revokeObjectURL(clipUrl.current);
    clipUrl.current = "";
    setClip(null);
    onClip?.(null);
    setNotice("Clip discarded.");
  }

  return (
    <details className="disclosure recorder" open={open}>
      <summary>Record a local source clip</summary>
      <p>Record up to 25 seconds with the speaker’s permission. The clip stays in this tab until you download it or leave Teach.</p>
      <div className="button-row">
        {phase === "recording"
          ? <button type="button" className="btn secondary recording" onClick={stop}><Icon name="stop" />Stop recording ({seconds}s)</button>
          : <button type="button" className="btn secondary" onClick={record} disabled={disabled || phase === "requesting"}><Icon name="mic" />{phase === "requesting" ? "Waiting for microphone…" : "Start recording"}</button>}
      </div>
      {clip && <div className="clip">
        <audio aria-label="Local source clip" controls src={clip.url} />
        <div className="button-row">
          <a className="text-button" href={clip.url} download={`teacher-clip.${clip.extension}`}>Download clip</a>
          <button type="button" className="text-button" onClick={discard} disabled={disabled}>Discard clip</button>
        </div>
      </div>}
      <p role="status" className="field-note">{notice}</p>
    </details>
  );
}
