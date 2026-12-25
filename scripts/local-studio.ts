import { createServer } from "node:http";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { Sarvam } from "../src/sarvam.ts";
import { createLocalOperator } from "../src/local-operator.ts";
import {createLabJson} from "../src/labs/transport.ts";
import {createLabsOperator} from "../src/labs/operator.ts";
import {createVoiceCheckin,voiceCheckinConfig} from "../src/labs/voice-checkin-address.ts";

const port=Number(process.env.SKILL_COMPILER_LOCAL_PORT??4173);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error("Use a valid local port from 1024 to 65535.");
const origin="http://127.0.0.1:"+port;
const dir=resolve("out");
if(!existsSync(resolve(dir,"index.html")))throw new Error("Run npm run build first (without a Pages base path).");
const key=process.env.SARVAM_API_KEY;
// Optional: an existing Sarvam Voice Agent for the Learn check-in. It has its own key, separate from SARVAM_API_KEY.
const voiceConfig=voiceCheckinConfig(process.env);
const voice=voiceConfig?createVoiceCheckin(voiceConfig):undefined;
const server=createServer(createLocalOperator({origin,staticDir:dir,provider:key?.trim()?new Sarvam(key):undefined,labs:key?.trim()?createLabsOperator(createLabJson(key)):undefined,voice}));
server.requestTimeout=60_000;
server.headersTimeout=10_000;
server.listen(port,"127.0.0.1",()=>console.log("Skill Compiler local studio: "+origin+" (local-only; "+(key?.trim()?"Sarvam ready":"offline practice")+(voice?"; voice check-in ready":"")+")"));
