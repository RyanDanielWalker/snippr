import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { searchExample } from "../src/lib/landing-samples";
import {
  THEME_NAMES,
  THEMES,
  themeAttribute,
  type Theme,
} from "../src/lib/theme";
import { OAUTH_SCOPE, SAVE_CHOICE_LABEL } from "../src/lib/oauth-server";
import { hashSessionToken } from "../src/lib/session-tokens";
import { e2eDatabase } from "../scripts/e2e-guard.mjs";

// The README's images, taken from the real app (docs/adr/0032). Run with
// `npm run readme-images`, which builds and serves the app like the
// end-to-end tests do, on the same database, wiped first.
//
// The AI search shot calls the real Claude, so .env needs ANTHROPIC_API_KEY.
// The GIF needs ffmpeg on PATH.

const OUT = path.join(__dirname, "..", "docs", "images");
mkdirSync(OUT, { recursive: true });

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 667 };

// Every desktop shot says it's Chrome on a Mac, so the header's Jump to
// button reads "⌘K" like the README, whichever machine takes the shot.
// Playwright's own desktop Chrome says it's on Windows, which reads
// "Ctrl K" (docs/adr/0086). Phones get no button, so they keep their own.
const MAC_CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function card(page: Page, title: string) {
  return page.getByRole("article", { name: title, exact: true });
}

async function startDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(card(page, "Debounce")).toBeVisible();
  // The images show the library. The demo's checklist (ADR 0049) is there
  // for visitors, so it's closed first, and its cookie keeps it closed.
  await page.getByRole("button", { name: "Close things to try" }).click();
}

// Every theme but the default, which dashboard.png and phone.png show.
// Each gets a wide shot and a phone shot, named after its data-theme value.
const OTHER_THEMES = THEMES.filter((theme) => theme !== "default");

function themeMenu(page: Page) {
  return page.getByRole("group", { name: "Theme" });
}

// Through the header's Theme menu, the way a visitor does it, at every
// width (ADR 0078). The menu closes on a pick.
async function pickTheme(page: Page, theme: Theme) {
  await page.getByRole("button", { name: "Theme", exact: true }).click();
  await themeMenu(page)
    .getByRole("button", { name: THEME_NAMES[theme] })
    .click();
  await expect(themeMenu(page)).toBeHidden();
  const attribute = themeAttribute(theme);
  if (attribute) {
    await expect(page.locator("html")).toHaveAttribute("data-theme", attribute);
  } else {
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  }
}

// Fonts and syntax colors arrive after the page does; a shot taken before
// them shows fallback type. Transitions are finished first, or a theme
// switch is caught halfway through its color change.
async function shoot(
  page: Page,
  name: string,
  options: { fullPage?: boolean; clip?: Rect } = {},
) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(OUT, name),
    ...options,
    animations: "disabled",
  });
}

type Rect = { x: number; y: number; width: number; height: number };

test("desktop: dashboard, AI search, every theme, the menu", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: DESKTOP,
    deviceScaleFactor: 2,
    userAgent: MAC_CHROME,
  });
  const page = await context.newPage();
  await startDemo(page);
  await shoot(page, "dashboard.png");

  await page.getByRole("button", { name: "✦ AI search" }).click();
  await page
    .getByRole("textbox", { name: "Describe the snippet you're looking for" })
    .fill(searchExample.query);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Searching your whole library...")).toBeHidden({
    timeout: 30_000,
  });
  await expect(card(page, "Debounce")).toBeVisible();
  await shoot(page, "ai-search.png");
  await page.getByRole("button", { name: "✦ AI search" }).click();

  for (const theme of OTHER_THEMES) {
    await pickTheme(page, theme);
    await shoot(page, `${theme}.png`);
  }

  // The menu open, in the default theme. The menu is small on a whole
  // page, so this is the top right corner of it: half the width and half
  // the height, which keeps the other shots' shape. It's the corner the
  // Theme button sits in, so the menu is inside it.
  await pickTheme(page, "default");
  await page.getByRole("button", { name: "Theme", exact: true }).click();
  await expect(themeMenu(page)).toBeVisible();
  const clip = {
    x: DESKTOP.width / 2,
    y: 0,
    width: DESKTOP.width / 2,
    height: DESKTOP.height / 2,
  };
  const menu = await themeMenu(page).boundingBox();
  if (
    !menu ||
    menu.x < clip.x ||
    menu.x + menu.width > clip.x + clip.width ||
    menu.y + menu.height > clip.height
  ) {
    throw new Error("The Theme menu isn't in the top right corner");
  }
  await shoot(page, "theme-picker.png", { clip });

  await context.close();
});

