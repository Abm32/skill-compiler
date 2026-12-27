import { test, expect } from "@playwright/test";
import { silentPcmFixture } from "../tests/fixtures/silent-pcm.ts";
import { paperParcelDraft } from "../src/fixture.ts";

test("repair a missing cue, release, report, and publish a revised lesson", async ({page})=>{
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Fold an empty paper parcel",level:1})).toBeVisible();
  await page.getByRole("button",{name:/2 Check/}).click();
  await expect(page.getByTestId("issue-count")).toHaveText("1");
  await expect(page.getByTestId("review-source")).toBeDisabled();
  await expect(page.getByTestId("review-translation")).toBeDisabled();
  // Release checks stay folded while a structural finding blocks review.
  await page.getByRole("heading",{name:"Check both languages"}).click();
  await page.getByText("Read all 6 steps side by side").click();
  await expect(page.getByTestId("review-choices-check")).toContainText("The top point is visible");
  await page.getByText("Read all 6 steps side by side").click();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("use-example").click();
  await page.getByTestId("save-cue").click();
  await expect(page.getByTestId("issue-count")).toHaveText("0");
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("review-source").click();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  await page.getByRole("button",{name:"Open the lesson"}).click();
  await expect(page.getByText("Version 1 · English")).toBeVisible();
  await page.getByRole("button",{name:"Next step"}).click();
  await page.getByRole("button",{name:"Next step"}).click();
  await expect(page.getByRole("heading",{name:"Step 3 of 6"})).toBeVisible();
  await page.getByTestId("stuck-note").fill("Which opening should I use?");
  await page.getByRole("button",{name:"Send to teacher"}).click();
  await page.getByRole("button",{name:"I am the teacher: fix this step"}).click();
  await expect(page.getByText("Which opening should I use?")).toBeVisible();
  await page.getByTestId("source-cue").fill("താഴത്തെ മടക്കിന്റെ തുറന്ന അരിക് അല്പം ഉയർത്തുക.");
  await page.getByTestId("learner-cue").fill("Lift the open edge slightly.");
  await page.getByTestId("save-cue").click();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("review-source").click();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  await expect(page.getByRole("heading",{name:"Version 1 to version 2"})).toBeVisible();
  await expect(page.getByText("Changed: Step 3", {exact:false})).toBeVisible();
  await page.reload();
  await page.getByRole("button",{name:/3 Learn/}).click();
  await expect(page.getByText("Version 2 · English")).toBeVisible();
});
test("mobile viewport and local reset", async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  // On a phone the lesson is the same plain list of steps, and a step opens in Check.
  await expect(page.getByTestId("step-tuck")).toContainText("Needs your answer");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  await page.getByTestId("step-tuck").click();
  await expect(page.getByRole("heading",{name:"Step 3 of 6"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  // Project actions now live behind the header menu.
  await page.getByRole("button",{name:"Menu"}).click();
  await page.getByRole("button",{name:"Start over"}).click();
  await page.getByRole("button",{name:"Yes, start over"}).click();
  await expect(page.getByRole("status")).toHaveText("Started over.");
});

test("making a lesson needs permission and brings back a draft that is not yet checked",async({page})=>{
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByTestId("compile-live")).toBeVisible();
  await page.getByTestId("live-transcript").fill("ഒരു കടലാസ് മടക്കുക.");
  await expect(page.getByTestId("compile-live")).toBeDisabled();
  await page.getByLabel("I allow these words or this recording to be sent to Sarvam, an online service, to make this lesson.").check();
  await page.getByTestId("compile-live").click();
  await expect(page.getByRole("heading",{name:"Compiled test lesson"})).toBeVisible();
  await expect(page.getByText("Your lesson is here. Check that the steps are in the order you teach them.")).toBeVisible();
  await page.getByRole("button",{name:/2 Check/}).click();
  await expect(page.getByTestId("issue-count")).toHaveText("1");
  await expect(page.getByTestId("publish")).toBeDisabled();
  await expect(page.getByTestId("repaired-label")).toHaveCount(0);
});

test("a compile that had to be repaired says so on return and in Debug",async({page})=>{
  await page.goto("http://127.0.0.1:4174/");
  await page.getByTestId("live-transcript").fill("ഒരു കടലാസ് മടക്കുക. ശരിയായില്ലെങ്കിൽ വീണ്ടും മടക്കുക.");
  await page.getByLabel(/I allow these words or this recording/).check();
  await page.getByTestId("compile-live").click();
  await expect(page.getByText("Your lesson is here, with a repair.")).toBeVisible();
  await page.getByRole("button",{name:/2 Check/}).click();
  await expect(page.getByTestId("repaired-label")).toBeVisible();
});

test("local recording file selection clears consent and compiles through the mocked audio path",async({page})=>{
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByTestId("compile-live")).toBeVisible();
  await page.getByRole("button",{name:"Say it"}).click();
  const wav = silentPcmFixture();
  const consent=page.getByLabel("I allow these words or this recording to be sent to Sarvam, an online service, to make this lesson.");
  await consent.check();
  await page.getByLabel(/Or pick a sound file/).setInputFiles({name:"silent-fixture.wav",mimeType:"audio/wav",buffer:wav});
  await expect(consent).not.toBeChecked();
  await expect(page.getByTestId("compile-live")).toBeDisabled();
  await consent.check();
  await page.getByTestId("compile-live").click();
  await expect(page.getByRole("heading",{name:"Compiled audio test lesson"})).toBeVisible();
});

