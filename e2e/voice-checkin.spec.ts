import {test,expect,type Page,type WebSocketRoute} from "@playwright/test";
import {Buffer} from "node:buffer";

// A fake microphone for this file only. No test here reaches a voice provider: the mock operator hands out an
// address that cannot resolve, and the tests play the session themselves over a routed WebSocket.
test.use({launchOptions:{
  ...(process.env.PLAYWRIGHT_CHROMIUM_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH}:{}),
  args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"],
}});

const local="http://127.0.0.1:4174/";
const consentText=/I agree to send my voice to Sarvam, where it is cloud-processed, for this one check-in of at most 90 seconds/;
const learnerWords="I cannot tell which flap goes under.";

/** Repair, review and release the synthetic lesson, then open its second step in Learn. */
async function openLearn(page:Page,url:string){
  await page.goto(url);
  await page.getByRole("button",{name:/02 Debug/}).click();
  await page.getByTestId("use-example").click();
  await page.getByTestId("save-cue").click();
  await page.getByTestId("review-source").click();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  await page.getByRole("button",{name:"Open v1 in Learn"}).click();
  await expect(page.getByText("Release v1 · English")).toBeVisible();
  await page.getByRole("button",{name:"Next step"}).click();
  await expect(page.getByRole("heading",{name:"Fold",exact:true})).toBeVisible();
}
/** Requests for a session address, and whether any script the page loaded is the voice SDK. */
function watch(page:Page){
  const addresses:string[]=[], scripts:Promise<string>[]=[];
  page.on("request",request=>{if(new URL(request.url()).pathname.startsWith("/api/operator/voice/"))addresses.push(request.url());});
  page.on("response",response=>{if(response.url().endsWith(".js"))scripts.push(response.text().catch(()=>""));});
  return {addresses,sdkLoaded:async()=>(await Promise.all(scripts)).some(text=>text.includes("apps.sarvam.ai/api/app-runtime"))};
}
async function consentAndStart(page:Page){
  await page.getByRole("button",{name:"Talk it through"}).click();
  await page.getByLabel(consentText).check();
  await page.getByRole("button",{name:"Start voice check-in"}).click();
}
const send=(socket:WebSocketRoute,message:object)=>socket.send(JSON.stringify(message));
/** A scripted session: the agent connects as soon as the SDK starts the interaction. */
async function playSession(page:Page){
  let connected!:(socket:WebSocketRoute)=>void, heard!:()=>void, closed!:()=>void;
  const session={
    url:"",
    socket:new Promise<WebSocketRoute>(resolve=>{connected=resolve;}),
    /** Resolves when microphone audio reaches the socket: the SDK's audio worklet loaded and is capturing. */
    microphone:new Promise<void>(resolve=>{heard=resolve;}),
    closed:new Promise<void>(resolve=>{closed=resolve;}),
  };
  await page.routeWebSocket(/voice-mock\.invalid/,socket=>{
    session.url=socket.url();
    socket.onClose(()=>closed());
    socket.onMessage(message=>{
      const {type}=JSON.parse(String(message)) as {type:string};
      if(type==="client.action.interaction_start"){
        send(socket,{type:"server.action.interaction_connected",origin:"server",interaction_id:"mock-interaction"});
        connected(socket);
      }
      if(type==="client.media.audio_chunk")heard();
    });
  });
  return session;
}
/** Half a second of a 440 Hz tone as 16 kHz 16-bit PCM, so the SDK hears speech rather than silence. */
function tone(){
  const pcm=Buffer.alloc(16000);
  for(let i=0;i<8000;i++)pcm.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/16000)*12000),i*2);
  return pcm.toString("base64");
}

test("on the static demo the voice check-in is a quiet line and the voice SDK is never loaded",async({page})=>{
  const seen=watch(page);
  await openLearn(page,"/");
  await expect(page.getByText("Voice check-in runs only on the private local operator")).toBeVisible();
  await expect(page.getByRole("button",{name:"Talk it through"})).toHaveCount(0);
  await expect(page.getByLabel(consentText)).toHaveCount(0);
  // The typed path is untouched.
  await page.getByTestId("stuck-note").fill("Which corner first?");
  await page.getByRole("button",{name:"Send to teacher"}).click();
  await expect(page.getByText("Question saved against release v1.",{exact:true})).toBeVisible();
  expect(seen.addresses).toEqual([]);
  expect(await seen.sdkLoaded()).toBe(false);
});