// The command palette open over the dashboard, in the default theme
// (docs/adr/0086). "de" is typed because it shows a snippet, two actions,
// and the Ask AI row, and nothing is cut off. A single "d" fills the box
// past Ask AI, since the theme rows match "dark". It's opened from the
// header's button rather than the key, so the shot doesn't depend on
// whether the machine taking it is a Mac.
test("palette: the command palette", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: DESKTOP,
    deviceScaleFactor: 2,
    userAgent: MAC_CHROME,
  });
  const page = await context.newPage();
  await startDemo(page);
  await page.getByRole("button", { name: "Jump to" }).click();
  const palette = page.getByRole("dialog", { name: "Jump to" });
  await palette.getByRole("combobox").fill("de");
  await expect(palette.getByRole("option").last()).toContainText("Ask AI");
  await shoot(page, "palette.png");
  await context.close();
});

test("phone: every theme", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: PHONE,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await startDemo(page);
  await shoot(page, "phone.png");

  for (const theme of OTHER_THEMES) {
    await pickTheme(page, theme);
    await shoot(page, `phone-${theme}.png`);
  }

  await context.close();
});

// Guests can't make tokens, so this signs in a member the way NextAuth
// would after OAuth: a user and a session row, and the session cookie. The
// row holds the token's hash and the cookie the token (docs/adr/0061).
//
// The member also has Claude Code connected through OAuth, so Connected apps
// shows a row. The Connect page lists a connection only while it has a
// refresh token that works (docs/adr/0093), so it gets one. Its hash is made
// up: nothing ever signs in with it.
//
// That connection can save and the token is made read-only, so the picture
// shows both kinds of access (docs/adr/0102).
test("connect: a new token and its setup", async ({ browser, baseURL }) => {
  const database = e2eDatabase(process.env);
  if (!database.ok) throw new Error(database.message);
  const prisma = new PrismaClient({
    datasources: { db: { url: database.url } },
  });
  const sessionToken = randomBytes(32).toString("hex");
  try {
    await prisma.user.create({
      data: {
        name: "README",
        email: "readme@example.com",
        emailVerified: new Date(),
        sessions: {
          create: {
            sessionToken: hashSessionToken(sessionToken),
            expires: new Date(Date.now() + 60 * 60 * 1000),
          },
        },
        oauthConnections: {
          create: {
            clientId: "https://claude.ai/oauth/claude-code-client-metadata",
            clientName: "Claude Code",
            scope: OAUTH_SCOPE,
            lastUsedAt: new Date(),
            tokens: {
              create: {
                tokenHash: randomBytes(32).toString("hex"),
                kind: "REFRESH",
                resource: `${baseURL}/api/mcp`,
                expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
              },
            },
          },
        },
      },
    });
  } finally {
    await prisma.$disconnect();
  }

  const context = await browser.newContext({
    viewport: DESKTOP,
    deviceScaleFactor: 2,
    userAgent: MAC_CHROME,
  });
  await context.addCookies([
    { name: "next-auth.session-token", value: sessionToken, url: baseURL },
  ]);
  const page = await context.newPage();
  await page.goto("/connect");
  await page
    .getByLabel("Name it after where it'll live")
    .fill("Cursor on my laptop");
  await page.getByRole("checkbox", { name: SAVE_CHOICE_LABEL }).uncheck();
  await page.getByRole("button", { name: "Make a token" }).click();
  await expect(page.getByText("Here's your token")).toBeVisible();
  await expect(page.getByText("Can search and read, not save")).toBeVisible();

  // It's a throwaway token in a wiped database, but a picture of one still
  // reads as a leaked secret.
  await page.evaluate(() => {
    for (const pre of document.querySelectorAll("pre")) {
      pre.textContent = (pre.textContent ?? "").replace(
        /snippr_[A-Za-z0-9_-]+/g,
        "snippr_••••••••••••••••",
      );
    }
  });
  await shoot(page, "connect.png", { fullPage: true });

  await context.close();
});