test("clearing the studio also discards unsubmitted transcript and consent",async({page})=>{
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByTestId("compile-live")).toBeVisible();
  const input=page.getByTestId("live-transcript");
  const consent=page.getByLabel("I allow these words or this recording to be sent to Sarvam, an online service, to make this lesson.");
  await input.fill("Private synthetic draft that must be discarded.");
  await consent.check();
  // Project actions now live behind the header menu.
  await page.getByRole("button",{name:"Menu"}).click();
  await page.getByRole("button",{name:"Start over"}).click();
  await page.getByRole("button",{name:"Yes, start over"}).click();
  await expect(input).toHaveValue("");
  await expect(consent).not.toBeChecked();
  await expect(page.getByTestId("compile-live")).toBeDisabled();
  await expect(page.getByText("Started over.",{exact:true})).toBeVisible();
});

test("a studio that can make lessons opens on the teacher's own lesson; the sample is a choice",async({page})=>{
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByTestId("compile-live")).toBeVisible();
  await expect(page.getByLabel("I speak")).toBeVisible();
  await expect(page.getByLabel("The learner reads")).toBeVisible();
  await expect(page.locator(".step-row")).toHaveCount(0);
  await expect(page.getByRole("heading",{name:"Fold an empty paper parcel"})).toHaveCount(0);
  await page.getByTestId("try-sample").click();
  await expect(page.getByTestId("step-tuck")).toContainText("Needs your answer");
  await expect(page.getByRole("heading",{name:"Fold an empty paper parcel"})).toBeVisible();
  // The choice is remembered on this device, and starting over undoes it.
  await page.reload();
  await expect(page.getByTestId("step-tuck")).toBeVisible();
  await page.getByRole("button",{name:"Menu"}).click();
  await page.getByRole("button",{name:"Start over"}).click();
  await page.getByRole("button",{name:"Yes, start over"}).click();
  await expect(page.getByTestId("try-sample")).toBeVisible();
  await expect(page.locator(".step-row")).toHaveCount(0);
});

