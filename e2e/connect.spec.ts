import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import { hashToken } from "../src/lib/api-tokens";
import {
  ACCESS_TOKEN_PREFIX,
  OAUTH_READ_SCOPE,
  OAUTH_SCOPE,
  oauthServer,
} from "../src/lib/oauth-server";
import { hashSessionToken } from "../src/lib/session-tokens";
import { formatCreated } from "../src/lib/snippet-date";
import { e2eDatabase } from "../scripts/e2e-guard.mjs";

// The address an access token is good for: /api/mcp on the test build,
// which playwright.config.ts starts with NEXTAUTH_URL on port 3100.
const mcpResource = oauthServer({
  NEXTAUTH_URL: "http://localhost:3100",
}).resource;

/**
 * An app connected through OAuth, as pressing Allow and trading the code
 * would leave it: a connection holding a refresh token, so the Connect page
 * lists it, and an access token, so it can call /api/mcp.
 */
type SeededConnection = {
  clientName: string;
  createdAt: Date;
  /** What the app sends as `Authorization: Bearer ...`. */
  accessToken: string;
  /** What it was allowed. Leave it out for `snippets`, which may save. */
  scope?: string;
};

/**
 * A signed-in member: a user, a session row holding the token's hash, and
 * optionally some access tokens and connected apps. Returns the session
 * token for the cookie. The email is unique, so CI's retry of a failed test
 * doesn't trip on the first attempt's user.
 */
async function signInMember(
  name: string,
  // Leave out a token's scope for the column's default, which may save.
  apiTokens: { name: string; createdAt: Date; scope?: string }[] = [],
  connections: SeededConnection[] = [],
): Promise<string> {
  const database = e2eDatabase(process.env);
  if (!database.ok) throw new Error(database.message);
  const prisma = new PrismaClient({
    datasources: { db: { url: database.url } },
  });
  const sessionToken = randomBytes(32).toString("hex");
  try {
    await prisma.user.create({
      data: {
        name,
        email: `${name.toLowerCase()}-${sessionToken.slice(0, 8)}@example.com`,
        emailVerified: new Date(),
        sessions: {
          create: {
            sessionToken: hashSessionToken(sessionToken),
            expires: new Date(Date.now() + 60 * 60 * 1000),
          },
        },
        apiTokens: {
          create: apiTokens.map((t) => ({
            ...t,
            tokenHash: randomBytes(32).toString("hex"),
          })),
        },
        oauthConnections: {
          create: connections.map((c) => ({
            clientId: "https://claude.ai/oauth/claude-code-client-metadata",
            clientName: c.clientName,
            scope: c.scope ?? OAUTH_SCOPE,
            createdAt: c.createdAt,
            tokens: {
              create: [
                {
                  kind: "ACCESS" as const,
                  tokenHash: hashToken(c.accessToken),
                  resource: mcpResource,
                  expiresAt: new Date(Date.now() + 60 * 60 * 1000),
                },
                {
                  kind: "REFRESH" as const,
                  tokenHash: randomBytes(32).toString("hex"),
                  resource: mcpResource,
                  expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
                },
              ],
            },
          })),
        },
      },
    });
  } finally {
    await prisma.$disconnect();
  }
  return sessionToken;
}

