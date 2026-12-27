import { useEffect, useMemo, useRef, useState } from "react";
import { graphRevision, type Graph } from "../../src/graph";
import { htmlLanguageTag } from "../../src/languages";
import { buildTeacherQaMessage, isStaleReview, replyRequestId, teacherQaResult, type TeacherQaRejection, type TeacherQaResult } from "../../src/labs/teacher-qa";
import { Arrow, SourceQuote, stepLabel } from "./common";

// Review by hand: the teacher copies a request out, pastes it into their own reviewer, and pastes the reply
// back. This file makes no network request. Every copied request carries a fresh ID that the reply must repeat,
// so a reply to an earlier or different request is not checked. Then only items that quote this draft's own
// original words survive, and only for the revision they were asked about.

const maxReplyChars = 20_000;
const droppedBecause: Record<TeacherQaRejection, string> = {
  quote_not_in_segment: "quote not in the original words",
  unknown_segment: "unknown segment",
  duplicate: "duplicate",
  over_limit: "over the limit of three",
  malformed: "malformed",
  invalid_concern: "unusable concern",
};
type Outcome = { kind: "none" | "refused" | "discarded" | "other_request" | "no_request_id" | "too_long" } | { kind: "result"; result: TeacherQaResult };

function bringIntoView(panel: Element | null) {
  const top = panel?.getBoundingClientRect().top ?? 0;
  if (top < 0 || top > innerHeight * .4) panel?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

export function useOutsideReview(graph: Graph) {
  const revision = useMemo(() => graphRevision(graph), [graph]);
  const [request, setRequest] = useState<{ id: string; revision: string; text: string; copied: boolean }>();
  const [reply, setReply] = useState("");
  const [outcome, setOutcome] = useState<Outcome>({ kind: "none" });
  const [problem, setProblem] = useState("");
  // The draft moved on under a shown result: its suggestions no longer describe what is on screen.
  // It stays discarded even if a later edit happens to restore the same words.
  const stale = outcome.kind === "result" && isStaleReview(outcome.result, graph);
  useEffect(() => { if (stale) setOutcome({ kind: "discarded" }); }, [stale]);

  async function copy() {
    // Random, not secret: it only tells one copied request from another. Works without a secure context.
    const id = "rq-" + Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, "0")).join("");
    let text: string;
    try { text = buildTeacherQaMessage(graph, id); }
    catch (error) { setProblem(error instanceof Error ? error.message : "This draft cannot be turned into a review request."); return; }
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch { /* shown below for copying by hand */ }
    setProblem("");
    setOutcome({ kind: "none" });
    // A reply already in the box answers an earlier request, never this one.
    setReply("");
    setRequest({ id, revision, text, copied });
  }
  function check() {
    // A reply is only checked against the exact draft its request was copied from, and only when it repeats that request's ID.
    if (request?.revision !== revision) { setOutcome({ kind: "refused" }); return; }
    // The box stops at the limit, so a reply that fills it was probably cut short and cannot be trusted whole.
    if (reply.length >= maxReplyChars) { setOutcome({ kind: "too_long" }); return; }
    const echoed = replyRequestId(reply);
    setOutcome(echoed === request.id ? { kind: "result", result: teacherQaResult(graph, reply) } : { kind: echoed ? "other_request" : "no_request_id" });
  }
  const outdated = !!request && request.revision !== revision;
  return {
    request, reply, setReply, copy, check, problem,
    result: outcome.kind === "result" && !stale ? outcome.result : undefined,
    status: problem ? ""
      : stale || outcome.kind === "discarded" ? "The draft changed, so the earlier suggestions were discarded. Copy the request again for a fresh review."
      : outcome.kind === "refused" ? "Reply not checked: the draft changed after the request was copied. Copy the request again and ask the reviewer afresh."
      : outcome.kind === "other_request" ? "Reply not checked: it carries a different request ID, so it answers another request. Paste the reply to the request shown above, or copy the request again and ask afresh."
      : outcome.kind === "no_request_id" ? "Reply not checked: it does not repeat this request's ID. Ask the reviewer to answer in the format the request describes."
      : outcome.kind === "too_long" ? "Reply not checked: it reaches the limit of " + maxReplyChars.toLocaleString("en") + " characters, so it may have been cut short. Ask the reviewer for the JSON answer only."
      : outcome.kind === "result" ? "Reply checked. See Outside reviewer suggestions."
      : outdated ? "The draft changed after this request was copied. Copy the request again before asking for a review."
      : !request ? ""
      : request.copied ? "Request copied. Paste it into your reviewer, then paste its reply below."
      : "The clipboard was not available. Select the request below and copy it by hand.",
  };
}