for(const exit of ["reset","navigate","cancel"] as const) test(`a pending compiler response cannot replace the studio after ${exit}`,async({page})=>{
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByTestId("compile-live")).toBeVisible();
  let responseReady!:()=>void;
  let releaseResponse!:()=>void;
  let routeFinished!:()=>void;
  const ready=new Promise<void>(resolve=>{responseReady=resolve;});
  const gate=new Promise<void>(resolve=>{releaseResponse=resolve;});
  const finished=new Promise<void>(resolve=>{routeFinished=resolve;});
  await page.route("**/api/operator/compile",async route=>{
    try {
      const response=await route.fetch();
      expect(response.ok()).toBeTruthy();
      responseReady();
      await gate;
      // An aborted client request may not accept fulfillment. The mock provider
      // has already returned a real successful response either way.
      await route.fulfill({response}).catch(()=>undefined);
    } finally {routeFinished();}
  });
  try {
    await page.getByTestId("live-transcript").fill("Synthetic explanation.");
    await page.getByLabel("I allow these words or this recording to be sent to Sarvam, an online service, to make this lesson.").check();
    await page.getByTestId("compile-live").click();
    await ready;
    await expect(page.getByTestId("live-transcript")).toBeDisabled();
    if(exit==="reset"){
      await page.getByRole("button",{name:"Menu"}).click();
      await page.getByRole("button",{name:"Start over"}).click();
      await page.getByRole("button",{name:"Yes, start over"}).click();
      await expect(page.getByTestId("live-transcript")).toHaveValue("");
    }else if(exit==="navigate") await page.getByRole("button",{name:/2 Check/}).click();
    else {
      await page.getByRole("button",{name:"Stop",exact:true}).click();
      await expect(page.getByText("Stopped. What was already sent may still be processed by Sarvam.",{exact:true})).toBeVisible();
      await expect(page.getByTestId("live-transcript")).toHaveValue("Synthetic explanation.");
      await expect(page.getByTestId("compile-live")).toBeDisabled();
    }
    releaseResponse();
    await finished;
    // Still the sample: on Check its name is shown; on the opening screen it stays an offer.
    if(exit==="navigate")await expect(page.getByRole("heading",{name:"Fold an empty paper parcel"})).toBeVisible();
    else await expect(page.getByTestId("try-sample")).toBeVisible();
    await expect(page.getByRole("heading",{name:"Compiled test lesson"})).toHaveCount(0);
    if(exit==="navigate")await expect(page.getByRole("heading",{name:/^Step \d of 6$/})).toBeVisible();
    await page.reload();
    // After a reload nothing has arrived either: Check still shows the sample, the opening screen still offers it.
    if(exit==="navigate")await expect(page.getByRole("heading",{name:"Fold an empty paper parcel"})).toBeVisible();
    else await expect(page.getByTestId("try-sample")).toBeVisible();
    await expect(page.getByRole("heading",{name:"Compiled test lesson"})).toHaveCount(0);
  } finally {releaseResponse();}
});

test("the lesson reads as numbered steps with the teacher's words, and a step opens in Check",async({page})=>{
  await page.goto("/");
  const graph=paperParcelDraft();
  const rows=page.locator(".step-list > li");
  await expect(rows).toHaveCount(6);
  await expect(page.getByTestId("step-fold")).toContainText("Fold the left and right corners");
  await expect(page.getByTestId("step-fold")).toContainText(graph.nodes[1]!.anchor.quote);
  await expect(page.getByTestId("step-fold")).toContainText("Look for");
  // Only the step with nothing to look for is flagged, and a choice says where each way leads.
  await expect(page.locator(".step-row.needs")).toHaveCount(1);
  await expect(page.getByTestId("step-tuck")).toContainText("Needs your answer: what should the learner look for?");
  await expect(page.getByTestId("step-check")).toContainText("The top point is visible");
  await expect(page.getByTestId("step-check")).toContainText("step 5");
  // No internal names or codes on the first screen.
  await expect(page.locator(".teach-surface")).not.toContainText(/source-|missing_cue|segment/i);
  await page.getByTestId("step-fold").click();
  await expect(page.getByTestId("edit-node")).toHaveValue("fold");
  await expect(page.getByTestId("publish")).toBeDisabled();
});

test("the map is one tap away and opens a step in Check",async({page})=>{
  await page.goto("/");
  const map=page.getByTestId("visual-map");
  await expect(map).toBeHidden();
  await page.getByText("See the lesson as a map").click();
  await expect(map).toBeVisible();
  await expect(map.locator("svg > path")).toHaveCount(6);
  await expect(page.getByTestId("node-tuck")).toHaveAccessibleName("Step 3, step, needs your answer");
  await page.getByTestId("node-tuck").press("Enter");
  await expect(page.getByTestId("edit-node")).toHaveValue("tuck");
});

test("malformed topology uses a text map and cannot be published",async({page})=>{
  await page.goto("/");
  const graph=paperParcelDraft();
  graph.edges.push({from:"finish",to:"start",label:""});
  await page.getByLabel("Open a lesson file").setInputFiles({
    name:"cyclic-synthetic-draft.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({schemaVersion:1,graph})),
  });
  await page.getByText("See the lesson as a map").click();
  await expect(page.getByTestId("text-map")).toBeVisible();
  await expect(page.getByTestId("visual-map")).toHaveCount(0);
  await expect(page.getByTestId("text-map").getByTestId("node-finish")).toContainText("Step 1");
  await page.getByRole("button",{name:"2 Check"}).click();
  await expect(page.locator(".diagnostics").getByText("The graph contains a directed cycle.")).toBeVisible();
  await expect(page.getByTestId("publish")).toBeDisabled();
});

