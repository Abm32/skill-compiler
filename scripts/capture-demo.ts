import { chromium, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const base = "http://127.0.0.1:4173";
const output = "test-results/judging-walkthrough";
const seconds = 8;
const scenes: { caption: string; frame: string; clip: string }[] = [];

async function shot(page: Page, caption: string, focus?: string) {
  if (focus) {
    await page.locator(focus).evaluate(element => element.scrollIntoView({ block: "start" }));
  } else {
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const n = String(scenes.length + 1).padStart(2, "0");
  const frame = "frame-" + n + ".png";
  const clip = "clip-" + n + ".mp4";
  await page.screenshot({ path: output + "/" + frame, animations: "disabled" });
  scenes.push({ caption, frame, clip });
}

async function capture() {
  const browser = await chromium.launch();
  try {
    // Fresh browser, fixed loopback static export, only synthetic lesson input.
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    await context.route("**/*", route => new URL(route.request().url()).origin === base
      ? route.continue() : route.abort());
    const page = await context.newPage();
    const response = await page.goto(base);
    expect(response?.ok()).toBe(true);
    await expect(page.getByRole("heading", { name: "The steps" })).toBeVisible();
    await expect(page.getByTestId("step-tuck")).toBeVisible();
    await shot(page, "TEACH  ·  A teacher's words can be right and still leave out what to look for.\nA made-up Malayalam paper-folding lesson, shown as plain numbered steps.");
    await page.locator(".workspace-grid").evaluate(element => element.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: output + "/desktop-map.png", animations: "disabled" });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator(".steps-panel").evaluate(element => element.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: output + "/mobile-map.png", animations: "disabled" });
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByRole("button", { name: /2 Check/ }).click();
    await expect(page.getByTestId("issue-count")).toHaveText("1");
    await expect(page.getByTestId("publish")).toBeDisabled();
    await shot(page, "CHECK  ·  Step 3 does not say what the learner should look for.\nThe teacher's Malayalam words and the English step stay side by side.", ".workspace-grid");

    await page.getByTestId("use-example").click();
    await expect(page.getByTestId("learner-cue")).toHaveValue("Tuck the top point under the open edge of the lower flap.");
    await shot(page, "FIX  ·  The teacher says what to look for, in both languages.\nThis is an example answer, not a recorded teacher interview.", ".workspace-grid");
    await page.getByTestId("save-cue").click();
    await expect(page.getByTestId("issue-count")).toHaveText("0");
    await expect(page.getByTestId("publish")).toBeDisabled();
    await page.getByTestId("review-source").click();
    await expect(page.getByTestId("publish")).toBeDisabled();
    await page.getByTestId("review-translation").click();
    await expect(page.getByTestId("publish")).toBeEnabled();
    await shot(page, "YES, TWICE  ·  The teacher says yes to their own words, then to the learner's words.\nOnly then can the lesson be finished. Each yes is the teacher's own word.", ".review-actions");
    await page.getByTestId("publish").click();

    await page.getByRole("button", { name: "Open the lesson" }).click();
    await expect(page.getByText("Version 1 · English")).toBeVisible();
    await page.getByRole("button", { name: "Next step" }).click();
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByRole("heading", { name: "Step 3 of 6" })).toBeVisible();
    await page.getByTestId("stuck-note").fill("Which opening should I use?");
    await shot(page, "LEARN  ·  One step at a time, with what to look for. Not a free-form chatbot.\nA scripted learner question is attached to this exact step of version 1.", ".learning-card");
    await page.getByRole("button", { name: "Send to teacher" }).click();
    await page.getByRole("button", { name: "I am the teacher: fix this step" }).click();
    await expect(page.getByText("Which opening should I use?")).toBeVisible();
    await shot(page, "QUESTION  ·  The teacher sees the question on step 3 of version 1.\nVersion 1 is kept; the teacher can make the step clearer.", "[aria-labelledby=reports-heading]");

    const secondCue = "Lift the open edge of the lower flap slightly, then tuck the top point underneath.";
    await page.getByTestId("source-cue").fill("താഴത്തെ മടക്കിന്റെ തുറന്ന അരിക് അല്പം ഉയർത്തുക. മേൽമൂല അതിനടിയിൽ തിരുകുക.");
    await page.getByTestId("learner-cue").fill(secondCue);
    await page.getByTestId("save-cue").click();
    await expect(page.getByTestId("publish")).toBeDisabled();
    await page.getByTestId("review-source").click();
    await page.getByTestId("review-translation").click();
    await page.getByTestId("publish").click();
    await expect(page.getByRole("heading", { name: "Version 1 to version 2" })).toBeVisible();
    await expect(page.getByText("Changed: Step 3", { exact: false })).toBeVisible();
    await shot(page, "VERSION  ·  The history names only the step that changed.\nThe learner's question is kept; version 1 stays available.", ".version-diff");

    await page.getByRole("button", { name: "Open the lesson" }).click();
    await page.getByRole("button", { name: "Next step" }).click();
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByText("Version 2 · English")).toBeVisible();
    await expect(page.getByText(secondCue, { exact: true })).toBeVisible();
    await shot(page, "TRANSFER  ·  Version 2 gives the next learner the clearer step.\nSoftware behaviour checked; a real learner trial is still needed.", ".learning-card");

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator(".learning-card").evaluate(element => element.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: output + "/mobile-learn.png", animations: "disabled" });
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByRole("button", { name: /1 Teach/ }).click();
    await shot(page, "SARVAM  ·  Saaras transcribes, 105B proposes, Translate localizes, Bulbul speaks.\nAll four passed separate live synthetic smoke checks. This walkthrough is offline.");
    await context.close();
  } finally {
    await browser.close();
  }
}

