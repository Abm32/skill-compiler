import {test,expect} from "@playwright/test";

test("public Skill Labs is navigable and does not invoke any cloud API",async({page},testInfo)=>{
  const requests:{url:string;method:string}[]=[];
  page.on("request",request=>{
    const url=new URL(request.url());
    if(url.protocol==="http:"||url.protocol==="https:")requests.push({url:request.url(),method:request.method()});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  // The Skill Labs link now lives behind the header menu.
  await page.getByRole("button",{name:"Menu"}).click();
  await page.getByRole("link",{name:"Skill Labs"}).click();
  await expect(page.getByRole("heading",{name:"Better questions. Better lessons."})).toBeVisible();
  await expect(page.getByText("Offline preview",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Run selected lab"})).toBeDisabled();
  for(const name of [/Route learner confusion/,/Scan a cue card/,/Clean a spoken question/,/Dub a micro-lesson/]){
    await page.getByRole("button",{name}).click();
    await expect(page.getByRole("button",{name:"Run selected lab"})).toBeDisabled();
  }
  for(const name of [/Practice check-in/,/Teacher QA assistant/]){
    await page.getByRole("button",{name}).click();
    await expect(page.getByText("Workspace setup required",{exact:true})).toBeVisible();
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  // The landing studio and Labs both discover local status on loopback; no provider calls or writes.
  const origin=new URL(page.url()).origin;
  const unexpected=requests.filter(request=>{
    const url=new URL(request.url);
    return url.origin!==origin||request.method!=="GET"||
      (url.pathname.startsWith("/api/")&&!["/api/operator/status","/api/operator/lab-status"].includes(url.pathname));
  });
  expect(unexpected).toEqual([]);
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole("button",{name:/Rehearse a step/}).click();
  await page.screenshot({path:testInfo.outputPath("skill-labs-preview.png"),fullPage:true});
});

test("local mock completes two advisory labs without changing the source project",async({page})=>{
  await page.goto("http://127.0.0.1:4174/labs.html");
  await expect(page.getByText("Private operator ready")).toBeVisible();
  const consent=page.getByLabel(/I have permission to send this selected input/);
  await expect(page.getByRole("button",{name:"Run selected lab"})).toBeDisabled();
  await consent.check();
  await page.getByRole("button",{name:"Run selected lab"}).click();
  await expect(page.getByRole("heading",{name:"Candidate questions"})).toBeVisible();
  await expect(page.getByText("Which flap should I use?",{exact:true})).toBeVisible();
  await expect(consent).not.toBeChecked();
  await page.getByRole("button",{name:/Route learner confusion/}).click();
  await consent.check();
  await page.getByLabel(/Question \(the default is synthetic\)/).fill("Which flap is open?");
  await expect(consent).not.toBeChecked();
  await consent.check();
  await page.getByRole("button",{name:"Run selected lab"}).click();
  await expect(page.getByRole("heading",{name:"Suggested route: ambiguity"})).toBeVisible();
  await expect(page.getByText(/no lesson has changed/)).toBeVisible();
  await page.getByRole("link",{name:"Lesson studio"}).click();
  await page.getByRole("button",{name:"02 Debug"}).click();
  await expect(page.getByTestId("publish")).toBeDisabled();
});
