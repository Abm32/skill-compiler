import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

/** What the compiler agent is doing right now. Always driven by real app state. */
export type OrbState = "idle" | "listening" | "thinking" | "speaking" | "done" | "error";

const stateLabel: Record<OrbState, string> = {
  idle: "Ready", listening: "Listening", thinking: "Working", speaking: "Speaking", done: "Done", error: "Needs attention",
};

type OrbProps = {
  state?: OrbState;
  size?: "mini" | "small" | "hero";
  /** Lets a caller feed a live microphone level into the orb as the --level custom property. */
  orbRef?: RefObject<HTMLSpanElement | null>;
  transitionName?: string;
};

/** The agent, drawn in code: a shaded sphere of rotating colour with three orbiting rings. */
export function Orb({ state = "idle", size = "hero", orbRef, transitionName }: OrbProps) {
  const own = useRef<HTMLSpanElement>(null);
  const ref = orbRef ?? own;
  useEffect(() => {
    if (size === "mini") return;
    if (!matchMedia("(hover: hover) and (pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const lean = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const orb = ref.current;
        if (!orb) return;
        const box = orb.getBoundingClientRect();
        const clamp = (value: number) => Math.max(-1, Math.min(1, value)).toFixed(3);
        orb.style.setProperty("--px", clamp((event.clientX - box.left - box.width / 2) / (window.innerWidth / 2)));
        orb.style.setProperty("--py", clamp((event.clientY - box.top - box.height / 2) / (window.innerHeight / 2)));
      });
    };
    window.addEventListener("pointermove", lean, { passive: true });
    return () => { window.removeEventListener("pointermove", lean); cancelAnimationFrame(frame); };
  }, [ref, size]);
  return (
    <span ref={ref} className={`orb orb-${size}`} data-state={state} aria-hidden="true"
      style={transitionName ? { viewTransitionName: transitionName } : undefined}>
      <span className="orb-glow" />
      <span className="orb-ripple" /><span className="orb-ripple late" />
      {(["a", "b", "c"] as const).map(ring => <span key={ring} className={`orb-orbit orbit-${ring} behind`}><i /></span>)}
      <span className="orb-body"><span className="orb-swirl" /><span className="orb-swirl streak" /><span className="orb-tint" /><span className="orb-shade" /></span>
      {(["a", "b", "c"] as const).map(ring => <span key={ring} className={`orb-orbit orbit-${ring} front`}><i /></span>)}
      <svg className="orb-tick" viewBox="0 0 24 24" fill="none"><path d="M6.5 12.5l3.7 3.7 7.3-8.2" pathLength="1" /></svg>
    </span>
  );
}

type AgentProps = {
  state?: OrbState;
  /** The one sentence the agent says: what it understood and what it wants next. */
  line: string;
  /** The real pipeline for a request in flight. Shown as one indeterminate line, never as ticking steps. */
  pipeline?: string[];
  inline?: boolean;
  orbRef?: RefObject<HTMLSpanElement | null>;
  children?: ReactNode;
};

export function Agent({ state = "idle", line, pipeline, inline = false, orbRef, children }: AgentProps) {
  const Tag = inline ? "div" : "aside";
  return (
    <Tag className={inline ? "agent agent-inline" : "agent rail"} aria-label={inline ? undefined : "Compiler agent"} data-state={state}>
      <div className="agent-head">
        <Orb state={state} size={inline ? "small" : "hero"} orbRef={orbRef} transitionName={inline ? undefined : "agent-orb"} />
        <div className="agent-voice">
          <p className="agent-state"><i />Compiler agent<span>{stateLabel[state]}</span></p>
          <p className="agent-line" aria-live="polite">
            <span key={line} className="say">{line.split(" ").map((word, index) =>
              <span key={index} style={{ "--w": index } as CSSProperties}>{word} </span>)}</span>
          </p>
          {pipeline && <p className="pipeline">{pipeline.map((stage, index) => <span key={stage}>{index > 0 && <b aria-hidden="true">·</b>}{stage}</span>)}</p>}
        </div>
      </div>
      {children}
    </Tag>
  );
}
