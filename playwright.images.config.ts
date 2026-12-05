import { defineConfig } from "@playwright/test";
import base, { appServer } from "./playwright.config";

// npm run readme-images: the README's screenshots and GIF, taken from the
// same production build and wiped database as the end-to-end tests
// (docs/adr/0032). Not a test, so CI never runs it.
export default defineConfig({
  ...base,
  testMatch: "readme-images.ts",
  // The app alone, without the fake Claude the tests use (ADR 0090). The
  // AI search shot needs a real answer, from the key in `.env`.
  webServer: appServer,
  retries: 0,
  reporter: "list",
  // A real Claude call and a video encode.
  timeout: 120_000,
});