for(const [reported,line] of [["refused","Not available on the shared demo: no known price"],["not_configured","Private operator has no voice agent configured"]] as const){
  test("an operator that reports the voice check-in as "+reported+" shows why and offers no control",async({page})=>{
    const seen=watch(page);
    await page.route("**/api/operator/status",async route=>{
      const response=await route.fetch();
      await route.fulfill({response,json:{...await response.json(),voiceCheckin:reported}});
    });
    await openLearn(page,local);
    await expect(page.locator(".talk-off")).toHaveText("Talk it through "+line);
    await expect(page.getByRole("button",{name:"Talk it through"})).toHaveCount(0);
    await expect(page.getByTestId("stuck-note")).toBeEditable();
    expect(seen.addresses).toEqual([]);
    expect(await seen.sdkLoaded()).toBe(false);
  });
}

test("a voice check-in asks for consent before any session address or SDK download",async({page})=>{
  const seen=watch(page);
  await openLearn(page,local);
  await page.getByRole("button",{name:"Talk it through"}).click();
  const consent=page.getByLabel(consentText), start=page.getByRole("button",{name:"Start voice check-in"});
  await expect(consent).toBeFocused();
  await expect(consent).not.toBeChecked();
  await expect(start).toBeDisabled();
  await consent.check();
  await expect(start).toBeEnabled();
  // Closing the step and opening it again asks again.
  await page.getByRole("button",{name:"Talk it through"}).click();
  await expect(consent).toHaveCount(0);
  await page.getByRole("button",{name:"Talk it through"}).click();
  await expect(consent).not.toBeChecked();
  await expect(start).toBeDisabled();
  expect(seen.addresses).toEqual([]);
  expect(await seen.sdkLoaded()).toBe(false);
});

test("a refused session address shows the operator's reason and leaves the typed question usable",async({page})=>{
  await page.route("**/api/operator/voice/**",route=>route.fulfill({status:429,contentType:"application/json",headers:{"X-Retry-After":"12"},body:JSON.stringify({error:"Wait before starting another voice check-in."})}));
  let opened=false;
  await page.routeWebSocket(/.*/,()=>{opened=true;});
  await openLearn(page,local);
  await consentAndStart(page);
  await expect(page.getByText("Wait before starting another voice check-in.",{exact:true})).toBeVisible();
  await expect(page.locator(".rail .agent-state")).toContainText("Needs attention");
  await expect(page.locator(".rail .agent-state")).toContainText("Ready");
  await expect(page.getByRole("button",{name:"Talk it through"})).toBeEnabled();
  await expect(page.getByRole("button",{name:"End check-in"})).toHaveCount(0);
  expect(opened).toBe(false);
  await page.getByTestId("stuck-note").fill("Which corner first?");
  await page.getByRole("button",{name:"Send to teacher"}).click();
  await expect(page.getByText("Question saved against release v1.",{exact:true})).toBeVisible();
});

test("a refused microphone asks for no session address",async({page})=>{
  const seen=watch(page);
  await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException("denied","NotAllowedError"));});
  await openLearn(page,local);
  await consentAndStart(page);
  await expect(page.getByText("Microphone permission was refused. Type your question instead.",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Talk it through"})).toBeEnabled();
  expect(seen.addresses).toEqual([]);
});

