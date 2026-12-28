import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import { hashSessionToken } from "../src/lib/session-tokens";
import { e2eDatabase } from "../scripts/e2e-guard.mjs";

// The dashboard only names what's on the screen. Below 768px the sidebar is a
// drawer behind the Folders button, so the words say "Folders", and where a
// card can't be dragged, they say Move (src/components/ScreenWords.tsx).
//
// Signed in as a member with one snippet and an empty folder, so archiving
// that snippet empties the library.

async function signIn(page: Page, baseURL: string | undefined) {
  const database = e2eDatabase(process.env);
  if (!database.ok) throw new Error(database.message);
  const prisma = new PrismaClient({
    datasources: { db: { url: database.url } },
  });
  const sessionToken = randomBytes(32).toString("hex");
  try {
    const user = await prisma.user.create({
      data: {
        name: "Words",
        email: `words-${sessionToken.slice(0, 8)}@example.com`,
        emailVerified: new Date(),
        sessions: {
          create: {
            sessionToken: hashSessionToken(sessionToken),
            expires: new Date(Date.now() + 60 * 60 * 1000),
          },
        },
      },
    });
    await prisma.folder.create({ data: { name: "Shell", userId: user.id } });
    await prisma.snippet.create({
      data: {
        title: "Debounce",
        code: "// Debounce",
        language: "typescript",
        tags: [],
        userId: user.id,
      },
    });
  } finally {
    await prisma.$disconnect();
  }
  await page
    .context()
    .addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL! },
    ]);
  await page.goto("/dashboard");
}

const WIDE = { width: 1280, height: 720 };
const PHONE = { width: 375, height: 667 };

const drag = "Drag a snippet here, or make one while the folder is open.";
const move =
  "Press Move on a snippet's card to put it here, or make one while the folder is open.";

/** Archives the one snippet, which empties the library. */
async function archiveIt(page: Page) {
  await page
    .getByRole("article", { name: "Debounce" })
    .getByRole("button", { name: "Archive", exact: true })
    .click();
  await expect(page.getByText("Everything's archived.")).toBeVisible();
}

test("with a mouse, the words follow the window's width", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize(WIDE);
  await signIn(page, baseURL);

  await page.getByRole("button", { name: /^Shell/ }).click();
  await expect(page.getByText(drag)).toBeVisible();
  await expect(page.getByText(move)).toBeHidden();
  // Narrow, the folders are behind a button, so there's nowhere to drop.
  await page.setViewportSize(PHONE);
  await expect(page.getByText(drag)).toBeHidden();
  await expect(page.getByText(move)).toBeVisible();

  await page.setViewportSize(WIDE);
  await page.getByRole("button", { name: /^All snippets/ }).click();
  await archiveIt(page);
  await expect(
    page.getByText("Archived. It's under Archive in the sidebar."),
  ).toBeVisible();
  await expect(
    page.getByText("Open Archive in the sidebar to bring a snippet back."),
  ).toBeVisible();
  await expect(page.getByText(/^Open Folders/)).toBeHidden();
});

test.describe("by touch", () => {
  test.use({ viewport: PHONE, isMobile: true, hasTouch: true });

  test("a phone says Folders and Move", async ({ page, baseURL }) => {
    await signIn(page, baseURL);
    const folders = page.getByRole("button", { name: "Folders", exact: true });

    await folders.click();
    await page.getByRole("button", { name: /^Shell/ }).click();
    await expect(page.getByText(move)).toBeVisible();
    await expect(page.getByText(drag)).toBeHidden();

    await folders.click();
    await page.getByRole("button", { name: /^All snippets/ }).click();
    await archiveIt(page);
    await expect(
      page.getByText("Archived. It's under Archive in Folders."),
    ).toBeVisible();
    await expect(
      page.getByText("Open Folders, then Archive, to bring a snippet back."),
    ).toBeVisible();
    await expect(page.getByText(/in the sidebar/)).toBeHidden();

    // What it says to do works.
    await folders.click();
    await page.getByRole("button", { name: /^Archive/ }).click();
    await expect(page.getByRole("article", { name: "Debounce" })).toBeVisible();
  });

  test("a wide touch screen has the sidebar but can't drag", async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, baseURL);
    await page.getByRole("button", { name: /^Shell/ }).click();
    await expect(page.getByText(move)).toBeVisible();
    await expect(page.getByText(drag)).toBeHidden();
    await page.getByRole("button", { name: /^All snippets/ }).click();
    await archiveIt(page);
    await expect(
      page.getByText("Open Archive in the sidebar to bring a snippet back."),
    ).toBeVisible();
  });
});
