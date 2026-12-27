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
const agentQuestion="Which part of this step is unclear?", agentThanks="Thank you. I will pass that on.";
const addressHost="voice-mock.invalid";

/** Repair, review and release the synthetic lesson, then open its second step in Learn. */
async function openLearn(page:Page,url:string){
  await page.goto(url);
  await page.getByRole("button",{name:/2 Check/}).click();
  await page.getByTestId("use-example").click();
  await page.getByTestId("save-cue").click();
  await page.getByTestId("review-source").click();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  await page.getByRole("button",{name:"Open the lesson"}).click();
  await expect(page.getByText("Version 1 · English")).toBeVisible();
  await page.getByRole("button",{name:"Next step"}).click();
  await expect(page.getByRole("heading",{name:"Step 2 of 6"})).toBeVisible();
}
/** Requests for a session address, and whether any script the page loaded is the voice SDK. */
function watch(page:Page){
  const addresses:string[]=[], scripts:Promise<string>[]=[];
  page.on("request",request=>{if(new URL(request.url()).pathname.startsWith("/api/operator/voice/"))addresses.push(request.url());});
  page.on("response",response=>{if(response.url().endsWith(".js"))scripts.push(response.text().catch(()=>""));});
  return {addresses,sdkLoaded:async()=>(await Promise.all(scripts)).some(text=>text.includes("apps.sarvam.ai/api/app-runtime"))};
}
/** Everything the page writes to the console, and every uncaught error, as text. */
function consoleOf(page:Page){
  const lines:string[]=[];
  page.on("console",message=>lines.push(message.text()+" "+message.location().url));
  page.on("pageerror",error=>lines.push(String(error.stack??error)));
  return lines;
}
/** The console must never show where a session lives or what was said in it. */
function expectNothingPrivate(lines:string[]){
  for(const secret of [addressHost,"signature=test",learnerWords,agentQuestion,agentThanks,"flap goes under","Thank you"]) {
    expect(lines.filter(line=>line.includes(secret)),"console lines containing "+JSON.stringify(secret)).toEqual([]);
  }
}
/** Records every microphone request the page makes, so a test can tell whether all of them were released. */
type Microphone={pending:number;tracks:MediaStreamTrack[]};
async function trackMicrophone(page:Page){
  await page.addInitScript(()=>{
    const microphone:Microphone={pending:0,tracks:[]}, real=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    Object.assign(window,{microphone});
    navigator.mediaDevices.getUserMedia=async constraints=>{
      microphone.pending++;
      try{const stream=await real(constraints);microphone.tracks.push(...stream.getTracks());return stream;}
      finally{microphone.pending--;}
    };
  });
}
/**
 * No microphone request is outstanding and every track handed out has been stopped. Checked twice, half a
 * second apart, because the SDK can still be opening the microphone when a session is told to stop.
 */