function render() {
  for (const [index, scene] of scenes.entries()) {
    const lines = ["SYNTHETIC WORKFLOW / " + String(index + 1).padStart(2, "0"), ...scene.caption.split("\n")];
    if (lines.length !== 3) throw new Error("Each scene must have two caption lines.");
    const filters = lines.map((line, i) => {
      const captionFile = output + "/caption-" + String(index + 1).padStart(2, "0") + "-" + i + ".txt";
      // One filter per line avoids drawing control-character fallback glyphs.
      writeFileSync(captionFile, line, "utf8");
      return "drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:textfile=" + captionFile
        + ":expansion=none:fontcolor=" + (i === 0 ? "0xb5d2c5" : "white")
        + ":fontsize=" + (i === 0 ? 20 : 27) + ":x=36:y=" + [914, 950, 986][i];
    });
    const filter = ["pad=1440:1040:0:0:color=0x182b25", ...filters].join(",");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-framerate", "24",
      "-i", output + "/" + scene.frame, "-vf", filter, "-t", String(seconds), "-an",
      "-c:v", "libx264", "-preset", "fast", "-crf", "19", "-pix_fmt", "yuv420p",
      output + "/" + scene.clip], { stdio: "inherit" });
  }
  const concat = output + "/segments.txt";
  writeFileSync(concat, scenes.map(scene => "file '" + scene.clip + "'").join("\n") + "\n");
  const final = output + "/skill-compiler-walkthrough.mp4";
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", concat,
    "-c", "copy", "-an", "-movflags", "+faststart", final], { stdio: "inherit" });
  const parsed = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries",
    "stream=codec_type,codec_name,width,height:format=duration,size", "-of", "json", final], { encoding: "utf8" }));
  if (parsed.streams.length !== 1 || parsed.streams[0].codec_type !== "video" ||
    parsed.streams[0].codec_name !== "h264" || parsed.streams[0].width !== 1440 ||
    parsed.streams[0].height !== 1040 || Math.abs(Number(parsed.format.duration) - scenes.length * seconds) > 0.5) {
    throw new Error("Unexpected walkthrough media layout or duration.");
  }
  writeFileSync(output + "/manifest.json", JSON.stringify({
    syntheticOnly: true, offline: true, commit: process.env.GITHUB_SHA ?? "local",
    media: parsed, liveApiEvidence: "https://github.com/Abm32/skill-compiler/actions/runs/51703936070",
    scenes: scenes.map(({ caption, frame }) => ({ caption, frame, seconds })),
  }, null, 2) + "\n");
  console.log("Verified synthetic walkthrough:", parsed.format);
}

mkdirSync(output, { recursive: true });
await capture();
render();
