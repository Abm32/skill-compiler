import assert from "node:assert/strict";
import {test} from "node:test";
import {voiceCheckinMaxSessionMs} from "../src/labs/voice-checkin.ts";
import {maxReportChars} from "../src/project.ts";
import {addressProblem, clock, microphoneProblem, nothingCaptured, secondsLeft, voiceOrb, voiceSession, type VoiceEvent, type VoiceSession} from "../app/components/voice-session.ts";

const play=(events:VoiceEvent[],from:VoiceSession={phase:"idle"})=>events.reduce(voiceSession,from);
const live:VoiceEvent[]=[{type:"open"},{type:"agree",agreed:true},{type:"start",at:1_000}];

test("voice session: nothing starts without consent", () => {
  assert.deepEqual(play([{type:"start",at:1}]),{phase:"idle"});
  assert.deepEqual(play([{type:"open"},{type:"start",at:1}]),{phase:"consent",agreed:false});
  assert.deepEqual(play([{type:"open"},{type:"agree",agreed:true},{type:"agree",agreed:false},{type:"start",at:1}]),{phase:"consent",agreed:false});
  assert.deepEqual(play([{type:"open"},{type:"agree",agreed:true},{type:"close"}]),{phase:"idle"});
  // Consent is asked again for every session.
  assert.deepEqual(play([...live,{type:"end",reason:"learner"},{type:"open"}]),{phase:"consent",agreed:false});
  assert.deepEqual(play(live),{phase:"live",agent:"connecting",startedAt:1_000,lines:[]});
});

test("voice session: the orb follows the real agent state and nothing else", () => {
  assert.equal(voiceOrb({phase:"idle"}),null);
  assert.equal(voiceOrb({phase:"consent",agreed:true}),null);
  assert.equal(voiceOrb(play(live))?.state,"thinking");
  assert.equal(voiceOrb(play([...live,{type:"agent",state:"connected"}]))?.state,"thinking");
  assert.equal(voiceOrb(play([...live,{type:"agent",state:"listening"}]))?.state,"listening");
  assert.equal(voiceOrb(play([...live,{type:"agent",state:"listening"},{type:"agent",state:"speaking"}]))?.state,"speaking");
  // The SDK reports idle when it stops; only an end event leaves the live phase.
  assert.equal(play([...live,{type:"agent",state:"listening"},{type:"agent",state:"idle"}]).phase,"live");
  assert.equal(voiceOrb({phase:"review",ended:"limit",lines:[],words:"x"}),null);
  // Agent state arriving after the session is over changes nothing.
  assert.deepEqual(play([{type:"agent",state:"speaking"}]),{phase:"idle"});
});

test("voice session: only the learner's own words are offered, and never sent on their own", () => {
  const ended=play([...live,{type:"agent",state:"listening"},
    {type:"line",role:"bot",content:"Which part is unclear?"},
    {type:"line",role:"user",content:"  I cannot tell\nwhich flap goes under. "},
    {type:"line",role:"system",content:"ignored"},{type:"line",role:"user",content:42},{type:"line",role:"user",content:"   "},
    {type:"line",role:"bot",content:"Thank you."},{type:"line",role:"user",content:"The lower one?"},
    {type:"end",reason:"agent"}]);
  assert.equal(ended.phase,"review");
  if(ended.phase!=="review")return;
  assert.equal(ended.words,"I cannot tell which flap goes under. The lower one?");
  assert.equal(ended.ended,"agent");
  assert.deepEqual(ended.lines.map(line=>line.role),["bot","user","bot","user"]);
  // Editing, then use or discard: both end in idle, and the reducer holds no report.
  const edited=voiceSession(ended,{type:"words",words:"Which flap goes under?"});
  assert.equal(edited.phase==="review"&&edited.words,"Which flap goes under?");
  assert.deepEqual(voiceSession(edited,{type:"done"}),{phase:"idle"});
  // Lines that arrive after the end are not added.
  assert.deepEqual(voiceSession(ended,{type:"line",role:"user",content:"late"}),ended);
});

test("voice session: long speech is cut to the report limit", () => {
  const long=play([...live,{type:"line",role:"user",content:"word ".repeat(400)},{type:"end",reason:"limit"}]);
  assert.ok(long.phase==="review"&&long.words.length<=maxReportChars&&long.words.startsWith("word word"));
  const many=play([...live,...Array.from({length:260},(_,index)=>({type:"line",role:"bot",content:"line "+index} as VoiceEvent))]);
  assert.ok(many.phase==="live"&&many.lines.length===200&&many.lines.at(-1)!.content==="line 259");
});

