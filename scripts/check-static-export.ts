import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const base = process.env.SKILL_COMPILER_BASE_PATH ?? "";
const root = resolve("out");
const html = readFileSync(resolve(root, "index.html"), "utf8");
assert.match(html, /Explain it once/);
assert.ok(html.includes('href="./walkthrough.mp4"') && existsSync(resolve(root, "walkthrough.mp4")), "the walkthrough the first screen links to must be in the export");
const labs = readFileSync(resolve(root,"labs.html"),"utf8");
assert.match(labs,/Skill Labs/);
const references = [...(html+labs).matchAll(/(?:src|href)="([^"]+\/_next\/static\/[^"]+|\/_next\/static\/[^"]+)"/g)].map(m => m[1]!);
assert.ok(references.length > 0, "expected Next static bundles");
for (const ref of references) {
  assert.ok(ref.startsWith(base + "/_next/static/"), "all assets must use the deployment base path");
  const path = resolve(root, ref.slice(base.length + 1).split("?")[0]!);
  assert.ok(path.startsWith(root + "/") && existsSync(path), "static asset referenced in HTML must exist");
}
assert.ok(!(html+labs).includes("SARVAM_API_KEY="), "static page must not include a credential");
console.log("PASS: static export exists and bundle references resolve at the deployment base path.");

const clientRoot=resolve(root,"_next/static");
for(const entry of readdirSync(clientRoot,{recursive:true,withFileTypes:true})) {
  if(!entry.isFile()||!entry.name.endsWith(".js"))continue;
  const text=readFileSync(resolve(entry.parentPath,entry.name),"utf8");
  assert.ok(!text.includes("https://api.sarvam.ai"),"provider endpoint must not be bundled in public client JavaScript");
}
console.log("PASS: no direct Sarvam endpoint in static client bundles.");
