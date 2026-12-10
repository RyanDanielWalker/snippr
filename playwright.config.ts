import {
  defineConfig,
  devices,
  type PlaywrightTestConfig,
} from "@playwright/test";
import { e2eDatabase } from "./scripts/e2e-guard.mjs";
import { FAKE_APP_PORT } from "./e2e/fake-oauth-app";

// End-to-end tests run a production build against their own local database,
// wiped before every run (docs/adr/0019). Port 3100 so a dev server on 3000
// can keep running.
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;
// The fake Claude's port. The same as DEFAULT_PORT in
// scripts/fake-claude.mjs, which scripts/fake-claude.test.ts checks. It isn't
// imported from there because Playwright loads this config as CommonJS, and
// the fake uses `import.meta`, which only works in an ES module.
const FAKE_CLAUDE_PORT = 3101;

const database = e2eDatabase(process.env);
if (!database.ok) throw new Error(database.message);

type WebServer = NonNullable<PlaywrightTestConfig["webServer"]>;

/**
 * The app as the tests run it, with no Claude settings of its own. The
 * tests add the fake's below. playwright.images.config.ts uses it as it is,
 * so the README's screenshots get a real answer from the key in `.env`.
 */
export const appServer = {
  command: `npm run e2e:db && npm run build && npm run start -- --port ${PORT}`,
  url: baseURL,
  // Always start fresh: reusing a running server would skip the reset.
  reuseExistingServer: false,
  // The reset and a production build take a minute or two.
  timeout: 240_000,
  env: {
    DATABASE_URL: database.url,
    NEXTAUTH_URL: baseURL,
  },
} satisfies WebServer;

/**
 * A fake Anthropic API on port 3101 (scripts/fake-claude.mjs, ADR 0090).
 * The SDK reads ANTHROPIC_BASE_URL itself, so pointing the app at the fake
 * needs no change to src/lib/ai.ts. The key is made up: the fake never
 * checks it, and setting it here wins over the real one in `.env`, which
 * Next only reads for variables that aren't already set.
 */
const fakeClaudeEnv = {
  ANTHROPIC_BASE_URL: `http://localhost:${FAKE_CLAUDE_PORT}`,
  ANTHROPIC_API_KEY: "sk-ant-fake-e2e-only",
};

/**
 * The one extra app the consent page trusts on the test build: the fake
 * that e2e/oauth.spec.ts starts (e2e/fake-oauth-app.ts, ADR 0093).
 * testClientHost in src/lib/oauth-clients.ts accepts only localhost here,
 * and only when the app itself runs on localhost.
 */
const fakeAppEnv = {
  OAUTH_TEST_CLIENT_HOST: `localhost:${FAKE_APP_PORT}`,
};

export default defineConfig({
  testDir: "e2e",
  // One flow that shares a database; nothing to gain from parallel workers.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `node scripts/fake-claude.mjs ${FAKE_CLAUDE_PORT}`,
      port: FAKE_CLAUDE_PORT,
      // A fake left over from another run would answer just as well, but a
      // stray process on the port might not be the fake at all.
      reuseExistingServer: false,
    },
    {
      ...appServer,
      env: { ...appServer.env, ...fakeClaudeEnv, ...fakeAppEnv },
    },
  ],
});
