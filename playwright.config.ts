import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir:"./e2e",
  // The private loopback mock is a single bounded operator, just like the app.
  fullyParallel:false,
  use:{
    baseURL:"http://127.0.0.1:4173",
    browserName:"chromium",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH} : {},
  },
  webServer:[{command:"python3 -m http.server 4173 --bind 127.0.0.1 --directory out",url:"http://127.0.0.1:4173",reuseExistingServer:!process.env.CI,timeout:20_000},{command:"node --import tsx e2e/mock-local.ts",url:"http://127.0.0.1:4174",reuseExistingServer:!process.env.CI,timeout:20_000}],
});