// Making and revoking tokens from the keyboard (ADR 0082). Each step swaps
// out or removes the button that was pressed, and focus has to land on what
// replaced it, not back at the top of the page. A demo guest can't make
// tokens, so this signs in a member with signInMember, the way
// theme.spec.ts does.
test("focus follows a token being made, put away, and revoked", async ({
  page,
  baseURL,
}) => {
  const sessionToken = await signInMember("Connect");
  await page
    .context()
    .addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL },
    ]);
  await page.goto("/connect");

  const name = page.getByLabel("Name it after where it'll live");
  const make = page.getByRole("button", { name: "Make a token" });
  const tokens = page.getByRole("listitem");

  // Make swaps the form for the new token: focus goes to its Copy. Done
  // swaps it back: focus goes to the name field.
  for (const tokenName of ["Laptop", "Desktop"]) {
    await name.fill(tokenName);
    await make.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("button", { name: "Copy token", exact: true }),
    ).toBeFocused();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(name).toBeFocused();
  }
  await expect(tokens).toHaveCount(2);

  // Revoking a token takes its row away. Focus goes to the next token's
  // Revoke, and to the heading once there are none.
  // Revoke's name is its label plus the token's, and the list's order is
  // the server's, so the names are read off the rows.
  const firstName = await tokens.nth(0).locator("p").first().textContent();
  const secondName = await tokens.nth(1).locator("p").first().textContent();
  await page.getByRole("button", { name: `Revoke ${firstName}` }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(tokens).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: `Revoke ${secondName}` }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(tokens).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Your tokens" }),
  ).toBeFocused();
});

// A token's date is the day it was made where the reader is, not in UTC.
// The server can't know the reader's zone, so it sends the exact moment and
// the browser formats it (CreatedDate). One moment, read from both sides of
// the date line: 23:30 UTC on March 4 is already March 5 in Kiribati
// (UTC+14), and 08:00 UTC is still March 3 in American Samoa (UTC-11).
// Before the fix the page said "Mar 4, 2025" for both.
test("a token's date is in the reader's time zone", async ({
  browser,
  baseURL,
}) => {
  const cases = [
    {
      timezoneId: "Pacific/Kiritimati",
      createdAt: "2025-03-04T23:30:00Z",
      shown: "Made Mar 5, 2025 · Never used",
    },
    {
      timezoneId: "Pacific/Pago_Pago",
      createdAt: "2025-03-04T08:00:00Z",
      shown: "Made Mar 3, 2025 · Never used",
    },
  ];
  for (const { timezoneId, createdAt, shown } of cases) {
    const sessionToken = await signInMember("Zones", [
      { name: timezoneId, createdAt: new Date(createdAt) },
    ]);
    const context = await browser.newContext({ timezoneId });
    await context.addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL },
    ]);
    const page = await context.newPage();
    await page.goto("/connect");
    const row = page.getByRole("listitem").filter({ hasText: timezoneId });
    await expect(row.getByText(/^Made /)).toHaveText(shown);
    // The exact moment stays in the markup, whatever the zone.
    await expect(row.locator("time")).toHaveAttribute(
      "datetime",
      new Date(createdAt).toISOString(),
    );
    await context.close();
  }
});

// A token's line says when an MCP client last used it (ADR 0092). The
// request records the use after its response is sent, so the page may not
// see it on the first reload, and the check retries.
test("a token's line says when it was last used", async ({ page, baseURL }) => {
  const sessionToken = await signInMember("LastUsed");
  await page
    .context()
    .addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL },
    ]);
  await page.goto("/connect");

  await page.getByLabel("Name it after where it'll live").fill("Laptop");
  await page.getByRole("button", { name: "Make a token" }).click();
  const token = await page
    .locator("pre")
    .filter({ hasText: /^snippr_\S+$/ })
    .textContent();
  await page.getByRole("button", { name: "Done" }).click();

  const line = page
    .getByRole("listitem")
    .filter({ hasText: "Laptop" })
    .getByText(/^Made /);
  await expect(line).toHaveText(/ · Never used$/);

  // Any MCP request counts. This one asks for the tool list.
  const res = await page.request.post("/api/mcp", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/event-stream",
    },
    data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });
  expect(res.status()).toBe(200);

  // Today, in the browser's time zone, the way the page formats it.
  const timeZone = await page.evaluate(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const today = formatCreated(new Date().toISOString(), timeZone);
  await expect(async () => {
    await page.reload();
    // Made and used in the same minute, so both dates are today.
    await expect(line).toHaveText(`Made ${today} · Last used ${today}`, {
      timeout: 1_000,
    });
  }).toPass({ timeout: 10_000 });
});

