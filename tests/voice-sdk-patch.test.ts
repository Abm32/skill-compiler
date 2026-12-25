import assert from "node:assert/strict";
import {test} from "node:test";
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname, join, resolve} from "node:path";
import {marker, patchVoiceSdk, patchedSdkVersion, removedStatements} from "../scripts/patch-voice-sdk.ts";

const installed=resolve("node_modules/@sarvam/voice-agents-sdk");
/** A copy of the installed package with the listed statements put back, as npm delivers it. */
function untouchedCopy() {
  const dir=mkdtempSync(join(tmpdir(),"skill-voice-sdk-"));
  cpSync(join(installed,"package.json"),join(dir,"package.json"));
  for(const file of new Set(removedStatements.map(([file])=>file))) {
    let text=readFileSync(join(installed,file),"utf8");
    for(const [of,prints,statement] of removedStatements) if(of===file) text=text.replaceAll(marker(prints),()=>statement);
    mkdirSync(dirname(join(dir,file)),{recursive:true});
    writeFileSync(join(dir,file),text);
  }
  return dir;
}

test("the installed voice SDK cannot print a session address, a socket or a message body", () => {
  assert.equal(JSON.parse(readFileSync(join(installed,"package.json"),"utf8")).version,patchedSdkVersion);
  for(const file of ["dist/modules/socket-manager.js","dist/utils/message.js"]) {
    const text=readFileSync(join(installed,file),"utf8");
    for(const [,,statement] of removedStatements) assert.ok(!text.includes(statement),file+" still has "+statement);
    // No console call left in these files is handed the address, the socket event or a whole message.
    for(const call of text.match(/console\.\w+\([^;]*\);/g)??[]) assert.doesNotMatch(call,/signedUrl|wsUrl|JSON\.stringify|, message\)|WebSocket error:/,call);
  }
});

test("the voice SDK patch removes each listed statement once, is repeatable, and refuses a package it was not written for", () => {
  const dir=untouchedCopy();
  try {
    const total=removedStatements.reduce((sum,[,,,count])=>sum+count,0);
    assert.equal(total,7);
    assert.equal(patchVoiceSdk(dir),total);
    for(const [file,,statement] of removedStatements) assert.ok(!readFileSync(join(dir,file),"utf8").includes(statement));
    assert.equal(readFileSync(join(dir,"dist/utils/message.js"),"utf8"),readFileSync(join(installed,"dist/utils/message.js"),"utf8"));
    assert.equal(patchVoiceSdk(dir),0);
    // A file where a statement is gone but was not removed by this patch: the SDK changed.
    const path=join(dir,"dist/utils/message.js"), patched=readFileSync(path,"utf8");
    writeFileSync(path,patched.replace(marker("transcript line"),""));
    assert.throws(()=>patchVoiceSdk(dir),/expected 1 of .*Full message.* and found 0/);
    writeFileSync(path,patched);
    // Any other version stops the install until the list has been read against it.
    writeFileSync(join(dir,"package.json"),JSON.stringify({version:"0.0.43"}));
    assert.throws(()=>patchVoiceSdk(dir),/written for @sarvam\/voice-agents-sdk 0\.0\.42 but 0\.0\.43 is installed/);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