/** The entry point in the step inspector. Everything here stays in the browser. */
export function OutsideReview({ look }: { look: ReturnType<typeof useOutsideReview> }) {
  return (
    <div className="second-look outside-review">
      <div className="second-look-row">
        <button type="button" className="btn secondary" onClick={() => void look.copy()}>Copy review request</button>
        <p className="field-note">Paste it into your own Cowork reviewer yourself. Doing that sends the lesson text to Sarvam; this app sends nothing.</p>
      </div>
      {look.request && <form className="outside-form" onSubmit={(event) => { event.preventDefault(); look.check(); }}>
        <label className="field">Review request
          <textarea className="outside-request" data-testid="review-request" readOnly rows={4} value={look.request.text} onFocus={(event) => event.target.select()} />
        </label>
        <label className="field">Reviewer’s reply
          <textarea className="outside-reply" data-testid="review-reply" rows={4} maxLength={maxReplyChars} placeholder="Paste the reply here."
            value={look.reply} onChange={(event) => look.setReply(event.target.value)} />
        </label>
        <button type="submit" className="btn secondary" disabled={!look.reply.trim()}>Check reply</button>
      </form>}
      {look.problem && <p role="alert" className="second-look-status">{look.problem}</p>}
      <p role="status" className="second-look-status" data-testid="review-status">{look.status}</p>
    </div>
  );
}

/** What survived the check, shown against the teacher's own words. It points; it cannot edit, review or release. */
export function OutsideSuggestions({ graph, result, onSelect }: { graph: Graph; result: TeacherQaResult; onSelect: (id: string) => void }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { requestAnimationFrame(() => bringIntoView(panel.current)); }, [result]);
  const causes = (Object.keys(droppedBecause) as TeacherQaRejection[]).filter(cause => result.rejected[cause]);
  const dropped = causes.reduce((sum, cause) => sum + result.rejected[cause]!, 0);
  return (
    <section ref={panel} className="panel quiet reviewer-panel" aria-labelledby="outside-heading">
      <header className="panel-head"><div><p className="eyebrow">Pasted reply · checked here</p><h2 id="outside-heading">Outside reviewer suggestions</h2></div></header>
      {result.candidates.length ? <ol className="suggestions">{result.candidates.map((candidate, index) => {
        const segment = graph.segments.find(item => item.id === candidate.segmentId);
        const steps = graph.nodes.filter(node => node.anchor?.segmentId === candidate.segmentId || node.cueAnchor?.segmentId === candidate.segmentId);
        return <li key={index}>
          <p className="concern">{candidate.concern}</p>
          <span className="meta">Original words · <code>{candidate.segmentId}</code></span>
          <p className="suggestion-source" lang={htmlLanguageTag(graph.sourceLanguage)}><SourceQuote text={segment?.text ?? candidate.quote} quote={candidate.quote} /></p>
          {steps.length ? steps.map(node => <button key={node.id} type="button" className="text-button" data-testid={`open-suggestion-${index}-${node.id}`}
            onClick={() => { onSelect(node.id); bringIntoView(document.querySelector(".editor-panel")); }}>Go to {stepLabel(graph, node.id).toLowerCase()} <Arrow /></button>)
            : <span className="meta">No step uses these words</span>}
        </li>;
      })}</ol> : <p className="no-suggestions">{result.reason === "empty_reply" ? "The reply was empty."
        : result.reason === "no_json_list" ? "The reply held no list of suggestions. Ask the reviewer to answer with the list only."
        : dropped ? "No returned item passed the checks." : "The reviewer listed nothing to check."}</p>}
      {dropped > 0 && <p className="field-note" data-testid="review-dropped">{dropped} returned {dropped === 1 ? "item was" : "items were"} dropped: {causes.map(cause => result.rejected[cause] + " " + droppedBecause[cause]).join(", ")}.</p>}
      <p className="field-note">Suggestions from an outside reviewer, for you to decide on. Nothing in the lesson has changed, and finishing the lesson does not depend on them.</p>
    </section>
  );
}
