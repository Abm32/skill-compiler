import {test,expect,type Page} from "@playwright/test";
import {paperParcelDraft} from "../src/fixture.ts";

// Review by hand, on the static site: copy a request out, paste a reply back. No operator, no provider, no network.
test.use({permissions:["clipboard-read","clipboard-write"]});

const draft=paperParcelDraft();
const tuck=draft.segments.find(segment=>segment.id==="source-tuck")!;
const valid={segmentId:tuck.id,quote:"അതിനടിയിൽ തിരുകുക",concern:"Under which flap? The step has no observable cue."};
/** A reply in the requested shape: the request's own ID, then the suggestions. */
const answer=(requestId:string,suggestions:unknown[])=>JSON.stringify({requestId,suggestions},null,2);
/** The ID a copied request asks the reviewer to repeat. */
const requestIdOf=(request:string)=>/\{"requestId":"(rq-[0-9a-f]{16})","suggestions":\[\.\.\.\]\}/u.exec(request)![1]!;
/** What a reviewer might send back: prose around the object, with one usable item and three that must not survive. */
const reply=(requestId:string)=>"Here is what I would check:\n"+answer(requestId,[
  valid,
  {...valid,quote:draft.nodes.find(node=>node.id==="tuck")!.translation,concern:"The translation adds a direction."},
  {segmentId:"source-missing",quote:valid.quote,concern:"This segment is not in the draft."},
  valid,
])+"\nThe teacher decides.";

/** Every request and socket the page opens from now on. */
function watchNetwork(page:Page){
  const seen:string[]=[];
  page.on("request",request=>seen.push(request.method()+" "+request.url()));
  page.on("websocket",socket=>seen.push("WS "+socket.url()));
  return seen;
}
const status=(page:Page)=>page.getByTestId("review-status");
const panel=(page:Page)=>page.getByRole("region",{name:"Outside reviewer suggestions"});
async function gate(page:Page){
  return {
    issues:await page.getByTestId("issue-count").textContent(),
    done:await page.locator(".gate li.done").count(),
    ticks:await page.locator(".review-marker.review-done").count(),
    source:await page.getByTestId("review-source").isDisabled(),
    translation:await page.getByTestId("review-translation").isDisabled(),
    publish:await page.getByTestId("publish").isDisabled(),
  };
}

