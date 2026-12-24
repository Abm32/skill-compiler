import type { NextConfig } from "next";

const basePath = process.env.SKILL_COMPILER_BASE_PATH ?? "";
if (basePath !== "" && basePath !== "/skill-compiler") {
  throw new Error("Unexpected Skill Compiler static deployment path.");
}
const config: NextConfig = {output:"export",reactStrictMode:true,basePath};
export default config;
