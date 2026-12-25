import {test,expect,type Page} from "@playwright/test";

const local="http://127.0.0.1:4174/";
const consentText=/I have permission to send this draft to Sarvam and understand it is cloud-processed/;
// The teacher's exact words the mock reviewer quotes: the retuck step's cue in the synthetic fixture.
const quoted="മേൽമൂല പുറത്തു കാണരുത്.";

async function openDebug(page:Page,url:string){
  await page.goto(url);
  await page.getByRole("button",{name:"02 Debug"}).click();
  await expect(page.getByRole("heading",{name:"Inspect a step"})).toBeVisible();
}
function labPosts(page:Page){
  const posts:string[]=[];
  page.on("request",request=>{if(request.method()==="POST"&&new URL(request.url()).pathname==="/api/operator/lab")posts.push(request.url());});
  return posts;
}
async function sendForReview(page:Page){
  await page.getByRole("button",{name:"Review draft"}).click();
  await page.getByLabel(consentText).check();
  await page.getByRole("button",{name:"Send draft to reviewer"}).click();
}

test("Review draft is a quiet line, not a button, on the static demo",async({page})=>{
  const posts=labPosts(page);
  await openDebug(page,"/");
  await expect(page.getByText("Runs only on the private local operator")).toBeVisible();
  await expect(page.getByRole("button",{name:"Review draft"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Send draft to reviewer"})).toHaveCount(0);
  await expect(page.getByLabel(consentText)).toHaveCount(0);
  expect(posts).toEqual([]);
});

test("Review draft needs consent, then shows verified suggestions and changes nothing",async({page})=>{
  const posts=labPosts(page);
  await openDebug(page,local);
  await page.getByRole("button",{name:"Review draft"}).click();
  const consent=page.getByLabel(consentText), send=page.getByRole("button",{name:"Send draft to reviewer"});
  await expect(consent).not.toBeChecked();
  await expect(send).toBeDisabled();
  expect(posts).toEqual([]);
  await consent.check();
  await send.click();
  const panel=page.getByRole("region",{name:"Reviewer suggestions"});
  await expect(panel.getByRole("heading",{name:"Reviewer suggestions"})).toBeVisible();
  await expect(panel.getByRole("listitem")).toHaveCount(1);
  await expect(panel.getByText("Say how far the top point must go in before it counts as hidden.")).toBeVisible();
  // The whole original-language segment is shown, with only the verified quote highlighted.
  const source=panel.locator(".suggestion-source");
  await expect(source).toHaveAttribute("lang","ml-IN");
  await expect(source.locator("mark")).toHaveText(quoted);
  await expect(source).toContainText("താഴത്തെ മടക്ക് പതുക്കെ ഉയർത്തി");
  await expect(panel.getByText("Suggestions only. No lesson has changed.")).toBeVisible();
  await expect(panel.getByText("1 suggestion was discarded because its quote did not match the draft.")).toBeVisible();
  expect(posts).toHaveLength(1);
  // Consent is spent with the request, and the draft is exactly as it was.
  await expect(consent).toHaveCount(0);
  await expect(page.getByTestId("edit-node")).toHaveValue("tuck");
  await expect(page.getByTestId("issue-count")).toHaveText("1");
  await expect(page.getByTestId("publish")).toBeDisabled();
});

test("Inspect this step selects the suggested step, and editing the draft discards the review",async({page})=>{
  await openDebug(page,local);
  await sendForReview(page);
  const heading=page.getByRole("heading",{name:"Reviewer suggestions"});
  await expect(heading).toBeVisible();
  await expect(page.getByTestId("edit-node")).toHaveValue("tuck");
  await page.getByTestId("inspect-suggestion-0").click();
  await expect(page.getByTestId("edit-node")).toHaveValue("retuck");
  await expect(heading).toBeVisible();
  // Any change to the draft makes the suggestions describe a draft that no longer exists.
  await page.getByTestId("edit-node").selectOption("tuck");
  await page.getByTestId("use-example").click();
  await page.getByTestId("save-cue").click();
  await expect(page.getByText("The draft changed, so the earlier review was discarded.")).toBeVisible();
  await expect(heading).toHaveCount(0);
  await expect(page.getByText("No lesson has changed")).toHaveCount(0);
  // A new review needs new consent.
  await page.getByRole("button",{name:"Review draft"}).click();
  await expect(page.getByLabel(consentText)).not.toBeChecked();
  await expect(page.getByRole("button",{name:"Send draft to reviewer"})).toBeDisabled();
});

test("cancelling a slow review returns to ready with no result",async({page})=>{
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  // The reply is held in the browser, so nothing reaches the operator before the cancel.
  await page.route("**/api/operator/lab",async route=>{await held;await route.abort().catch(()=>undefined);});
  await openDebug(page,local);
  const line=page.locator(".rail .agent-line");
  const before=await line.textContent();
  await sendForReview(page);
  await expect(line).toHaveText("An independent reviewer is reading the draft.");
  await expect(page.locator(".rail .agent-state")).toContainText("Working");
  await page.getByRole("button",{name:"Cancel review"}).click();
  await expect(line).toHaveText(before!);
  await expect(page.locator(".rail .agent-state")).toContainText("Ready");
  await expect(page.getByRole("button",{name:"Review draft"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Cancel review"})).toHaveCount(0);
  release();
  await expect(page.getByRole("heading",{name:"Reviewer suggestions"})).toHaveCount(0);
  await expect(page.getByText("The draft changed, so the earlier review was discarded.")).toHaveCount(0);
});

test("a draft edited while the reviewer is reading discards the review",async({page})=>{
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/api/operator/lab",async route=>{await held;await route.abort().catch(()=>undefined);});
  await openDebug(page,local);
  await sendForReview(page);
  await expect(page.getByRole("button",{name:"Cancel review"})).toBeVisible();
  await page.getByTestId("use-example").click();
  await page.getByTestId("save-cue").click();
  await expect(page.getByText("The draft changed, so the earlier review was discarded.")).toBeVisible();
  await expect(page.getByRole("button",{name:"Cancel review"})).toHaveCount(0);
  await expect(page.locator(".rail .agent-line")).not.toHaveText("An independent reviewer is reading the draft.");
  release();
  await expect(page.getByRole("heading",{name:"Reviewer suggestions"})).toHaveCount(0);
});

test("a refused review shows the operator's reason and leaves the draft alone",async({page})=>{
  await page.route("**/api/operator/lab",route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"Synthetic refusal from the operator."})}));
  await openDebug(page,local);
  await sendForReview(page);
  await expect(page.getByRole("status").filter({hasText:"Synthetic refusal from the operator."})).toBeVisible();
  await expect(page.locator(".rail .agent-state")).toContainText("Needs attention");
  await expect(page.locator(".rail .agent-state")).toContainText("Ready");
  await expect(page.getByRole("button",{name:"Review draft"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Reviewer suggestions"})).toHaveCount(0);
  await expect(page.getByTestId("issue-count")).toHaveText("1");
});
