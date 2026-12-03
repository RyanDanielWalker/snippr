import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import { hashSessionToken } from "../src/lib/session-tokens";
import { e2eDatabase } from "../scripts/e2e-guard.mjs";

// Dismissing a toast from the keyboard keeps focus on the page (ADR 0088).
// Pressing ✕ or Undo removes the toast that holds the focused button, and
// focus used to fall back to the top of the page. Now it goes to the next
// toast's ✕, and when none is left, back to where it was before it went
// into the toasts (2026-12-01 audit, finding 3).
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
        name: "Toaster",
        email: `toast-${sessionToken.slice(0, 8)}@example.com`,
        emailVerified: new Date(),
        sessions: {
          create: {
            sessionToken: hashSessionToken(sessionToken),
            expires: new Date(Date.now() + 60 * 60 * 1000),
          },
        },
      },
    });
    for (const title of [
      "Debounce",
      "Retry with backoff",
      "Slugify",
      "Chunk",
    ]) {
      await prisma.snippet.create({
        data: {
          title,
          code: `// ${title}`,
          language: "typescript",
          tags: [],
          userId: user.id,
        },
      });
    }
    return sessionToken;
  } finally {
    await prisma.$disconnect();
  }
}

test("focus stays on the page when a toast is dismissed", async ({
  page,
  baseURL,
}) => {
  const sessionToken = await seedMember();
  await page
    .context()
    .addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL! },
    ]);
  await page.goto("/dashboard");

  const card = (title: string) =>
    page.getByRole("article", { name: title, exact: true });
  const deleteCard = (title: string) =>
    card(title).getByRole("button", { name: "Delete", exact: true }).click();
  const toasts = page.getByRole("button", { name: "Dismiss" });

  // Two deletes, two toasts, each with Undo. Toasts with a button are never
  // merged (ADR 0070).
  await deleteCard("Debounce");
  await expect(card("Debounce")).toBeHidden();
  await deleteCard("Retry with backoff");
  await expect(card("Retry with backoff")).toBeHidden();
  await expect(toasts).toHaveCount(2);

  // Where focus was before it went into the toasts.
  const slugify = card("Slugify").getByRole("button", {
    name: "Slugify",
    exact: true,
  });
  await slugify.focus();

  // ✕ on the first toast: focus goes to the second toast's ✕, not its Undo,
  // so a second Enter can't undo a delete by accident.
  await toasts.first().focus();
  await page.keyboard.press("Enter");
  await expect(toasts).toHaveCount(1);
  await expect(toasts.first()).toBeFocused();

  // ✕ on the last one: focus goes back to Slugify's title.
  await page.keyboard.press("Enter");
  await expect(toasts).toHaveCount(0);
  await expect(slugify).toBeFocused();

  // Undo removes its toast too, and focus goes back the same way, with the
  // card restored.
  await deleteCard("Chunk");
  await slugify.focus();
  await page.getByRole("button", { name: "Undo" }).focus();
  await page.keyboard.press("Enter");
  await expect(card("Chunk")).toBeVisible();
  await expect(slugify).toBeFocused();
});