test("320px mobile workspace supports teach, debug and reviewed release without page overflow",async({page})=>{
  await page.setViewportSize({width:320,height:740});
  await page.goto("/");
  const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  await expect(page.getByTestId("step-tuck")).toBeVisible();
  expect(await fits()).toBeTruthy();
  await page.getByText("See the lesson as a map").click();
  await expect(page.getByTestId("visual-map")).toBeVisible();
  expect(await fits()).toBeTruthy();
  await page.getByRole("button",{name:"3 Learn"}).click();
  await expect(page.getByRole("heading",{name:"No lesson is ready yet"})).toBeVisible();
  expect(await fits()).toBeTruthy();
  await page.getByRole("button",{name:"2 Check"}).click();
  expect(await fits()).toBeTruthy();
  await page.getByTestId("use-example").click();
  await page.getByTestId("save-cue").click();
  await page.getByTestId("review-source").click();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  await page.getByRole("button",{name:"Open the lesson"}).click();
  await expect(page.getByText("Version 1 · English")).toBeVisible();
  expect(await fits()).toBeTruthy();
  await page.getByRole("button",{name:"Next step"}).click();
  expect(await fits()).toBeTruthy();
});

test("desktop first screen shows the flagged step and what it needs without scrolling",async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Fold an empty paper parcel",level:1})).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Stages"}).getByRole("button",{name:"1 Teach"})).toHaveAttribute("aria-current","page");
  await expect(page.locator(".language-pair")).toContainText("Malayalam");
  await expect(page.locator(".language-pair")).toContainText("English");
  await expect(page.locator(".project-status")).toContainText("1 thing to fix");
  await expect(page.locator(".project-status")).toContainText("Not finished yet");
  // The flagged step and what it needs are on screen without scrolling.
  await expect(page.getByTestId("step-tuck")).toBeInViewport({ratio:1});
  await expect(page.getByTestId("step-tuck").locator(".step-need")).toBeInViewport({ratio:1});
  await expect(page.getByTestId("step-tuck")).toContainText(paperParcelDraft().nodes[2]!.anchor.quote);
});

test("the first screen says who the studio is for and what to press, on Teach only",async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto("/");
  const band=page.getByRole("region",{name:"What Skill Compiler does"});
  await expect(band.getByText("For anyone who teaches a hands-on skill")).toBeVisible();
  await expect(band.getByText("Explain it once. Find the step that leaves a learner stuck.")).toBeVisible();
  await expect(band.getByRole("listitem")).toHaveText(["Fix the one step that is flagged","Say yes to both languages, then finish","Follow the lesson like a learner"]);
  // The walkthrough opens in its own tab and is a file of this site, not a link elsewhere.
  const link=band.getByRole("link",{name:"Watch the walkthrough (72 s, no sound)"});
  await expect(link).toHaveAttribute("href","./walkthrough.mp4");
  await expect(link).toHaveAttribute("target","_blank");
  const video=await page.request.get(new URL("./walkthrough.mp4",page.url()).href);
  expect(video.status()).toBe(200);
  expect(video.headers()["content-type"]).toBe("video/mp4");
  expect((await video.body()).length).toBeGreaterThan(100_000);
  // The lesson title stays the only top heading, and the one primary action is in view without scrolling.
  await expect(page.getByRole("heading",{level:1})).toHaveText("Fold an empty paper parcel");
  await expect(page.getByRole("button",{name:"Fix it"})).toBeInViewport({ratio:1});
  await expect(page.locator(".btn.primary:visible")).toHaveCount(1);
  for(const stage of [/2 Check/,/3 Learn/]) {
    await page.getByRole("button",{name:stage}).click();
    await expect(page.getByRole("heading",{level:1})).toBeVisible();
    await expect(band).toHaveCount(0);
  }
  await page.getByRole("button",{name:/1 Teach/}).click();
  await expect(band).toBeVisible();
});

