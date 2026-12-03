import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { hashSessionToken } from "../src/lib/session-tokens";
import { e2eDatabase } from "../scripts/e2e-guard.mjs";

// Enter and Escape while text is being composed with an IME (input method
// editor), the way Japanese or Chinese is typed: you type sounds, and Enter
// confirms the characters they turn into. That Enter, and the Escape that
// backs out of a composition, belong to the IME, not to Snippr
// (src/lib/ime.ts, 2026-12-01 audit, finding 4).
//
// A headless browser has no IME, so the test sends the key events one
// leaves behind. Chrome and Firefox mark them `isComposing: true`. Safari
// sends the confirming Enter after the composition has ended, with
// `isComposing: false` and `keyCode` 229, which means "an IME handled
// this key".
//
// Signed in as a member, not through the demo, because each demo start
// counts against one address's five an hour (see palette.spec.ts).

async function seedMember(): Promise<string> {
  const database = e2eDatabase(process.env);
  if (!database.ok) throw new Error(database.message);
  const prisma = new PrismaClient({
    datasources: { db: { url: database.url } },
  });
  const sessionToken = randomBytes(32).toString("hex");
  try {
    const user = await prisma.user.create({
      data: {
        name: "Composer",
        email: `ime-${sessionToken.slice(0, 8)}@example.com`,
        emailVerified: new Date(),
        sessions: {
          create: {
            sessionToken: hashSessionToken(sessionToken),
            expires: new Date(Date.now() + 60 * 60 * 1000),
          },
        },
      },
    });
    await prisma.folder.create({ data: { name: "Frontend", userId: user.id } });
    await prisma.snippet.create({
      data: {
        title: "Debounce",
        code: "export const debounce = () => {};",
        language: "typescript",
        tags: [],
        userId: user.id,
      },
    });
    return sessionToken;
  } finally {
    await prisma.$disconnect();
  }
}

/** The two ways a browser marks a key an IME is using. */
const COMPOSING = [
  { name: "isComposing", init: { isComposing: true } },
  { name: "Safari's keyCode 229", init: { keyCode: 229 } },
] as const;

/** Sends the keydown an IME leaves behind, then lets React run. */
async function composingKey(
  field: Locator,
  key: "Enter" | "Escape",
  init: { isComposing?: boolean; keyCode?: number },
) {
  await field.evaluate(
    (el, { key, init }) =>
      el.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      ),
    { key, init },
  );
}

/** Counts the requests to a path from here on. */
function countRequests(page: Page, method: string, path: string) {
  const seen: string[] = [];
  page.on("request", (req) => {
    if (req.method() === method && new URL(req.url()).pathname === path) {
      seen.push(req.url());
    }
  });
  return () => seen.length;
}

test("Enter and Escape that an IME is using are left alone", async ({
  page,
  baseURL,
}) => {
  const sessionToken = await seedMember();
  await page.context().addCookies([
    {
      name: "next-auth.session-token",
      value: sessionToken,
      url: baseURL!,
    },
  ]);
  await page.goto("/dashboard");

  // AI search: a composing Enter doesn't send the search, which would cost
  // one of the hour's calls on half-typed words. The route is answered
  // here, so no request reaches Claude.
  await page.route("**/api/snippets/search", (route) =>
    route.fulfill({ json: [] }),
  );
  const searches = countRequests(page, "POST", "/api/snippets/search");
  await page.getByRole("button", { name: "✦ AI search" }).click();
  const search = page.getByRole("textbox", {
    name: "Describe the snippet you're looking for",
  });
  await search.fill("待つ");
  for (const { init } of COMPOSING) {
    await composingKey(search, "Enter", init);
  }
  // A plain Enter does search, which also shows the two above were heard
  // and ignored, not lost.
  await search.press("Enter");
  await expect.poll(searches).toBe(1);
  await page.getByRole("button", { name: "✦ AI search" }).click();

  // A new folder: a composing Enter doesn't save the half-typed name, and a
  // composing Escape doesn't throw it away.
  const folderPosts = countRequests(page, "POST", "/api/folders");
  await page.getByRole("button", { name: "New folder" }).click();
  const name = page.getByRole("textbox", { name: "Folder name" });
  await name.fill("設定");
  for (const { init } of COMPOSING) {
    await composingKey(name, "Enter", init);
    await composingKey(name, "Escape", init);
  }
  // Still open with the name, and still editable: a save that had started
  // would make it read-only until it finished, and then close it.
  await expect(name).toBeEditable();
  await expect(name).toHaveValue("設定");
  await name.press("Enter");
  await expect(page.getByRole("button", { name: /^設定/ })).toBeVisible();
  expect(folderPosts()).toBe(1);

  // Renaming one: the same two keys.
  const folderPatches = countRequests(page, "PATCH", "/api/folders");
  await page.getByRole("button", { name: "Rename or delete Frontend" }).click();
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  const rename = page.getByRole("textbox", { name: "New name for Frontend" });
  await rename.fill("フロント");
  for (const { init } of COMPOSING) {
    await composingKey(rename, "Enter", init);
    await composingKey(rename, "Escape", init);
  }
  await expect(rename).toBeEditable();
  await expect(rename).toHaveValue("フロント");
  await rename.press("Enter");
  await expect(page.getByRole("button", { name: /^フロント/ })).toBeVisible();
  expect(folderPatches()).toBe(1);

  // On a phone the folders are a drawer, which closes on Escape unless a
  // folder name has marked it handled. An IME's Escape is left unmarked
  // now, so the drawer has to ignore it too, or it closes mid-word.
  await page.setViewportSize({ width: 375, height: 740 });
  await page.getByRole("button", { name: "Folders", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Folders" });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button", { name: "New folder" }).click();
  const phoneName = drawer.getByRole("textbox", { name: "Folder name" });
  await phoneName.fill("メモ");
  for (const { init } of COMPOSING) {
    await composingKey(phoneName, "Escape", init);
  }
  await expect(drawer).toBeVisible();
  await expect(phoneName).toHaveValue("メモ");
  // A plain Escape cancels the name and leaves the drawer open, as before.
  await phoneName.press("Escape");
  await expect(phoneName).toBeHidden();
  await expect(drawer).toBeVisible();
});
