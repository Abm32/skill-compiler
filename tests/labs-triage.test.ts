import assert from "node:assert/strict";
import { test } from "node:test";
import { paperParcelDraft } from "../src/fixture.ts";
import { triage, type TriageInput } from "../src/labs/triage.ts";
import type { LabRequest } from "../src/labs/contracts.ts";
const input = (): TriageInput => ({graph:paperParcelDraft(),nodeId:"tuck",message:"Which edge goes under which?"});
const distribution={ambiguity:0.94,materials:0.03,translation:0.02,unclear:0.01};
const envelope = (choice="ambiguity", probabilities:Record<string,number>=distribution, confidence=0.7) => ({
  model:"sarvam-prism",answers:{route:{type:"choice",choice,confidence,probabilities}},
  usage:{input_tokens:120,output_tokens:0},metadata:"hidden provider field",
});

test("Prism ranks a pinned learner report without editing or disclosing unrelated source", async () => {
  const data=input();const before=structuredClone(data);let sent:LabRequest | undefined;
  const result=await triage(async req=>{sent=req;return envelope();},data);
  assert.deepEqual(data,before);
  assert.deepEqual(result,{model:"sarvam-prism",disposition:"suggestion",route:"ambiguity",probability:0.94,usage:{inputTokens:120,outputTokens:0}});
  assert.equal(sent!.path,"/v2/systemone");assert.equal(sent!.method,"POST");
  const body=sent!.body as {model:string;state:Record<string,string>;questions:{route:{type:string;criteria:Record<string,string>}}};
  assert.equal(body.model,"sarvam-prism");assert.deepEqual(Object.keys(body).sort(),["model","questions","state"]);
  assert.equal(body.questions.route.type,"choice");assert.deepEqual(Object.keys(body.questions.route.criteria).sort(),["ambiguity","materials","translation","unclear"]);
  assert.ok(JSON.stringify(body.state).includes(data.message));
  assert.ok(!JSON.stringify(body.state).includes(data.graph.segments.at(-1)!.text));
  assert.ok(!JSON.stringify(result).includes("hidden provider field"));
});

test("Prism: uncertainty uses the winning option probability, not its rescaled confidence", async () => {
  const near={ambiguity:0.55,materials:0.20,translation:0.15,unclear:0.10};
  const out=await triage(async()=>envelope("ambiguity",near,0.99),input());
  assert.equal(out.disposition,"manual");assert.equal(out.route,null);assert.equal(out.probability,0.55);
  const unclear=await triage(async()=>envelope("unclear",{ambiguity:0.01,materials:0.01,translation:0.01,unclear:0.97},0.99),input());
  assert.equal(unclear.route,null);assert.equal(unclear.disposition,"manual");
  for (const label of ["materials","translation"] as const) {
    const p={ambiguity:.02,materials:.02,translation:.02,unclear:.02};p[label]=.94;
    assert.equal((await triage(async()=>envelope(label,p),input())).route,label);
  }
});

test("Prism: malformed output, bad probability distributions and unknown labels fail closed",async()=>{
  const good=envelope();
  for(const raw of [
    {...good,model:"glm5.3-flash"}, {...good,answers:{}}, envelope("different"), envelope("materials"),
    envelope("ambiguity",{...distribution,translation:-0.5}),envelope("ambiguity",{...distribution,unclear:NaN}),
    envelope("ambiguity",{...distribution,other:0}),envelope("ambiguity",{ambiguity:1}),
    envelope("ambiguity",{...distribution,materials:0.5}),envelope("ambiguity",distribution,1.1),
    {...good,usage:{input_tokens:4,output_tokens:2}},
  ]) await assert.rejects(triage(async()=>raw,input()));
  await assert.rejects(triage(async()=>{throw new Error("do-not-echo provider credential");},input()),
    (e:Error)=>!e.message.includes("do-not-echo"));
});

test("Prism: invalid or oversize input never leaves the app",async()=>{
  let calls=0;const send=async()=>{calls++;return envelope();};
  const bad=input();bad.graph.edges[0]!.to="missing";
  for(const data of [bad,{...input(),nodeId:"missing"},{...input(),message:" "},{...input(),message:"x".repeat(501)},
    {...input(), extra:"private"} as TriageInput])await assert.rejects(triage(send,data));
  assert.equal(calls,0);
});

test("Prism: explicit review threshold, a missing usage field, and no credential-bearing report by accident",async()=>{
  const below={ambiguity:0.89,materials:0.06,translation:0.04,unclear:0.01};
  assert.equal((await triage(async()=>envelope("ambiguity",below,1),input())).disposition,"manual");
  const at={ambiguity:0.9,materials:0.05,translation:0.04,unclear:0.01};
  const {answers,model}=envelope("ambiguity",at,0);
  const noBill=await triage(async()=>({model,answers}),input());
  assert.equal(noBill.disposition,"suggestion");assert.ok(!Object.hasOwn(noBill,"usage"));
  let calls=0;
  await assert.rejects(triage(async()=>{calls++;return envelope();},{...input(),message:"api_key=secret_value_for_test_only"}),
    (e:Error)=>!e.message.includes("secret_value_for_test_only"));
  const large=input();const step=large.graph.nodes.find(n=>n.id===large.nodeId)!;
  step.instruction="x".repeat(2_000);step.translation="b".repeat(2_000);step.cue="c".repeat(2_000);
  step.cueAnchor={...step.anchor};large.message="m".repeat(500);
  await assert.rejects(triage(async()=>{calls++;return envelope();},large));
  assert.equal(calls,0);
});
