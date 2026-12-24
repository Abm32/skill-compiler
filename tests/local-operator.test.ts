import assert from "node:assert/strict";
import { createServer, request, type RequestListener } from "node:http";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { test } from "node:test";
import { createLocalOperator, type LocalProvider } from "../src/local-operator.ts";
import { paperParcelDraft } from "../src/fixture.ts";
import { Buffer } from "node:buffer";

const sample={consent:true,transcript:"Fold the paper.",sourceLanguage:"en-IN",targetLanguage:"en-IN"};
async function withServer(fn:(context:{base:string;cookie:string;calls:()=>number})=>Promise<void>, options?:{provider?:boolean;maxCalls?:number}){
  const dir=await mkdtemp(join(tmpdir(),"skill-operator-test-"));
  await writeFile(join(dir,"index.html"),"<h1>Local skill studio</h1>");
  let handler:RequestListener=(_q,res)=>{res.statusCode=503;res.end();};
  let count=0;
  const provider:LocalProvider={draft:async()=>{count++;return {schemaVersion:1,graph:paperParcelDraft()};},speak:async()=>{count++;return Buffer.from("mock-audio");}};
  const server=createServer((req,res)=>handler(req,res));
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const address=server.address();assert.ok(address&&typeof address!=="string");
  const base="http://127.0.0.1:"+address.port;
  handler=createLocalOperator({origin:base,staticDir:dir,provider:options?.provider===false?undefined:provider,maxCalls:options?.maxCalls??12,cooldownMs:0});
  try{
    const res=await fetch(base+"/");assert.equal(res.status,200);
    const setCookie=res.headers.get("set-cookie")!;
    assert.match(setCookie,/HttpOnly/);assert.match(setCookie,/SameSite=Strict/);
    const cookie=setCookie.split(";")[0]!;
    await fn({base,cookie,calls:()=>count});
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(dir,{recursive:true,force:true});}
}
function post(base:string,cookie:string,input:unknown,path="compile",headers:Record<string,string>={}){
  return fetch(base+"/api/operator/"+path,{method:"POST",headers:{"content-type":"application/json",origin:base,cookie,...headers},body:JSON.stringify(input)});
}
test("local session status never returns a key; authenticated consented draft returns graph",async()=>{
  await withServer(async({base,cookie,calls})=>{
    const denied=await fetch(base+"/api/operator/status");assert.equal(denied.status,403);
    const status=await fetch(base+"/api/operator/status",{headers:{cookie}});
    assert.deepEqual(await status.json(),{available:true,configured:true,remaining:12});
    const res=await post(base,cookie,sample);assert.equal(res.status,200);
    const draft=await res.json();assert.equal(draft.schemaVersion,1);assert.equal("review" in draft,false);
    assert.equal(calls(),1);
  });
});
test("cross-origin and cookie-less requests, missing consent and unknown operations never call provider",async()=>{
  await withServer(async({base,cookie,calls})=>{
    assert.equal((await post(base,cookie,sample,"compile",{origin:"https://untrusted.example"})).status,403);
    assert.equal((await post(base,"",sample)).status,403);
    assert.equal((await post(base,cookie,{...sample,consent:false})).status,400);
    assert.equal((await post(base,cookie,{...sample,secret:"not-allowed"})).status,400);
    assert.equal((await post(base,cookie,sample,"other")).status,404);
    assert.equal(calls(),0);
  });
});
test("bounded provider budget blocks extra requests; offline mode fails without calling providers",async()=>{
  await withServer(async({base,cookie,calls})=>{
    assert.equal((await post(base,cookie,sample)).status,200);
    assert.equal((await post(base,cookie,sample)).status,429);
    assert.equal(calls(),1);
  },{maxCalls:1});
  await withServer(async({base,cookie,calls})=>{
    const status=await fetch(base+"/api/operator/status",{headers:{cookie}});
    assert.equal((await status.json()).configured,false);
    assert.equal((await post(base,cookie,sample)).status,503);
    assert.equal(calls(),0);
  },{provider:false});
});
test("operator is bound to explicit loopback and rejects non-app routes and oversized source",async()=>{
  assert.throws(()=>createLocalOperator({origin:"http://0.0.0.0:4173",staticDir:"."}),/loopback/);
  await withServer(async({base,cookie,calls})=>{
    assert.equal((await fetch(base+"/.env")).status,404);
    assert.equal((await fetch(base+"/api/operator/unknown")).status,404);
    assert.equal((await post(base,cookie,{...sample,transcript:"x".repeat(4001)})).status,400);
    assert.equal(calls(),0);
  });
});
test("speech endpoint requires consent and returns only audio bytes",async()=>{
  await withServer(async({base,cookie,calls})=>{
    assert.equal((await post(base,cookie,{consent:false,release:{},nodeId:"tuck"},"speak")).status,400);
    assert.equal((await post(base,cookie,{consent:true,release:{},nodeId:"tuck"},"speak",{origin:"https://evil.example"})).status,403);
    const res=await post(base,cookie,{consent:true,release:{},nodeId:"tuck"},"speak");
    assert.equal(res.status,200);assert.equal(res.headers.get("content-type"),"audio/wav");
    assert.equal(await res.text(),"mock-audio");assert.equal(calls(),1);
  });
});
test("different Host and foreign fetch-site headers are denied; request byte cap rejects before provider",async()=>{
  await withServer(async({base,cookie,calls})=>{
    const rawPost = (headers:Record<string,string>) => new Promise<number>((resolve,reject)=>{
      const raw=JSON.stringify(sample);
      const req=request(base+"/api/operator/compile",{method:"POST",headers:{"content-type":"application/json","content-length":Buffer.byteLength(raw),origin:base,cookie,...headers}},res=>{res.resume();resolve(res.statusCode??0);});
      req.on("error",reject);req.end(raw);
    });
    assert.equal(await rawPost({host:"untrusted.example:4173"}),403);
    assert.equal(await rawPost({"sec-fetch-site":"cross-site"}),403);
    const large={...sample,transcript:"x".repeat(1_600_001)};
    assert.equal((await post(base,cookie,large)).status,413);
    assert.equal(calls(),0);
  });
});
