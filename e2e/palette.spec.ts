import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import { hashSessionToken } from "../src/lib/session-tokens";
import { isApplePlatform } from "../src/lib/shortcuts";
import { e2eDatabase } from "../scripts/e2e-guard.mjs";

// The command palette and the keyboard shortcuts (ADR 0086). Signed in as a
// member rather than through the demo, because each demo start counts
// against one address's five an hour, and the other specs use four. The
// member is made the way NextAuth would leave them after OAuth, like
// connect.spec.ts and theme.spec.ts do.

/** A member with two folders, three snippets, and one of them archived. */
async function seedMember(): Promise<{
  sessionToken: string;
  debounceId: string;
}> {
  const database = e2eDatabase(process.env);
  if (!database.ok) throw new Error(database.message);
  const prisma = new PrismaClient({
    datasources: { db: { url: database.url } },
  });
  const sessionToken = randomBytes(32).toString("hex");
  try {
    const user = await prisma.user.create({
      data: {
        name: "Palette",
        // Unique, so CI's retry of a failed test doesn't trip on the first
        // attempt's user.
        email: `palette-${sessionToken.slice(0, 8)}@example.com`,
        emailVerified: new Date(),
        sessions: {
          create: {
            sessionToken: hashSessionToken(sessionToken),
            expires: new Date(Date.now() + 60 * 60 * 1000),
          },
        },
      },
    });
    const frontend = await prisma.folder.create({
      data: { name: "Frontend", userId: user.id },
    });
    await prisma.folder.create({ data: { name: "Backend", userId: user.id } });
    const debounce = await prisma.snippet.create({
      data: {
        title: "Debounce",
        code: "export const debounce = () => {};",
        language: "typescript",
        tags: ["timing"],
        userId: user.id,
        folderId: frontend.id,
      },
    });
    await prisma.snippet.create({
      data: {
        title: "Retry with backoff",
        code: "async function retry() {}",
        language: "typescript",
        tags: [],
        userId: user.id,
      },
    });
    await prisma.snippet.create({
      data: {
        title: "Old migration",
        code: "ALTER TABLE x;",
        language: "sql",
        tags: [],
        userId: user.id,
        archivedAt: new Date(),
      },
    });
    return { sessionToken, debounceId: debounce.id };
  } finally {
    await prisma.$disconnect();
  }
}

// ⌘K or Ctrl+K, going by the user agent the way the page does
// (src/lib/shortcuts.ts). Not Playwright's ControlOrMeta, which goes by the
// machine running the test: "Desktop Chrome" says it's on Windows even on a
// Mac, so the page wants Ctrl there while ControlOrMeta would send ⌘.
async function paletteKey(page: Page) {
  const userAgent = await page.evaluate(() => navigator.userAgent);
  return isApplePlatform(userAgent) ? "Meta+k" : "Control+k";
}

async function openPalette(page: Page) {
  await page.keyboard.press(await paletteKey(page));
  const palette = page.getByRole("dialog", { name: "Jump to" });
  await expect(palette).toBeVisible();
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();
  return { palette, input };
}

// Takes focus off whatever has it, so a single key counts as a shortcut.
async function blur(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
}

