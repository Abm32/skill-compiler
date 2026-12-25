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
    await expect(page.getByRole("heading", { name: "Source transcript" })).toBeVisible();
    await expect(page.getByTestId("node-tuck")).toBeVisible();
    await shot(page, "TEACH  ·  A transcript can be accurate but still omit the essential cue.\nA synthetic Malayalam paper-folding example, linked to a structured procedure map.");
    await page.locator(".workspace-grid").evaluate(element => element.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: output + "/desktop-map.png", animations: "disabled" });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator(".map-panel").evaluate(element => element.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: output + "/mobile-map.png", animations: "disabled" });
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByRole("button", { name: /02 Debug/ }).click();
    await expect(page.getByTestId("issue-count")).toHaveText("1");
    await expect(page.getByTestId("publish")).toBeDisabled();
    await shot(page, "DEBUG  ·  The deterministic validator blocks the missing observable cue.\nThe original Malayalam phrase and English instruction remain visible.", ".workspace-grid");

    await page.getByTestId("use-example").click();
    await expect(page.getByTestId("learner-cue")).toHaveValue("Tuck the top point under the open edge of the lower flap.");
    await shot(page, "REPAIR  ·  The teacher supplies the precise cue in both languages.\nThis is an example clarification, not a recorded teacher interview.", ".workspace-grid");
    await page.getByTestId("save-cue").click();
    await expect(page.getByTestId("issue-count")).toHaveText("0");
    await expect(page.getByTestId("publish")).toBeDisabled();
    await page.getByTestId("review-source").click();
    await expect(page.getByTestId("publish")).toBeDisabled();
    await page.getByTestId("review-translation").click();
    await expect(page.getByTestId("publish")).toBeEnabled();
    await shot(page, "REVIEW  ·  The same revision needs source and translation review.\nOnly then is Publish enabled. Approvals are local attestations.", ".workspace-grid");
    await page.getByTestId("publish").click();

    await page.getByRole("button", { name: "Open v1 in Learn" }).click();
    await expect(page.getByText("Release v1 · English")).toBeVisible();
    await page.getByRole("button", { name: "Next step" }).click();
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByRole("heading", { name: "Tuck", exact: true })).toBeVisible();
    await page.getByTestId("stuck-note").fill("Which opening should I use?");
    await shot(page, "LEARN  ·  English instructions with a concrete cue, not a free-form chatbot.\nA scripted learner question is attached to this exact step in release v1.", ".learn-controls");
    await page.getByRole("button", { name: "Send to teacher" }).click();
    await page.getByRole("button", { name: "Inspect this step in Debug" }).click();
    await expect(page.getByText("Which opening should I use?")).toBeVisible();
    await shot(page, "FEEDBACK  ·  Debug receives the question against v1 / Tuck.\nThe old release is preserved; the teacher can repair the draft.", "[aria-labelledby=reports-heading]");

    const secondCue = "Lift the open edge of the lower flap slightly, then tuck the top point underneath.";
    await page.getByTestId("source-cue").fill("താഴത്തെ മടക്കിന്റെ തുറന്ന അരിക് അല്പം ഉയർത്തുക. മേൽമൂല അതിനടിയിൽ തിരുകുക.");
    await page.getByTestId("learner-cue").fill(secondCue);
    await page.getByTestId("save-cue").click();
    await expect(page.getByTestId("publish")).toBeDisabled();
    await page.getByTestId("review-source").click();
    await page.getByTestId("review-translation").click();
    await page.getByTestId("publish").click();
    await expect(page.getByRole("heading", { name: "v1 → v2" })).toBeVisible();
    await expect(page.getByText("Changed: tuck", { exact: false })).toBeVisible();
    await shot(page, "VERSION  ·  The release history identifies only the changed step.\nThe original question is retained; v1 remains available.", ".version-diff");

    await page.getByRole("button", { name: "Open v2 in Learn" }).click();
    await page.getByRole("button", { name: "Next step" }).click();
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByText("Release v2 · English")).toBeVisible();
    await expect(page.getByText(secondCue, { exact: true })).toBeVisible();
    await shot(page, "TRANSFER  ·  v2 presents the repaired explanation to the next learner.\nSoftware behavior verified; a real physical learner trial is still needed.", ".learn-controls");

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator(".learning-card").evaluate(element => element.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: output + "/mobile-learn.png", animations: "disabled" });
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByRole("button", { name: /01 Teach/ }).click();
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