test("a voice check-in runs live, offers only the learner's words, and sends nothing until the learner does",async({page})=>{
  const seen=watch(page), violations:string[]=[];
  page.on("console",message=>{if(/Content Security Policy/i.test(message.text()))violations.push(message.text());});
  const session=await playSession(page);
  await openLearn(page,local);
  await consentAndStart(page);
  const socket=await session.socket;
  // The address request carried the consent header and no key, and the SDK arrived only now.
  expect(seen.addresses).toHaveLength(1);
  expect(await seen.sdkLoaded()).toBe(true);
  expect(session.url).toContain("voice-mock.invalid/session?signature=test");
  const state=page.locator(".talk-state"), agent=page.locator(".rail .agent-state");
  await expect(state).toHaveText("Listening");
  await expect(agent).toContainText("Listening");
  await expect(page.getByRole("timer")).toHaveText(/^1:[0-2]\d$/);
  await expect(page.getByRole("button",{name:"End check-in"})).toBeFocused();
  // Real microphone frames reach the socket, so the audio worklet loaded under the operator's page policy.
  await session.microphone;
  expect(violations).toEqual([]);
  // The agent speaks, then listens again.
  send(socket,{type:"server.media.audio_chunk",origin:"server",audio_base64:tone(),status:"pending",sample_rate:16000});
  await expect(state).toHaveText("Agent speaking");
  await expect(agent).toContainText("Speaking");
  send(socket,{type:"server.event.transcription",origin:"server",role:"bot",content:"Which part of this step is unclear?"});
  send(socket,{type:"server.media.audio_chunk",origin:"server",audio_base64:"",status:"completed"});
  await expect(state).toHaveText("Listening");
  send(socket,{type:"server.event.transcription",origin:"server",role:"user",content:learnerWords});
  const transcript=page.getByRole("list",{name:"Check-in transcript"});
  await expect(transcript.getByRole("listitem")).toHaveCount(2);
  await expect(transcript.getByRole("listitem").first()).toContainText("Voice agent");
  await expect(transcript.getByRole("listitem").last()).toContainText("You");
  await expect(transcript).toHaveAttribute("aria-live","polite");
  send(socket,{type:"server.event.transcription",origin:"server",role:"bot",content:"Thank you. I will pass that on."});
  // The agent ends the session; the screen closes the socket and offers the learner's words only.
  send(socket,{type:"server.action.interaction_end",origin:"server"});
  await session.closed;
  const words=page.getByTestId("voice-words");
  await expect(words).toHaveValue(learnerWords);
  await expect(words).toBeFocused();
  await expect(agent).toContainText("Ready");
  await expect(page.getByTestId("stuck-note")).toHaveValue("");
  await words.fill("I cannot tell which flap goes under the other.");
  await page.getByRole("button",{name:"Use as my question"}).click();
  const note=page.getByTestId("stuck-note");
  await expect(note).toHaveValue("I cannot tell which flap goes under the other.");
  await expect(note).toBeFocused();
  await expect(words).toHaveCount(0);
  // Still nothing sent: the report exists only after the learner presses the existing button.
  await expect(page.getByText("Question saved against release v1.",{exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"Send to teacher"}).click();
  await expect(page.getByText("Question saved against release v1.",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Inspect this step in Debug"}).click();
  const report=page.locator(".reports li");
  await expect(report).toHaveCount(1);
  await expect(report).toContainText("v1 · Fold");
  await expect(report).toContainText("I cannot tell which flap goes under the other.");
  await expect(report).not.toContainText("Thank you");
  expect(seen.addresses).toHaveLength(1);
});

test("leaving the step ends a live check-in, and discarding keeps nothing",async({page})=>{
  const session=await playSession(page);
  await openLearn(page,local);
  await consentAndStart(page);
  const socket=await session.socket;
  await expect(page.locator(".talk-state")).toHaveText("Listening");
  await page.getByRole("button",{name:"Next step"}).click();
  await session.closed;
  await expect(page.getByRole("heading",{name:"Tuck",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"End check-in"})).toHaveCount(0);
  await expect(page.locator(".rail .agent-state")).toContainText("Ready");
  await expect(page.getByRole("button",{name:"Talk it through"})).toBeVisible();
  void socket;
  // A second session on the new step: the learner ends it and discards what was captured.
  const second=await playSession(page);
  await consentAndStart(page);
  const next=await second.socket;
  send(next,{type:"server.event.transcription",origin:"server",role:"user",content:learnerWords});
  await expect(page.getByRole("list",{name:"Check-in transcript"}).getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button",{name:"End check-in"}).click();
  await second.closed;
  await expect(page.getByTestId("voice-words")).toHaveValue(learnerWords);
  await page.getByRole("button",{name:"Discard"}).click();
  await expect(page.getByTestId("voice-words")).toHaveCount(0);
  await expect(page.getByTestId("stuck-note")).toHaveValue("");
  await expect(page.getByRole("button",{name:"Talk it through"})).toBeFocused();
});

test("the screen ends a check-in at 90 seconds, and a silent one captures nothing",async({page})=>{
  await page.clock.install();
  const session=await playSession(page);
  await openLearn(page,local);
  await consentAndStart(page);
  await session.socket;
  await expect(page.locator(".talk-state")).toHaveText("Listening");
  await page.clock.fastForward(89_000);
  await expect(page.getByRole("timer")).toHaveText(/^0:0\d$/);
  await expect(page.getByRole("button",{name:"End check-in"})).toBeVisible();
  await page.clock.fastForward(2_000);
  await session.closed;
  await expect(page.getByText("Nothing was captured. Type your question instead.",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"End check-in"})).toHaveCount(0);
  await expect(page.getByTestId("voice-words")).toHaveCount(0);
});
