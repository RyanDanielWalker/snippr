import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

// npm run test:e2e:browsers: the same end-to-end tests in WebKit, the engine
// behind Safari, and in Firefox (docs/adr/0083). CI runs Chromium only, to
// keep every push quick, so run this by hand after a change to focus,
// keyboard handling, or layout. It needs the two browsers once:
// npx playwright install webkit firefox
//
// Both browsers run in one Playwright run, against one reset of the e2e
// database and one build. With one worker, Playwright finishes every WebKit
// test before Firefox starts. It used to be two runs, one per browser,
// because both together would start 8 demos against the limit of 5 an hour
// per address. Each demo test now clears that count first
// (e2e/demo-starts.ts). Running every spec twice on one database is safe:
// each member spec makes a user with a unique email, and the test that fills
// the guest AI ceiling empties it again when it's done.
export default defineConfig({
  ...base,
  projects: [
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
  // Headless WebKit once froze the page after a drag, and an expect that
  // normally gives up after 5 seconds waited 15 minutes. Four runs after it
  // passed. This caps a run, so a freeze fails it instead of hanging. Ten
  // minutes was the cap for one browser, so two get twenty.
  globalTimeout: 20 * 60_000,
});
