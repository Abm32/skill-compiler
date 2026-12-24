import { test, expect } from "@playwright/test";

test("repair a missing cue, release, report, and publish a revised lesson", async ({page})=>{
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Compile human expertise."})).toBeVisible();
  await page.getByRole("button",{name:/02 Debug/}).click();
  await expect(page.getByTestId("issue-count")).toHaveText("1");
  await expect(page.getByTestId("review-source")).toBeDisabled();
  await expect(page.getByTestId("review-translation")).toBeDisabled();
  await page.getByText("Compare all 6 steps").click();
  await expect(page.getByTestId("review-choices-check")).toContainText("The top point is visible");
  await page.getByText("Compare all 6 steps").click();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("use-example").click();
  await page.getByTestId("save-cue").click();
  await expect(page.getByTestId("issue-count")).toHaveText("0");
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("review-source").click();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  await page.getByRole("button",{name:"Open v1 in Learn"}).click();
  await expect(page.getByText("Release v1 · English")).toBeVisible();
  await page.getByRole("button",{name:"Next step"}).click();
  await page.getByRole("button",{name:"Next step"}).click();
  await expect(page.getByRole("heading",{name:"Tuck",exact:true})).toBeVisible();
  await page.getByTestId("stuck-note").fill("Which opening should I use?");
  await page.getByRole("button",{name:"Send to teacher"}).click();
  await page.getByRole("button",{name:"Inspect this step in Debug"}).click();
  await expect(page.getByText("Which opening should I use?")).toBeVisible();
  await page.getByTestId("source-cue").fill("താഴത്തെ മടക്കിന്റെ തുറന്ന അരിക് അല്പം ഉയർത്തുക.");
  await page.getByTestId("learner-cue").fill("Lift the open edge slightly.");
  await page.getByTestId("save-cue").click();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("review-source").click();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  await expect(page.getByRole("heading",{name:"v1 → v2"})).toBeVisible();
  await expect(page.getByText("Changed: tuck", {exact:false})).toBeVisible();
  await page.reload();
  await page.getByRole("button",{name:/03 Learn/}).click();
  await expect(page.getByText("Release v2 · English")).toBeVisible();
});
test("mobile viewport and local reset", async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Source transcript"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  await page.getByRole("button",{name:"Clear project"}).click();
  await page.getByRole("button",{name:"Confirm reset"}).click();
  await expect(page.getByRole("status")).toHaveText("Local project cleared.");
});

test("private local compiler requires consent and imports an unreviewed proposal",async({page})=>{
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByText("Local operator ready")).toBeVisible();
  await page.getByTestId("live-transcript").fill("ഒരു കടലാസ് മടക്കുക.");
  await expect(page.getByTestId("compile-live")).toBeDisabled();
  await page.getByLabel("I have permission to send this transcript or recording to Sarvam for this compilation, and understand it is cloud-processed.").check();
  await page.getByTestId("compile-live").click();
  await expect(page.getByRole("heading",{name:"Compiled test lesson"})).toBeVisible();
  await page.getByRole("button",{name:/02 Debug/}).click();
  await expect(page.getByTestId("issue-count")).toHaveText("1");
  await expect(page.getByTestId("publish")).toBeDisabled();
});

test("local recording file selection clears consent and compiles through the mocked audio path",async({page})=>{
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByText("Local operator ready")).toBeVisible();
  await page.getByRole("button",{name:"Recorded clip"}).click();
  // Silent PCM test fixture: no actual speech or participant recording.
  const wav=Buffer.alloc(44+3200);
  wav.write("RIFF",0);wav.writeUInt32LE(wav.length-8,4);wav.write("WAVE",8);
  wav.write("fmt ",12);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
  wav.write("data",36);wav.writeUInt32LE(wav.length-44,40);
  const consent=page.getByLabel("I have permission to send this transcript or recording to Sarvam for this compilation, and understand it is cloud-processed.");
  await consent.check();
  await page.getByLabel("Choose local recording").setInputFiles({name:"silent-fixture.wav",mimeType:"audio/wav",buffer:wav});
  await expect(consent).not.toBeChecked();
  await expect(page.getByTestId("compile-live")).toBeDisabled();
  await consent.check();
  await page.getByTestId("compile-live").click();
  await expect(page.getByRole("heading",{name:"Compiled audio test lesson"})).toBeVisible();
});