async function expectMicrophoneReleased(page:Page){
  const state=()=>page.evaluate(()=>{
    const {pending,tracks}=(window as unknown as {microphone:Microphone}).microphone;
    return {pending,opened:tracks.length>0,live:tracks.filter(track=>track.readyState!=="ended").length};
  });
  await expect.poll(state).toEqual({pending:0,opened:true,live:0});
  await page.waitForTimeout(500);
  expect(await state()).toEqual({pending:0,opened:true,live:0});
}
/** Back to the ready control, with no session on screen. */
async function expectIdle(page:Page){
  await expect(page.getByRole("button",{name:"End check-in"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Talk it through"})).toBeEnabled();
  await expect(page.locator(".rail .agent-state")).toContainText("Ready");
}
async function consentAndStart(page:Page){
  await page.getByRole("button",{name:"Talk it through"}).click();
  await page.getByLabel(consentText).check();
  await page.getByRole("button",{name:"Start voice check-in"}).click();
}
/** A server message in the shape the service sends: timestamp, origin, type, then its own fields. */
const send=(socket:WebSocketRoute,type:string,fields:object={})=>socket.send(JSON.stringify({timestamp:Date.now()/1000,origin:"server",type,...fields}));
const says=(socket:WebSocketRoute,role:"bot"|"user",content:string)=>send(socket,"server.event.transcription",{role,content});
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
        send(socket,"server.action.interaction_connected",{interaction_id:"mock-interaction"});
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

test("on the static demo the voice check-in is not shown and the voice SDK is never loaded",async({page})=>{
  const seen=watch(page);
  await openLearn(page,"/");
  await expect(page.locator(".talk-off")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Talk it through"})).toHaveCount(0);
  await expect(page.getByLabel(consentText)).toHaveCount(0);
  // The typed path is untouched.
  await page.getByTestId("stuck-note").fill("Which corner first?");
  await page.getByRole("button",{name:"Send to teacher"}).click();
  await expect(page.getByText("Question sent. The teacher sees it on this step of version 1.",{exact:true})).toBeVisible();
  expect(seen.addresses).toEqual([]);
  expect(await seen.sdkLoaded()).toBe(false);
});

// A learner on the shared site is told nothing about a feature that is not there; someone running the private studio is told why.
for(const [reported,line] of [["refused",""],["not_configured","The private studio has no voice agent set up"]] as const){
  test("an operator that reports the voice check-in as "+reported+" offers no control",async({page})=>{
    const seen=watch(page);
    await page.route("**/api/operator/status",async route=>{
      const response=await route.fetch();
      await route.fulfill({response,json:{...await response.json(),voiceCheckin:reported}});
    });
    await openLearn(page,local);
    if(line)await expect(page.locator(".talk-off")).toHaveText("Talk it through "+line);
    else await expect(page.locator(".talk-off")).toHaveCount(0);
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
  const lines=consoleOf(page);
  await openLearn(page,local);
  await consentAndStart(page);
  await expect(page.getByText("Wait before starting another voice check-in.",{exact:true})).toBeVisible();
  await expect(page.locator(".rail .agent-state")).toContainText("Needs attention");
  await expect(page.locator(".rail .agent-state")).toContainText("Ready");
  await expect(page.getByRole("button",{name:"Talk it through"})).toBeEnabled();
  await expect(page.getByRole("button",{name:"End check-in"})).toHaveCount(0);
  expect(opened).toBe(false);
  expectNothingPrivate(lines);
  await page.getByTestId("stuck-note").fill("Which corner first?");
  await page.getByRole("button",{name:"Send to teacher"}).click();
  await expect(page.getByText("Question sent. The teacher sees it on this step of version 1.",{exact:true})).toBeVisible();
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
  const seen=watch(page), violations:string[]=[], lines=consoleOf(page);
  page.on("console",message=>{if(/Content Security Policy/i.test(message.text()))violations.push(message.text());});
  await trackMicrophone(page);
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
  send(socket,"server.media.audio_chunk",{audio_base64:tone(),status:"pending",sample_rate:16000});
  await expect(state).toHaveText("Agent speaking");
  await expect(agent).toContainText("Speaking");
  says(socket,"bot",agentQuestion);
  send(socket,"server.media.audio_chunk",{audio_base64:"",status:"completed"});
  await expect(state).toHaveText("Listening");
  // The learner starts speaking over the agent: the service says so, then sends what it heard.
  send(socket,"server.media.audio_chunk",{audio_base64:tone(),status:"pending",sample_rate:16000});
  await expect(state).toHaveText("Agent speaking");
  send(socket,"server.event.user_interrupt");
  await expect(state).toHaveText("Listening");
  says(socket,"user",learnerWords);
  const transcript=page.getByRole("list",{name:"Check-in transcript"});
  await expect(transcript.getByRole("listitem")).toHaveCount(2);
  await expect(transcript.getByRole("listitem").first()).toContainText("Voice agent");
  await expect(transcript.getByRole("listitem").last()).toContainText("You");
  await expect(transcript).toHaveAttribute("aria-live","polite");
  says(socket,"bot",agentThanks);
  // The agent ends the session; the screen closes the socket and offers the learner's words only.
  send(socket,"server.action.interaction_end");
  await session.closed;
  await expectMicrophoneReleased(page);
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
  await expect(page.getByText("Question sent. The teacher sees it on this step of version 1.",{exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"Send to teacher"}).click();
  await expect(page.getByText("Question sent. The teacher sees it on this step of version 1.",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"I am the teacher: fix this step"}).click();
  const report=page.locator(".reports li");
  await expect(report).toHaveCount(1);
  await expect(report).toContainText("Version 1 · Step 2");
  await expect(report).toContainText("I cannot tell which flap goes under the other.");
  await expect(report).not.toContainText("Thank you");
  expect(seen.addresses).toHaveLength(1);
  // The SDK printed neither the session address nor a word of the transcript, and nothing else did.
  expect(lines.some(line=>line.includes("[SDK]"))).toBe(true);
  expectNothingPrivate(lines);
});

test("a dropped connection offers the words heard so far and prints none of them",async({page})=>{
  const lines=consoleOf(page);
  await trackMicrophone(page);
  const session=await playSession(page);
  await openLearn(page,local);
  await consentAndStart(page);
  const socket=await session.socket;
  await expect(page.locator(".talk-state")).toHaveText("Listening");
  says(socket,"bot",agentQuestion);
  says(socket,"user",learnerWords);
  await expect(page.getByRole("list",{name:"Check-in transcript"}).getByRole("listitem")).toHaveCount(2);
  // A frame that is not a message, then the service goes away without ending the session.
  socket.send("{");
  await socket.close({code:1011,reason:"mock service failure"});
  await expect(page.getByTestId("voice-words")).toHaveValue(learnerWords);
  await expect(page.locator(".talk-review .field-note")).toContainText("The voice connection dropped.");
  await expect(page.getByRole("button",{name:"End check-in"})).toHaveCount(0);
  await expect(page.locator(".rail .agent-state")).toContainText("Ready");
  await expectMicrophoneReleased(page);
  await expect(page.getByTestId("stuck-note")).toHaveValue("");
  expectNothingPrivate(lines);
});

test("a connection that drops before the agent answers returns to the typed question",async({page})=>{
  const lines=consoleOf(page);
  await trackMicrophone(page);
  await page.routeWebSocket(/voice-mock\.invalid/,socket=>{socket.onMessage(()=>{void socket.close({code:1011});});});
  await openLearn(page,local);
  await consentAndStart(page);
  await expect(page.getByText("The voice check-in could not connect. Type your question instead.",{exact:true})).toBeVisible();
  await expectIdle(page);
  await expectMicrophoneReleased(page);
  expectNothingPrivate(lines);
});

test("hiding the page ends a live check-in and releases the microphone",async({page})=>{
  await trackMicrophone(page);
  const session=await playSession(page);
  await openLearn(page,local);
  await consentAndStart(page);
  await session.socket;
  await expect(page.locator(".talk-state")).toHaveText("Listening");
  await page.evaluate(()=>{window.dispatchEvent(new PageTransitionEvent("pagehide"));});
  await session.closed;
  await expectMicrophoneReleased(page);
  await expectIdle(page);
  await expect(page.getByText("Nothing was captured. Type your question instead.",{exact:true})).toBeVisible();
});

test("clearing the project ends a live check-in and releases the microphone",async({page})=>{
  await trackMicrophone(page);
  const session=await playSession(page);
  await openLearn(page,local);
  await consentAndStart(page);
  const socket=await session.socket;
  says(socket,"user",learnerWords);
  await expect(page.getByRole("list",{name:"Check-in transcript"}).getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button",{name:"Menu"}).click();
  await page.getByRole("button",{name:"Start over"}).click();
  await page.getByRole("button",{name:"Yes, start over"}).click();
  await session.closed;
  await expectMicrophoneReleased(page);
  await expect(page.getByRole("button",{name:"End check-in"})).toHaveCount(0);
  await expect(page.locator(".agent-state").first()).not.toContainText("Listening");
  // Nothing of the session survives the reset: no release, no report, no words waiting.
  await page.getByRole("button",{name:/3 Learn/}).click();
  await expect(page.getByRole("heading",{name:"No lesson is ready yet"})).toBeVisible();
  await expect(page.getByTestId("voice-words")).toHaveCount(0);
});

test("switching release and leaving Learn each end a live check-in",async({page})=>{
  await trackMicrophone(page);
  await openLearn(page,local);
  // Publish a second release, so there is another one to switch to.
  await page.getByRole("button",{name:"I am the teacher: fix this step"}).click();
  await page.getByTestId("learner-cue").fill("The lower flap lies flat over both side folds.");
  await page.getByTestId("save-cue").click();
  await page.getByTestId("review-source").click();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  await page.getByRole("button",{name:"Open the lesson"}).click();
  await expect(page.getByText("Version 2 · English")).toBeVisible();
  const session=await playSession(page);
  await consentAndStart(page);
  await session.socket;
  await expect(page.locator(".talk-state")).toHaveText("Listening");
  await page.locator(".learn-controls select").selectOption("1");
  await session.closed;
  await expect(page.getByText("Version 1 · English")).toBeVisible();
  await expectMicrophoneReleased(page);
  await expectIdle(page);
  // A second session on the older release, ended by leaving Learn.
  const second=await playSession(page);
  await consentAndStart(page);
  await second.socket;
  await expect(page.locator(".talk-state")).toHaveText("Listening");
  await page.getByRole("button",{name:/2 Check/}).click();
  await second.closed;
  await expectMicrophoneReleased(page);
  await expect(page.getByRole("button",{name:"End check-in"})).toHaveCount(0);
  await expect(page.locator(".agent-state").first()).not.toContainText("Listening");
});

test("leaving the step ends a live check-in, and discarding keeps nothing",async({page})=>{
  await trackMicrophone(page);
  const session=await playSession(page);
  await openLearn(page,local);
  await consentAndStart(page);
  const socket=await session.socket;
  await expect(page.locator(".talk-state")).toHaveText("Listening");
  await page.getByRole("button",{name:"Next step"}).click();
  await session.closed;
  await expectMicrophoneReleased(page);
  await expect(page.getByRole("heading",{name:"Step 3 of 6"})).toBeVisible();
  await expect(page.getByRole("button",{name:"End check-in"})).toHaveCount(0);
  await expect(page.locator(".rail .agent-state")).toContainText("Ready");
  await expect(page.getByRole("button",{name:"Talk it through"})).toBeVisible();
  void socket;
  // A second session on the new step: the learner ends it and discards what was captured.
  const second=await playSession(page);
  await consentAndStart(page);
  const next=await second.socket;
  says(next,"user",learnerWords);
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
  await trackMicrophone(page);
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
  await expectMicrophoneReleased(page);
  await expectIdle(page);
  await expect(page.getByText("Nothing was captured. Type your question instead.",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"End check-in"})).toHaveCount(0);
  await expect(page.getByTestId("voice-words")).toHaveCount(0);
});