test("Debug lists the teacher's words that no step quotes, and nothing for a fully quoted lesson", async ({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:/2 Check/}).click();
  await page.getByRole("heading",{name:"Check both languages"}).click();
  await expect(page.getByText("Read all 6 steps side by side")).toBeVisible();
  await expect(page.getByTestId("unused-source")).toHaveCount(0);
  // The same lesson, with one more sentence in the transcript that no step uses.
  const graph=paperParcelDraft();
  graph.segments[0]!.text+=" നടുവിൽ മടക്കുക.";
  await page.getByRole("button",{name:"Menu"}).click();
  await page.locator('input[type=file][accept*="json"]').setInputFiles({name:"draft.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({schemaVersion:1,graph}))});
  await page.getByRole("button",{name:/2 Check/}).click();
  await page.getByRole("heading",{name:"Check both languages"}).click();
  await expect(page.getByTestId("unused-source")).toContainText("Not in any step.");
  await expect(page.getByTestId("unused-source").getByRole("listitem")).toHaveText(["നടുവിൽ മടക്കുക."]);
  // Nothing is confirmed while a cue is missing, and neither language is verified before the teacher confirms.
  await expect(page.getByTestId("confirm-structure")).toBeDisabled();
  await page.getByTestId("edit-node").selectOption("tuck");
  await page.getByTestId("source-cue").fill("മേൽമൂല പുറത്തു കാണരുത്.");
  await page.getByTestId("learner-cue").fill("The top point must not show.");
  await page.getByTestId("save-cue").click();
  await expect(page.getByTestId("issue-count")).toHaveText("0");
  await expect(page.locator(".agent-line")).toContainText("Some of your words are in no step.");
  await expect(page.getByTestId("review-source")).toBeDisabled();
  await expect(page.getByTestId("review-translation")).toBeDisabled();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await expect(page.getByRole("list",{name:"Still to do"})).toContainText("Read the note above and confirm it.");
  await page.getByTestId("confirm-structure").click();
  await expect(page.getByTestId("confirm-structure")).toHaveText("Confirmed");
  await expect(page.getByTestId("confirm-structure")).toBeDisabled();
  await page.getByTestId("review-source").click();
  await page.getByTestId("review-translation").click();
  await expect(page.getByTestId("publish")).toBeEnabled();
  // A change to the draft is a new revision, and the teacher is asked again.
  await page.getByText("Change what the learner reads").click();
  await page.getByTestId("translation-input").fill("Tuck the top point under the bottom fold.");
  await page.getByTestId("save-translation").click();
  await expect(page.getByTestId("confirm-structure")).toBeEnabled();
  await expect(page.getByTestId("publish")).toBeDisabled();
});

test("a draft the compiler repaired says so in Debug and is released only after the teacher confirms it", async ({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:/2 Check/}).click();
  await expect(page.getByTestId("repaired-label")).toHaveCount(0);
  await page.getByRole("button",{name:"Menu"}).click();
  await page.locator('input[type=file][accept*="json"]').setInputFiles({name:"draft.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({schemaVersion:1,graph:{...paperParcelDraft(),repaired:true}}))});
  await page.getByRole("button",{name:/2 Check/}).click();
  // The label is on the screen before anything is opened or fixed.
  await expect(page.getByTestId("repaired-label")).toContainText("Repaired");
  await expect(page.getByTestId("repaired-label")).toBeInViewport();
  await page.getByTestId("edit-node").selectOption("tuck");
  await page.getByTestId("use-example").click();
  await page.getByTestId("save-cue").click();
  await expect(page.locator(".agent-line")).toContainText("I laid them out in the order you spoke");
  await expect(page.getByTestId("repaired-note")).toContainText("A choice or a retry you described is now a plain sentence.");
  await expect(page.getByTestId("unused-source")).toHaveCount(0);
  await expect(page.getByTestId("review-source")).toBeDisabled();
  await page.getByTestId("confirm-structure").click();
  await page.getByTestId("review-source").click();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  await expect(page.getByText("Version 1 is ready for learners")).toBeVisible();
  // The mark stays with the lesson: the next revision is labelled and asked about again.
  await expect(page.getByTestId("repaired-label")).toBeVisible();
});

test("the real draft that left two sentences out lists them and names its steps plainly", async ({page})=>{
  const {readFileSync}=await import("node:fs");
  await page.goto("/");
  await page.getByRole("button",{name:"Menu"}).click();
  await page.locator('input[type=file][accept*="json"]').setInputFiles({name:"draft.json",mimeType:"application/json",buffer:readFileSync(new URL("../tests/fixtures/compile-draft-2026-12-26-omission.json",import.meta.url))});
  await page.getByRole("button",{name:/2 Check/}).click();
  await expect(page.locator(".agent-line")).toContainText("Step 2 does not say what to look for.");
  await expect(page.getByRole("button",{name:"Go to step 2"})).toBeVisible();
  await page.getByRole("heading",{name:"Check both languages"}).click();
  await expect(page.getByTestId("unused-source").getByRole("listitem")).toHaveText(["മേൽമൂല പുറത്തു കാണുന്നുണ്ടോ എന്ന് നോക്കുക.","മേൽമൂല പുറത്തു കാണരുത്."]);
  await expect(page.getByTestId("confirm-structure")).toBeDisabled();
  await expect(page.getByTestId("repaired-label")).toHaveCount(0);
});