// Headless Chromium draws no pointer, so the GIF gets one that follows the
// mouse events Playwright sends.
const POINTER = `
addEventListener("DOMContentLoaded", () => {
  const dot = document.createElement("div");
  dot.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;background:rgba(255,255,255,.85);border:2px solid #111;left:-40px;top:-40px;transition:transform .1s";
  document.body.append(dot);
  addEventListener("mousemove", (e) => { dot.style.left = e.clientX + "px"; dot.style.top = e.clientY + "px"; }, true);
  addEventListener("mousedown", () => { dot.style.transform = "scale(.7)"; }, true);
  addEventListener("mouseup", () => { dot.style.transform = ""; }, true);
});`;

async function recordedPage(browser: Browser) {
  // Start the demo off camera, then record from the dashboard on.
  const setup = await browser.newContext({
    viewport: DESKTOP,
    userAgent: MAC_CHROME,
  });
  const setupPage = await setup.newPage();
  await startDemo(setupPage);
  const storageState = await setup.storageState();
  await setup.close();

  const context = await browser.newContext({
    viewport: DESKTOP,
    storageState,
    userAgent: MAC_CHROME,
    recordVideo: { dir: test.info().outputPath("video"), size: DESKTOP },
  });
  await context.addInitScript(POINTER);
  const page = await context.newPage();
  return { context, page, recordingStarted: Date.now() };
}

test("demo.gif: AI search, a new folder, drag and drop", async ({
  browser,
}) => {
  const { context, page, recordingStarted } = await recordedPage(browser);

  // Clicks glide instead of teleporting, so the pointer can be followed.
  async function click(name: string, role: "button" | "textbox" = "button") {
    const box = await page.getByRole(role, { name }).boundingBox();
    if (!box) throw new Error(`${name} isn't on screen`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
      steps: 25,
    });
    await page.mouse.down();
    await page.mouse.up();
  }

  await page.goto("/dashboard");
  await expect(card(page, "Debounce")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(640, 300);
  const trimStart = (Date.now() - recordingStarted) / 1000;
  await page.waitForTimeout(1200);

  // The toggle keeps focus, so the box needs its own click.
  await click("✦ AI search");
  await click("Describe the snippet you're looking for", "textbox");
  await page.keyboard.type(searchExample.query, { delay: 35 });
  await expect(
    page.getByRole("textbox", {
      name: "Describe the snippet you're looking for",
    }),
  ).toHaveValue(searchExample.query);
  await page.waitForTimeout(400);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Searching your whole library...")).toBeHidden({
    timeout: 30_000,
  });
  await expect(card(page, "Debounce")).toBeVisible();
  await page.waitForTimeout(2500);
  await click("✦ AI search");
  await page.waitForTimeout(600);

  await click("New folder");
  await page.keyboard.type("Python", { delay: 80 });
  await page.keyboard.press("Enter");
  const python = page.locator("aside").getByRole("button", { name: /^Python/ });
  await expect(python).toBeVisible();
  await page.waitForTimeout(600);

  // dnd-kit starts a drag after 8px of travel, so this moves in steps.
  const from = await card(page, "Retry with backoff")
    .getByRole("heading")
    .boundingBox();
  if (!from) throw new Error("The card isn't on screen");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2, {
    steps: 25,
  });
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 - 20, from.y, { steps: 5 });
  // Measured once the drag has started: the sidebar shows the Archive row
  // during a drag, which moves every folder down a row.
  await expect(
    page.locator("aside").getByRole("button", { name: /^Archive/ }),
  ).toBeVisible();
  const to = await python.boundingBox();
  if (!to) throw new Error("The folder isn't on screen");
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 40,
  });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await expect(page.getByText("Moved to Python.")).toBeVisible();
  await page.waitForTimeout(2000);

  const video = page.video();
  await context.close();
  if (!video) throw new Error("No video was recorded");
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-loglevel",
      "error",
      "-ss",
      trimStart.toFixed(2),
      "-i",
      await video.path(),
      "-vf",
      "fps=12,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",
      "-loop",
      "0",
      path.join(OUT, "demo.gif"),
    ],
    { stdio: "inherit" },
  );
});
