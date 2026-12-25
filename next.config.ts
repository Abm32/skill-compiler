import type { NextConfig } from "next";

const basePath = process.env.SKILL_COMPILER_BASE_PATH ?? "";
if (basePath !== "" && basePath !== "/skill-compiler") {
  throw new Error("Unexpected Skill Compiler static deployment path.");
}
// The default build is a static export with no server. SKILL_COMPILER_LIVE=1 builds a server
// deployment instead, which also picks up the *.live.ts route handlers.
const live = process.env.SKILL_COMPILER_LIVE === "1";
const config: NextConfig = live
  ? {reactStrictMode:true,basePath,env:{SKILL_COMPILER_LIVE:"1"},pageExtensions:["tsx","ts","live.ts"]}
  : {output:"export",reactStrictMode:true,basePath,env:{SKILL_COMPILER_LIVE:""}};
export default config;