test("voice session: a session with nothing from the learner returns to the typed path", () => {
  for(const reason of ["learner","limit","agent"] as const) {
    assert.deepEqual(play([...live,{type:"agent",state:"listening"},{type:"line",role:"bot",content:"Hello?"},{type:"end",reason}]),{phase:"idle",note:nothingCaptured});
  }
  assert.deepEqual(play([...live,{type:"agent",state:"listening"},{type:"end",reason:"dropped"}]),{phase:"idle",note:"The voice connection dropped. "+nothingCaptured});
  // A drop with words still offers them.
  const dropped=play([...live,{type:"agent",state:"listening"},{type:"line",role:"user",content:"Which flap?"},{type:"end",reason:"dropped"}]);
  assert.ok(dropped.phase==="review"&&dropped.ended==="dropped"&&dropped.words==="Which flap?");
});

test("voice session: failures show on the orb once, keep their sentence and leave the control ready", () => {
  const never=play([...live,{type:"end",reason:"dropped"}]);
  assert.deepEqual(never,{phase:"idle",note:"The voice check-in could not connect. Type your question instead.",failed:true});
  const refused=play([...live,{type:"refuse",problem:"Wait before starting another voice check-in."}]);
  assert.deepEqual(refused,{phase:"idle",note:"Wait before starting another voice check-in.",failed:true});
  assert.deepEqual(voiceOrb(refused),{state:"error"});
  const settled=voiceSession(refused,{type:"settle"});
  assert.deepEqual(settled,{phase:"idle",note:"Wait before starting another voice check-in."});
  assert.equal(voiceOrb(settled),null);
  // The microphone can be refused before the session starts.
  assert.equal(play([{type:"open"},{type:"agree",agreed:true},{type:"refuse",problem:"no mic"}]).phase,"idle");
  assert.equal(voiceSession(settled,{type:"open"}).phase,"consent");
});

test("voice session: the countdown ends at the limit and never goes below zero", () => {
  assert.equal(voiceCheckinMaxSessionMs,90_000);
  assert.equal(secondsLeft(1_000,1_000),90);
  assert.equal(secondsLeft(1_000,1_001),90);
  assert.equal(secondsLeft(1_000,2_000),89);
  assert.equal(secondsLeft(1_000,90_999),1);
  assert.equal(secondsLeft(1_000,91_000),0);
  assert.equal(secondsLeft(1_000,500_000),0);
  // A clock that jumps backwards cannot extend the session past its limit.
  assert.equal(secondsLeft(1_000,0),90);
  assert.deepEqual([90,61,60,9,0].map(clock),["1:30","1:01","1:00","0:09","0:00"]);
});

test("voice session: errors become the operator's own words or a plain fallback", () => {
  // The SDK wraps the operator's JSON reply in its own message.
  assert.equal(addressProblem(new Error('Rate limit exceeded. {"error":"Wait before starting another voice check-in."}')),"Wait before starting another voice check-in.");
  assert.equal(addressProblem(new Error('Server error: {"error":"Configure the five SARVAM_VOICE_* variables on the local operator and restart it."}')),"Configure the five SARVAM_VOICE_* variables on the local operator and restart it.");
  assert.equal(addressProblem(new Error('Failed to get signed URL: 400 {"error":"Explicit consent to a voice check-in is required."}')),"Explicit consent to a voice check-in is required.");
  const fallback="The voice check-in could not start. Type your question instead.";
  for(const error of [new Error("WebSocket connection error"),new Error('Server error: {"error":7}'),new Error("Server error: <html>{</html>"),new Error('x {"error":"  "}'),"text",undefined]) {
    assert.equal(addressProblem(error),fallback);
  }
  assert.ok(addressProblem(new Error('{"error":"'+"x".repeat(900)+'"}')).length<=300);
  assert.equal(microphoneProblem({name:"NotAllowedError"}),"Microphone permission was refused. Type your question instead.");
  assert.equal(microphoneProblem({name:"SecurityError"}),"Microphone permission was refused. Type your question instead.");
  assert.equal(microphoneProblem({name:"NotFoundError"}),"No microphone could be opened. Type your question instead.");
  assert.equal(microphoneProblem(undefined),"No microphone could be opened. Type your question instead.");
});
