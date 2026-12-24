import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const base = process.env.SKILL_COMPILER_BASE_PATH ?? "";
const root = resolve("out");
const html = readFileSync(resolve(root, "index.html"), "utf8");
assert.match(html, /Compile human expertise/);
const references = [...html.matchAll(/(?:src|href)="([^"]+\/_next\/static\/[^"]+|\/_next\/static\/[^"]+)"/g)].map(m => m[1]!);
assert.ok(references.length > 0, "expected Next static bundles");
for (const ref of references) {
  assert.ok(ref.startsWith(base + "/_next/static/"), "all assets must use the deployment base path");
  const path = resolve(root, ref.slice(base.length + 1).split("?")[0]!);
  assert.ok(path.startsWith(root + "/") && existsSync(path), "static asset referenced in HTML must exist");
}
assert.ok(!html.includes("SARVAM_API_KEY="), "static page must not include a credential");
console.log("PASS: static export exists and bundle references resolve at the deployment base path.");