// Each token's row says whether it can save (ADR 0102), in the words an app's
// row uses, and Revoke's description ends with it, after the dates, so a
// screen reader hears it too.
test("a token's row says what it can do", async ({ page, baseURL }) => {
  const createdAt = new Date("2026-12-01T12:00:00Z");
  const sessionToken = await signInMember("Access", [
    { name: "Laptop", createdAt },
    { name: "Cursor", createdAt, scope: OAUTH_READ_SCOPE },
  ]);
  await page
    .context()
    .addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL },
    ]);
  await page.goto("/connect");

  for (const [name, access] of [
    ["Laptop", "Can search, read, and save"],
    ["Cursor", "Can search and read, not save"],
  ]) {
    const row = page.getByRole("listitem").filter({ hasText: name });
    await expect(row.getByText(/^Can search/)).toHaveText(access);
    await expect(
      page.getByRole("button", { name: `Revoke ${name}`, exact: true }),
    ).toHaveAccessibleDescription(
      new RegExp(`^Made Dec \\d, 2026 · Never used ${access}$`),
    );
  }
});

// Unticking "Let it save new snippets" makes a token that can't (ADR 0102).
// Checked the whole way: the form, the row, the tools /api/mcp offers it, and
// the 403 for a save anyway.
test("a token made without saving can only search and read", async ({
  page,
  baseURL,
}) => {
  const sessionToken = await signInMember("ReadOnly");
  await page
    .context()
    .addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL },
    ]);
  await page.goto("/connect");

  const name = page.getByLabel("Name it after where it'll live");
  const save = page.getByRole("checkbox", { name: "Let it save new snippets" });
  const make = page.getByRole("button", { name: "Make a token" });
  const access = (tokenName: string) =>
    page
      .getByRole("listitem")
      .filter({ hasText: tokenName })
      .getByText(/^Can search/);

  // From the keyboard: the choice comes between the name and the button.
  // Safari's Tab skips checkboxes and buttons unless a setting is on, and
  // Option-Tab reaches them, as in demo.spec.ts.
  const tabKey =
    page.context().browser()?.browserType().name() === "webkit"
      ? "Alt+Tab"
      : "Tab";
  await expect(save).toBeChecked();
  await name.focus();
  await page.keyboard.press(tabKey);
  await expect(save).toBeFocused();
  await page.keyboard.press("Space");
  await expect(save).not.toBeChecked();
  await page.keyboard.press(tabKey);
  await expect(make).toBeFocused();

  // No name yet, so this fails. The choice has to survive it.
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Give the token a name/)).toBeVisible();
  await expect(save).not.toBeChecked();

  await name.fill("Cursor");
  await make.click();
  const token = await page
    .locator("pre")
    .filter({ hasText: /^snippr_\S+$/ })
    .textContent();
  await expect(access("Cursor")).toHaveText("Can search and read, not save");

  const mcp = (method: string, params?: object) =>
    page.request.post("/api/mcp", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json, text/event-stream",
      },
      data: { jsonrpc: "2.0", id: 1, method, params },
    });
  const listed = await (await mcp("tools/list")).json();
  expect(
    listed.result.tools.map((tool: { name: string }) => tool.name).sort(),
  ).toEqual(["get_snippet", "search_snippets"]);

  const refused = await mcp("tools/call", {
    name: "save_snippet",
    arguments: { title: "Sneaked in", code: "x", language: "typescript" },
  });
  expect(refused.status()).toBe(403);
  // Not the header that sends someone to the Allow page (decision 3).
  expect(refused.headers()["www-authenticate"]).toBeUndefined();

  // The next token starts ticked again, whatever the last one was.
  await page.getByRole("button", { name: "Done" }).click();
  await expect(save).toBeChecked();
  await name.fill("Laptop");
  await make.click();
  await expect(access("Laptop")).toHaveText("Can search, read, and save");

  await page.goto("/dashboard");
  await expect(
    page.getByRole("button", { name: "+ New snippet" }),
  ).toBeVisible();
  await expect(page.getByText("Sneaked in")).toHaveCount(0);
});

