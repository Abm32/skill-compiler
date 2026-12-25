import assert from "node:assert/strict";
import {test} from "node:test";
import {createServer, type RequestListener} from "node:http";
import {once} from "node:events";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {paperParcelDraft} from "../src/fixture.ts";
import {createLocalOperator} from "../src/local-operator.ts";
import {createLabJson} from "../src/labs/transport.ts";
import {createLabsOperator} from "../src/labs/operator.ts";

test("lab transport permits only documented endpoints, keeps credentials server-side and bounds response",async()=>{
  let calls=0;
  const client=createLabJson("test-only",async(url,options)=>{
    calls++;
    assert.equal(url,"https://api.sarvam.ai/v2/systemone");
    assert.equal(new Headers(options?.headers).get("api-subscription-key"),"test-only");
    assert.equal(options?.redirect,"error");
    return Response.json({value:"result"});
  });
  await assert.rejects(client({path:"https://example.com"}),/Unsupported/);
  await assert.rejects(client({path:"/dubbing/jobs/demo/secret"}),/Unsupported/);
  assert.equal(calls,0);
  assert.deepEqual(await client({path:"/v2/systemone",body:{state:"synthetic"}}),{value:"result"});
  await assert.rejects(client({path:"/v2/systemone",maxResponseBytes:3}),/exceeded/);
  assert.equal(calls,2);
  const denied=createLabJson("test-only",async()=>new Response("private provider text",{status:402}));
  await assert.rejects(denied({path:"/v2/systemone"}),{message:"Sarvam returned HTTP 402."});
});

test("lab dispatch requires consent and exact bounded schema, never forwards arbitrary job IDs",async()=>{
  let calls=0;
  const lab=createLabsOperator(async()=>{calls++;throw new Error("private input");});
  await assert.rejects(lab({kind:"rehearse",consent:false,graph:paperParcelDraft(),nodeId:"tuck"}),/Consent/);
  await assert.rejects(lab({kind:"dubbing-output",consent:true,jobId:"other-account"}),/Consent/);
  await assert.rejects(lab({kind:"dubbing-output",consent:true}),/No dubbing job/);
  await assert.rejects(lab({kind:"document",consent:true,syntheticCard:false,language:"en-IN",imageBase64:"AAAA"}),/Consent/);
  assert.equal(calls,0);
  await assert.rejects(lab({kind:"rehearse",consent:true,graph:paperParcelDraft(),nodeId:"tuck"}),/Lab could not complete/);
  assert.equal(calls,1);
});

test("private loopback lab API is cookie/origin/consent gated, no key or external destination",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"skill-lab-test-"));
  await writeFile(join(dir,"index.html"),"<h1>studio</h1>");
  await writeFile(join(dir,"labs.html"),"<h1>labs</h1>");
  let handler:RequestListener=(_req,res)=>{res.end();};
  const server=createServer((req,res)=>handler(req,res));
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const address=server.address();assert.ok(address&&typeof address!=="string");
  const origin="http://127.0.0.1:"+address.port;
  let calls=0;
  handler=createLocalOperator({origin,staticDir:dir,cooldownMs:0,maxCalls:1,labs:async()=>{calls++;return {questions:[]};}});
  try{
    const root=await fetch(origin+"/labs.html");
    assert.equal(root.status,200);
    const cookie=root.headers.get("set-cookie")!.split(";")[0]!;
    assert.match(root.headers.get("set-cookie")!,/HttpOnly/);
    assert.equal((await fetch(origin+"/api/operator/lab-status")).status,403);
    const status=await fetch(origin+"/api/operator/lab-status",{headers:{cookie}});
    assert.deepEqual(await status.json(),{available:true,configured:true,remaining:1,teacherQa:"not_configured",voiceCheckin:"not_configured"});
    const post=(body:unknown,headers:Record<string,string>={})=>fetch(origin+"/api/operator/lab",{method:"POST",headers:{"content-type":"application/json",cookie,origin,...headers},body:JSON.stringify(body)});
    assert.equal((await post({consent:true},{origin:"https://evil.example"})).status,403);
    assert.equal((await post({consent:true},{cookie:""})).status,403);
    assert.equal((await post({consent:false})).status,400);
    assert.equal(calls,0);
    const result=await post({consent:true,kind:"rehearse"});
    assert.equal(result.status,200);assert.deepEqual(await result.json(),{questions:[]});assert.equal(calls,1);
    assert.equal((await post({consent:true,kind:"rehearse"})).status,429);
    assert.equal(calls,1);
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(dir,{recursive:true,force:true});}
});
