import { test, expect } from "@playwright/test";
import { htmlLanguageTag, studioLanguages } from "../src/languages.ts";
import { paperParcelDraft, exampleCorrectionFor } from "../src/fixture.ts";

for (const {code, name} of studioLanguages.filter(l=>l.code!=="en-IN")) test(`offline ${name} learning path preserves the release gate`,async({page},testInfo)=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  const graph=paperParcelDraft(code);
  // Project actions now live behind the header menu.
  await page.getByRole("button",{name:"Menu"}).click();
  await page.getByLabel("Sample lesson for a learner who reads").selectOption(code);
  await page.getByRole("button",{name:"Load sample",exact:true}).click();
  await expect(page.getByRole("alert").filter({hasText:"Replace this lesson"})).toBeVisible();
  await page.getByRole("button",{name:"Yes, load it"}).click();
  await expect(page.getByRole("heading",{name:graph.title,level:1})).toHaveAttribute("lang",htmlLanguageTag(code));
  await expect(page.getByTestId("step-tuck").locator(".step-text")).toHaveText(graph.nodes[2]!.translation);
  await expect(page.getByTestId("step-tuck").locator(".step-said")).toContainText(graph.nodes[2]!.anchor.quote);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  await page.getByRole("button",{name:"2 Check"}).click();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("use-example").click();
  const cue=exampleCorrectionFor(code)!;
  await expect(page.getByTestId("learner-cue")).toHaveValue(cue.learnerCue);
  await expect(page.getByTestId("source-cue")).toHaveValue(cue.sourceCue);
  await page.getByTestId("save-cue").click();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("review-source").click();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  await page.getByRole("button",{name:"Open the lesson"}).click();
  await expect(page.getByText("Version 1 · "+name)).toBeVisible();
  await expect(page.locator(".learning-card .instruction-preview")).toHaveText(graph.nodes[0]!.translation);
  for(let i=0;i<3;i++) await page.getByRole("button",{name:"Next step"}).click();
  const hidden=graph.edges.find(e=>e.from==="check"&&e.to==="finish")!;
  const routes=page.locator(".choice-navigation .btn.primary");
  await expect(routes).toHaveCount(2);
  const routeBoxes=await routes.evaluateAll(elements=>elements.map(e=>({width:e.getBoundingClientRect().width,top:e.getBoundingClientRect().top})));
  expect(routeBoxes[0]!.width).toBeGreaterThan(250);
  expect(routeBoxes[1]!.top).toBeGreaterThan(routeBoxes[0]!.top);
  await page.screenshot({path:testInfo.outputPath(`language-${code}.png`),fullPage:true});
  await page.getByRole("button",{name:hidden.label,exact:true}).click();
  await expect(page.locator(".learning-card .instruction-preview")).toHaveText(graph.nodes[5]!.translation);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
});

test("changing practice language requires confirmation; cancel preserves a saved release",async({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:"2 Check"}).click();
  await page.getByTestId("use-example").click();
  await page.getByTestId("save-cue").click();
  await page.getByTestId("review-source").click();
  await page.getByTestId("review-translation").click();
  await page.getByTestId("publish").click();
  // Project actions now live behind the header menu.
  await page.getByRole("button",{name:"Menu"}).click();
  await page.getByLabel("Sample lesson for a learner who reads").selectOption("od-IN");
  await page.getByRole("button",{name:"Load sample",exact:true}).click();
  await expect(page.getByRole("alert").filter({hasText:"its finished versions"})).toBeVisible();
  await page.getByRole("button",{name:"Cancel",exact:true}).click();
  await page.getByRole("button",{name:"3 Learn"}).click();
  await expect(page.getByText("Version 1 · English")).toBeVisible();
  await page.reload();
  await page.getByRole("button",{name:"3 Learn"}).click();
  await expect(page.getByText("Version 1 · English")).toBeVisible();
});

test("private operator exposes each common language and changing selections invalidates consent",async({page})=>{
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByTestId("compile-live")).toBeVisible();
  const teacher=page.getByLabel("I speak"), learner=page.getByLabel("The learner reads");
  await expect(teacher.locator("option")).toHaveCount(11);
  await expect(learner.locator("option")).toHaveCount(11);
  for(const {code} of studioLanguages) {
    await expect(teacher.locator(`option[value="${code}"]`)).toHaveCount(1);
    await expect(learner.locator(`option[value="${code}"]`)).toHaveCount(1);
  }
  await page.getByTestId("live-transcript").fill("Synthetic practice input.");
  const consent=page.getByLabel(/I allow these words or this recording/);
  await consent.check();
  await learner.selectOption("bn-IN");
  await expect(consent).not.toBeChecked();
  await expect(page.getByTestId("compile-live")).toBeDisabled();
  await consent.check();
  await teacher.selectOption("od-IN");
  await expect(consent).not.toBeChecked();
  await expect(page.getByTestId("compile-live")).toBeDisabled();
});