// Enter on the saving checkbox does nothing, as on the consent page. In the
// name field it still makes the token. The name changes in between, so a
// token made by the first Enter would show up as "Too soon".
test("Enter makes a token from the name field, not from the checkbox", async ({
  page,
  baseURL,
}) => {
  const sessionToken = await signInMember("EnterKey");
  await page
    .context()
    .addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL },
    ]);
  await page.goto("/connect");

  const name = page.getByLabel("Name it after where it'll live");
  const save = page.getByRole("checkbox", { name: "Let it save new snippets" });
  await name.fill("Too soon");
  await save.focus();
  await page.keyboard.press("Enter");
  await expect(save).toBeChecked();
  await page.keyboard.press("Space");
  await expect(save).not.toBeChecked();

  await name.fill("Laptop");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Copy token", exact: true }),
  ).toBeFocused();
  const tokens = page.getByRole("listitem");
  await expect(tokens).toHaveCount(1);
  await expect(tokens).toContainText("Laptop");
  await expect(tokens).toContainText("Can search and read, not save");
});

// Connected apps sit under the tokens, and Disconnect behaves like Revoke
// (ADR 0093): two presses, then the row leaves and focus goes to the next
// app's button, or the heading once none are left. The app's access token
// stops working as soon as its row is gone. Each row also says whether the
// app can save (ADR 0099), so one of the two is read-only.
test("disconnecting an app signs it out, and focus follows", async ({
  page,
  baseURL,
}) => {
  const laptop = `${ACCESS_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const desktop = `${ACCESS_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const sessionToken = await signInMember(
    "Disconnect",
    [],
    [
      {
        clientName: "Claude Code",
        createdAt: new Date("2026-12-01T12:00:00Z"),
        accessToken: laptop,
      },
      {
        clientName: "Claude",
        createdAt: new Date("2026-12-02T12:00:00Z"),
        accessToken: desktop,
        scope: OAUTH_READ_SCOPE,
      },
    ],
  );
  await page
    .context()
    .addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL },
    ]);

  const mcp = (token: string) =>
    page.request.post("/api/mcp", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json, text/event-stream",
      },
      data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
  expect((await mcp(laptop)).status()).toBe(200);

  await page.goto("/connect");
  const apps = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Connected apps" }) })
    .getByRole("listitem");
  // Oldest first, each with when it connected. Both still say "Never used":
  // the request above records its use after answering, which the page may
  // or may not see yet, so this only checks the start of the line.
  await expect(apps).toHaveCount(2);
  await expect(apps.nth(0)).toContainText("Claude Code");
  await expect(apps.nth(0).getByText(/^Connected /)).toHaveText(
    /^Connected Dec \d, 2026 · /,
  );

  // What each may do is on the page, and Disconnect's description ends
  // with it, after the dates, so a screen reader hears it too.
  await expect(apps.nth(0)).toContainText("Can search, read, and save");
  await expect(apps.nth(1)).toContainText("Can search and read, not save");
  await expect(
    page.getByRole("button", { name: "Disconnect Claude", exact: true }),
  ).toHaveAccessibleDescription(
    /^Connected Dec \d, 2026 · .+ Can search and read, not save$/,
  );

  const first = page.getByRole("button", {
    name: "Disconnect Claude Code",
    exact: true,
  });
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", {
      name: "Confirm disconnect Claude Code",
      exact: true,
    }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(apps).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Disconnect Claude", exact: true }),
  ).toBeFocused();

  // Gone from the list means gone: the laptop's token is refused, and the
  // other app's still works.
  expect((await mcp(laptop)).status()).toBe(401);
  expect((await mcp(desktop)).status()).toBe(200);

  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(apps).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Connected apps" }),
  ).toBeFocused();
  expect((await mcp(desktop)).status()).toBe(401);
});