test("a pasted outside review is checked against the draft's own words, and only for the draft it was asked about",async({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:/2 Check/}).click();
  await page.getByText("More tools").click();
  await expect(page.getByTestId("issue-count")).toHaveText("1");
  // Release checks stay folded while a finding blocks review; open them so the gate can be read throughout.
  await page.getByRole("heading",{name:"Check both languages"}).click();
  const network=watchNetwork(page);
  const before=await gate(page);
  expect(before).toEqual({issues:"1",done:0,ticks:0,source:true,translation:true,publish:true});

  // Copy the request: it is on the clipboard and in a box, and it holds the draft's original segments.
  await expect(page.getByTestId("review-reply")).toHaveCount(0);
  await page.getByRole("button",{name:"Copy review request"}).click();
  await expect(status(page)).toHaveText("Request copied. Paste it into your reviewer, then paste its reply below.");
  await expect(page.getByText("Doing that sends the lesson text to Sarvam; this app sends nothing.")).toBeVisible();
  const request=await page.getByTestId("review-request").inputValue();
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(request);
  await expect(page.getByTestId("review-request")).not.toBeEditable();
  const [instructions,json]=request.split("\nDRAFT\n");
  expect(instructions).toContain("never quote a translation");
  expect((JSON.parse(json!) as {segments:unknown}).segments).toEqual(draft.segments);
  await expect(page.getByRole("button",{name:"Check reply"})).toBeDisabled();
  const id=requestIdOf(request);

  // A reply that repeats another request's ID, or none, is not checked, however valid its quotes are.
  await page.getByTestId("review-reply").fill(reply("rq-0000000000000000"));
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(status(page)).toHaveText(/^Reply not checked: it carries a different request ID/);
  await expect(panel(page)).toHaveCount(0);
  await page.getByTestId("review-reply").fill(JSON.stringify([valid]));
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(status(page)).toHaveText(/^Reply not checked: it does not repeat this request's ID/);
  await expect(panel(page)).toHaveCount(0);

  // Paste the reply to this request: one item quotes the teacher's Malayalam, three do not qualify.
  await page.getByTestId("review-reply").fill(reply(id));
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(status(page)).toHaveText("Reply checked. See Outside reviewer suggestions.");
  const items=panel(page).getByRole("listitem");
  await expect(items).toHaveCount(1);
  await expect(items).toContainText(valid.concern);
  await expect(items.locator("code")).toHaveText("source-tuck");
  const source=items.locator(".suggestion-source");
  await expect(source).toHaveText(tuck.text);
  await expect(source).toHaveAttribute("lang","ml-IN");
  await expect(source.locator("mark")).toHaveText(valid.quote);
  await expect(panel(page)).not.toContainText("The translation adds a direction.");
  await expect(panel(page)).not.toContainText("source-missing");
  await expect(page.getByTestId("review-dropped")).toHaveText("3 returned items were dropped: 1 quote not in the original words, 1 unknown segment, 1 duplicate.");
  await expect(panel(page)).toContainText("Suggestions from an outside reviewer, for you to decide on. Nothing in the lesson has changed");
  // Nothing was edited, ticked or unlocked.
  expect(await gate(page)).toEqual(before);

  // The suggestion opens the step anchored to its segment.
  await page.getByTestId("edit-node").selectOption("fold");
  await page.getByTestId("open-suggestion-0-tuck").click();
  await expect(page.getByTestId("edit-node")).toHaveValue("tuck");
  await expect(items).toHaveCount(1);

  // Editing the draft discards what is shown.
  await page.getByTestId("use-example").click();
  await page.getByTestId("save-cue").click();
  await expect(page.getByTestId("issue-count")).toHaveText("0");
  await expect(status(page)).toHaveText("The draft changed, so the earlier suggestions were discarded. Copy the request again for a fresh review.");
  await expect(panel(page)).toHaveCount(0);

  // A reply pasted for the old request is refused, however valid its quotes still are.
  await page.getByTestId("review-reply").fill(reply(id));
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(status(page)).toHaveText("Reply not checked: the draft changed after the request was copied. Copy the request again and ask the reviewer afresh.");
  await expect(panel(page)).toHaveCount(0);

  // A fresh request clears the old reply and carries the repaired cue; its reply is checked again.
  await page.getByRole("button",{name:"Copy review request"}).click();
  await expect(status(page)).toHaveText("Request copied. Paste it into your reviewer, then paste its reply below.");
  await expect(page.getByTestId("review-reply")).toHaveValue("");
  const second=await page.getByTestId("review-request").inputValue();
  expect(second).not.toBe(request);
  expect(requestIdOf(second)).not.toBe(id);
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(second);
  const repaired=await gate(page);
  expect(repaired).toEqual({issues:"0",done:1,ticks:0,source:false,translation:false,publish:true});
  // The reply to the first request is stale now, even though the draft it would be checked against is current.
  await page.getByTestId("review-reply").fill(answer(id,[valid]));
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(status(page)).toHaveText(/^Reply not checked: it carries a different request ID/);
  await expect(panel(page)).toHaveCount(0);
  await page.getByTestId("review-reply").fill(answer(requestIdOf(second),[valid]));
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(items).toHaveCount(1);
  await expect(page.getByTestId("review-dropped")).toHaveCount(0);
  expect(await gate(page)).toEqual(repaired);

  // Copying again without any edit still makes a new request, and clears the reply to the old one.
  await page.getByRole("button",{name:"Copy review request"}).click();
  await expect(page.getByTestId("review-reply")).toHaveValue("");
  await expect(panel(page)).toHaveCount(0);
  const third=requestIdOf(await page.getByTestId("review-request").inputValue());
  expect(third).not.toBe(requestIdOf(second));
  await page.getByTestId("review-reply").fill(answer(third,[valid]));
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(items).toHaveCount(1);

  // The release gate works exactly as before, with the suggestions still on screen.
  await page.getByTestId("review-source").click();
  await expect(page.getByTestId("publish")).toBeDisabled();
  await page.getByTestId("review-translation").click();
  await expect(page.getByTestId("publish")).toBeEnabled();
  await expect(items).toHaveCount(1);

  // The whole flow fetched nothing: no operator, no provider, not even another static file.
  expect(network).toEqual([]);
});

