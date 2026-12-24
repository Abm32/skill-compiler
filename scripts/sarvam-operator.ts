import { readFile, writeFile, stat } from "node:fs/promises";
import { OperatorError, Sarvam, maxClipBytes, maxTranscriptChars } from "../src/sarvam.ts";

const usage = "Usage: npm run sarvam:operator -- compile --consent source.txt ml-IN en-IN draft.json OR compile-wav --consent source.wav ml-IN en-IN draft.json OR speak --consent release.json step-id output.wav";
async function readBounded(path: string,limit:number) {
  const details=await stat(path);
  if(!details.isFile()||details.size>limit) throw new OperatorError("Input exceeds the allowed limit or is not a file.");
  return readFile(path);
}

async function main() {
  const [action,consent,input,...args]=process.argv.slice(2);
  if(consent!=="--consent"||!input) throw new OperatorError(usage);
  const key=process.env.SARVAM_API_KEY;
  if(!key) throw new OperatorError("Configure SARVAM_API_KEY in this operator environment. Never paste it into the web app.");
  const sarvam=new Sarvam(key);
  if(action==="speak") {
    const [nodeId,output]=args;
    if(args.length!==2||!nodeId||!output)throw new OperatorError(usage);
    const release=JSON.parse((await readBounded(input,4_000_000)).toString("utf8"));
    const wav=await sarvam.speak(release,nodeId);
    await writeFile(output,wav,{flag:"wx"});
    console.log("Saved local speech output.");
  } else if(action==="compile"||action==="compile-wav") {
    const [sourceLanguage,targetLanguage,output]=args;
    if(args.length!==3||!sourceLanguage||!targetLanguage||!output)throw new OperatorError(usage);
    const source=action==="compile"?{transcript:(await readBounded(input,maxTranscriptChars*4)).toString("utf8")}:{clip:new Uint8Array(await readBounded(input,maxClipBytes))};
    const result=await sarvam.draft({...source,sourceLanguage,targetLanguage});
    await writeFile(output,JSON.stringify(result,null,2),{encoding:"utf8",flag:"wx"});
    console.log("Saved proposed draft. Import it into the studio and complete human review.");
  } else {throw new OperatorError(usage);}
}
main().catch(error=>{
  console.error(error instanceof OperatorError?error.message:"Operator failed. Check input and output paths; existing files are not overwritten.");
  process.exitCode=1;
});
