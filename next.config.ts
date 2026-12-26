import type { NextConfig } from "next";

const basePath = process.env.SKILL_COMPILER_BASE_PATH ?? "";
if (basePath !== "" && basePath !== "/skill-compiler") {
  throw new Error("Unexpected Skill Compiler static deployment path.");
}
// The default build is a static export with no server. SKILL_COMPILER_LIVE=1 builds a server
// deployment instead, which also picks up the *.live.ts route handlers.
const live = process.env.SKILL_COMPILER_LIVE === "1";
const config: NextConfig = live
  // The menu links to ./labs.html, which is a file in the static export. The server build serves that page at /labs.
  ? {reactStrictMode:true,basePath,env:{SKILL_COMPILER_LIVE:"1"},pageExtensions:["tsx","ts","live.ts"],rewrites:async()=>[{source:"/labs.html",destination:"/labs"}]}
  : {output:"export",reactStrictMode:true,basePath,env:{SKILL_COMPILER_LIVE:""}};
export default config;