test("without a clipboard the request can be copied by hand, and an unusable reply is named plainly",async({page})=>{
  await page.addInitScript(()=>{navigator.clipboard.writeText=()=>Promise.reject(new DOMException("denied","NotAllowedError"));});
  await page.goto("/");
  await page.getByRole("button",{name:/2 Check/}).click();
  await page.getByText("More tools").click();
  const network=watchNetwork(page);
  await page.getByRole("button",{name:"Copy review request"}).click();
  await expect(status(page)).toHaveText("The clipboard was not available. Select the request below and copy it by hand.");
  await expect(page.getByTestId("review-request")).toHaveValue(/\nDRAFT\n\{"title"/);
  const id=requestIdOf(await page.getByTestId("review-request").inputValue());
  const check=async(text:string)=>{
    await page.getByTestId("review-reply").fill(text);
    await page.getByRole("button",{name:"Check reply"}).click();
  };
  // Prose, a bare list and characters that show nothing do not repeat the request's ID, so none is checked.
  for(const text of ["I found nothing to flag.","[]","\u200b",JSON.stringify({requestId:id})]) {
    await check(text);
    await expect(status(page)).toHaveText(/^Reply not checked: it does not repeat this request's ID/);
    await expect(panel(page)).toHaveCount(0);
  }
  await check(answer(id,[]));
  await expect(panel(page)).toContainText("The reviewer listed nothing to check.");
  await expect(panel(page).getByRole("listitem")).toHaveCount(0);
  // More than three, a malformed item and an unusable concern are each counted.
  await check(answer(id,[1,2,3,4].map(n=>({...valid,concern:"Concern "+n})).concat([{...valid,concern:" "}]).concat([{segmentId:tuck.id} as typeof valid])));
  await expect(panel(page).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByTestId("review-dropped")).toHaveText("3 returned items were dropped: 1 over the limit of three, 1 malformed, 1 unusable concern.");
  await check(answer(id,[{...valid,segmentId:"source-fold"}]));
  await expect(panel(page)).toContainText("No returned item passed the checks.");
  await expect(page.getByTestId("review-dropped")).toHaveText("1 returned item was dropped: 1 quote not in the original words.");
  expect(network).toEqual([]);
});

test("a reply that fills the box is refused as cut short, and prose with its own braces is refused, with nothing shown",async({page})=>{
  await page.goto("./");
  await page.getByRole("button",{name:/2 Check/}).click();
  await page.getByText("More tools").click();
  const seen=watchNetwork(page), before=await gate(page);
  await page.getByRole("button",{name:"Copy review request"}).click();
  const id=requestIdOf(await page.getByTestId("review-request").inputValue());
  const box=page.getByTestId("review-reply");
  await expect(box).toHaveAttribute("maxlength","20000");

  // Far over the limit, and valid if read whole: 400 copies of a usable item under the right ID.
  const long=answer(id,Array.from({length:400},()=>valid));
  expect(long.length).toBeGreaterThan(40_000);
  await box.fill(long);
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(status(page)).toContainText("reaches the limit of 20,000 characters");
  await expect(panel(page)).toHaveCount(0);
  // The same reply as the box would hold it after a real paste: cut at the limit.
  await box.fill(long.slice(0,20_000));
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(status(page)).toContainText("reaches the limit of 20,000 characters");
  await expect(panel(page)).toHaveCount(0);

  // Prose with braces of its own around a correct answer hides the ID.
  await box.fill("I marked each one {like this}.\n"+answer(id,[valid]));
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(status(page)).toContainText("does not repeat this request's ID");
  await expect(panel(page)).toHaveCount(0);
  // Prose with square brackets keeps the ID but leaves no readable list: the panel says so and shows no item.
  await box.fill(answer(id,[valid])+"\n[end of review]");
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(panel(page)).toContainText("The reply held no list of suggestions.");
  await expect(panel(page).getByRole("listitem")).toHaveCount(0);
  // The same answer with clean prose around it is read.
  await box.fill("Here is my review.\n"+answer(id,[valid])+"\nThe teacher decides.");
  await page.getByRole("button",{name:"Check reply"}).click();
  await expect(panel(page).getByRole("listitem")).toHaveCount(1);

  expect(await gate(page)).toEqual(before);
  expect(seen).toEqual([]);
});