test("the palette and shortcuts reach snippets, folders, themes, and AI search", async ({
  page,
  baseURL,
}) => {
  const { sessionToken, debounceId } = await seedMember();
  await page
    .context()
    .addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL },
    ]);
  await page.goto("/dashboard");
  // The view's heading, over the cards. The sidebar has its own h2.
  const heading = page.locator("h2[data-focus-fallback]");
  const search = page.getByRole("textbox", { name: "Search snippets" });

  // The header button opens it too, and says which key does.
  const jump = page.getByRole("button", { name: "Jump to" });
  await expect(jump).toHaveAttribute("aria-keyshortcuts", /\+K$/);
  await jump.click();
  await expect(page.getByRole("dialog", { name: "Jump to" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Jump to" })).toBeHidden();

  // Open a snippet that isn't on screen: in Backend, Debounce's card isn't
  // there, so the palette goes to Frontend first and opens its preview.
  await page.getByRole("button", { name: /^Backend/ }).click();
  await expect(heading).toHaveText("Backend");
  let { palette, input } = await openPalette(page);
  await input.fill("deb");
  // The first row is highlighted, and the text box points at it.
  const first = palette.getByRole("option").first();
  await expect(first).toHaveAttribute("aria-selected", "true");
  await expect(first).toContainText("Debounce");
  await expect(input).toHaveAttribute(
    "aria-activedescendant",
    (await first.getAttribute("id"))!,
  );
  await input.press("Enter");
  await expect(palette).toBeHidden();
  await expect(heading).toHaveText("Frontend");
  const preview = page.getByRole("dialog", { name: "Debounce" });
  await expect(preview).toBeVisible();
  // No shortcut fires while a dialog is open: the palette stays shut.
  await page.keyboard.press(await paletteKey(page));
  await expect(page.getByRole("dialog", { name: "Jump to" })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();

  // The arrow keys move the highlight, wrapping at the ends, and an
  // archived snippet opens in the Archive.
  ({ palette, input } = await openPalette(page));
  await input.fill("old");
  const options = palette.getByRole("option");
  // "Old migration" and Ask AI.
  await expect(options).toHaveCount(2);
  await input.press("ArrowUp");
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await input.press("ArrowDown");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await input.press("Enter");
  await expect(heading).toHaveText("Archive");
  await expect(
    page.getByRole("dialog", { name: "Old migration" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // A folder, by name.
  ({ palette, input } = await openPalette(page));
  // "backend", not "back", which Retry with backoff matches too.
  await input.fill("backend");
  await input.press("Enter");
  await expect(heading).toHaveText("Backend");

  // A theme. ⌘K again closes the palette instead.
  ({ palette, input } = await openPalette(page));
  await input.fill("synthwave");
  await expect(palette.getByRole("option").first()).toContainText(
    "Theme: Synthwave",
  );
  await input.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "synthwave");
  ({ palette, input } = await openPalette(page));
  await expect(
    palette.getByRole("option", { name: /Theme: Synthwave/ }),
  ).toContainText("Current");
  await input.press(await paletteKey(page));
  await expect(palette).toBeHidden();

  // Ask AI runs an AI search with the same words. The search route is
  // answered here, so no request reaches Claude.
  await page.route("**/api/snippets/search", (route) =>
    route.fulfill({
      json: [{ id: debounceId }],
    }),
  );
  ({ palette, input } = await openPalette(page));
  await input.fill("wait for a pause");
  await expect(palette.getByRole("option").last()).toHaveText(
    'Ask AI: "wait for a pause"',
  );
  await input.press("ArrowUp");
  await input.press("Enter");
  const aiSearch = page.getByRole("textbox", {
    name: "Describe the snippet you're looking for",
  });
  await expect(aiSearch).toHaveValue("wait for a pause");
  await expect(aiSearch).toBeFocused();
  await expect(heading).toHaveText("Whole library");
  await expect(
    page.getByRole("article", { name: "Debounce", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "✦ AI search" }).click();

  // "/" jumps to the search box, and isn't typed into it.
  await blur(page);
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  // While typing, the single keys are just letters.
  await page.keyboard.type("n?");
  await expect(search).toHaveValue("n?");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await search.fill("");

  // N opens a new snippet form.
  await blur(page);
  await page.keyboard.press("n");
  const form = page.getByRole("dialog", { name: "New snippet" });
  await expect(form).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();

  // ? lists the shortcuts, and the palette can open the same list.
  await page.keyboard.press("?");
  const list = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(list).toBeVisible();
  await expect(list).toContainText("Jump to the search box");
  await list.getByRole("button", { name: "Close" }).click();
  await expect(list).toBeHidden();
  ({ palette, input } = await openPalette(page));
  await input.fill("keyboard");
  await input.press("Enter");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");

  // Escape puts focus back where it was before the palette opened.
  await search.focus();
  ({ palette, input } = await openPalette(page));
  await input.press("Escape");
  await expect(search).toBeFocused();
});
