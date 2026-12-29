import { createHash, randomBytes } from "node:crypto";
import type { Server } from "node:http";
import { PrismaClient } from "@prisma/client";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { hashSessionToken } from "../src/lib/session-tokens";
import { e2eDatabase } from "../scripts/e2e-guard.mjs";
import { FAKE_APP, fakeAppState, startFakeApp } from "./fake-oauth-app";

// An app connecting through OAuth from start to finish, the way Claude Code
// or claude.ai does (ADR 0093). The test plays the app: it finds Snippr's
// OAuth pieces from /api/mcp's 401 alone, sends a signed-in member to the
// consent page, trades the code for tokens, calls /api/mcp, refreshes, and
// is disconnected. The app's client document is served by a local fake
// (e2e/fake-oauth-app.ts), which only the test build trusts.
//
// The second test unticks saving on the way, and checks the app can't save
// from then on (ADR 0099).
//
// The later tests cover the consent page's other paths, which were only
// checked by hand when it was built: signing in on the way, Deny, an app
// Snippr doesn't know, the limit of 20, and a demo guest.

let fakeApp: Server;
test.beforeAll(async () => {
  fakeApp = await startFakeApp();
});
test.afterEach(() => {
  fakeAppState.failures = 0;
});
test.afterAll(async () => {
  await new Promise((resolve) => fakeApp.close(resolve));
});

/**
 * A user and a session row holding the token's hash, plus `connections`
 * apps that still work, for the limit. Returns the session token for the
 * cookie. The email is unique, so CI's retry of a failed test doesn't trip
 * on the first attempt's user.
 */
async function seedUser({
  guest = false,
  connections = 0,
}: { guest?: boolean; connections?: number } = {}): Promise<string> {
  const database = e2eDatabase(process.env);
  if (!database.ok) throw new Error(database.message);
  const prisma = new PrismaClient({
    datasources: { db: { url: database.url } },
  });
  const sessionToken = randomBytes(32).toString("hex");
  const hourFromNow = new Date(Date.now() + 60 * 60 * 1000);
  try {
    await prisma.user.create({
      data: {
        name: guest ? "Guest" : "OAuth",
        email: `oauth-${sessionToken.slice(0, 8)}@example.com`,
        emailVerified: new Date(),
        guestExpiresAt: guest ? hourFromNow : null,
        sessions: {
          create: {
            sessionToken: hashSessionToken(sessionToken),
            expires: hourFromNow,
          },
        },
        // A connection counts toward the limit while its refresh token
        // works (oauthStore.count).
        oauthConnections: {
          create: Array.from({ length: connections }, (_, i) => ({
            clientId: FAKE_APP.clientId,
            clientName: `${FAKE_APP.name} ${i + 1}`,
            scope: "snippets",
            tokens: {
              create: {
                kind: "REFRESH" as const,
                tokenHash: randomBytes(32).toString("hex"),
                resource: "http://localhost:3100/api/mcp",
                expiresAt: hourFromNow,
              },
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

async function signIn(page: Page, sessionToken: string, baseURL?: string) {
  await page
    .context()
    .addCookies([
      { name: "next-auth.session-token", value: sessionToken, url: baseURL },
    ]);
}

/** What an app learns before it sends anyone anywhere. */
type Discovered = {
  resource: string;
  scope: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  issuer: string;
};

/**
 * Discovery, from nothing but /api/mcp's address: its 401 names the
 * resource metadata, which names the authorization server, whose metadata
 * names the endpoints.
 */
async function discover(request: APIRequestContext): Promise<Discovered> {
  const refused = await mcp(request);
  expect(refused.status()).toBe(401);
  const challenge = refused.headers()["www-authenticate"];
  const resourceMetadataUrl = challenge.match(/resource_metadata="([^"]+)"/);
  const scope = challenge.match(/scope="([^"]+)"/);
  expect(resourceMetadataUrl).not.toBeNull();
  expect(scope?.[1]).toBe("snippets");

  const resource = await request.get(resourceMetadataUrl![1]);
  expect(resource.status()).toBe(200);
  const { resource: resourceUrl, authorization_servers } =
    await resource.json();
  expect(resourceUrl).toBe("http://localhost:3100/api/mcp");

  // RFC 8414: the issuer's address with the well-known path at the root.
  const issuer = authorization_servers[0];
  const server = await request.get(
    `${issuer}/.well-known/oauth-authorization-server`,
  );
  expect(server.status()).toBe(200);
  const metadata = await server.json();
  expect(metadata.issuer).toBe(issuer);
  expect(metadata.code_challenge_methods_supported).toContain("S256");
  expect(metadata.client_id_metadata_document_supported).toBe(true);

  return {
    resource: resourceUrl,
    scope: scope![1],
    authorizationEndpoint: metadata.authorization_endpoint,
    tokenEndpoint: metadata.token_endpoint,
    issuer: metadata.issuer,
  };
}

/** A call to /api/mcp, with a token or without one. Lists the tools unless told otherwise. */
function mcp(
  request: APIRequestContext,
  token?: string,
  call: { method: string; params?: object } = { method: "tools/list" },
) {
  return request.post("/api/mcp", {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Accept: "application/json, text/event-stream",
    },
    data: { jsonrpc: "2.0", id: 1, ...call },
  });
}

/** The names of the tools /api/mcp offers a token. */
async function toolNames(request: APIRequestContext, token: string) {
  const res = await mcp(request, token);
  expect(res.status()).toBe(200);
  const body = await res.text();
  return [...body.matchAll(/"name":"(\w+_snippets?)"/g)].map((m) => m[1]);
}

/** A save_snippet call, the one thing a read-only app is refused. */
function saveSnippet(request: APIRequestContext, token: string, title: string) {
  return mcp(request, token, {
    method: "tools/call",
    params: {
      name: "save_snippet",
      arguments: { title, code: "const x = 1;", language: "typescript" },
    },
  });
}

/**
 * The address an app sends you to, with a fresh PKCE pair: the challenge
 * goes in the address, and the verifier stays with the app for the trade.
 */
function consentRequest(
  found: Pick<Discovered, "authorizationEndpoint" | "resource" | "scope">,
  clientId = FAKE_APP.clientId,
) {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(8).toString("hex");
  const url = new URL(found.authorizationEndpoint);
  for (const [name, value] of Object.entries({
    client_id: clientId,
    redirect_uri: FAKE_APP.callback,
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: found.resource,
    scope: found.scope,
    state,
  })) {
    url.searchParams.set(name, value);
  }
  return { url: url.href, verifier, state };
}

/** Presses a button on the consent page and reads where the app got sent. */
async function press(page: Page, name: "Allow" | "Deny") {
  await page.getByRole("button", { name, exact: true }).click();
  await page.waitForURL((url) => url.href.startsWith(FAKE_APP.callback));
  return new URL(page.url()).searchParams;
}

type Tokens = { access_token: string; refresh_token: string; scope: string };

/** The consent page's choice about saving. */
function saveCheckbox(page: Page) {
  return page.getByRole("checkbox", { name: "Let it save new snippets" });
}

/** The rows under "Connected apps" on the Connect page. */
function connectedApps(page: Page) {
  return page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Connected apps" }) })
    .getByRole("listitem");
}

/** The token endpoint, form-encoded, as OAuth says. */
function tokenRequest(
  request: APIRequestContext,
  found: Discovered,
  form: Record<string, string>,
) {
  return request.post(found.tokenEndpoint, { form });
}

/**
 * Allow, then the trade: what an app holds once it has connected. `save`
 * false unticks saving first.
 */
async function connect(
  page: Page,
  request: APIRequestContext,
  found: Discovered,
  { save = true }: { save?: boolean } = {},
): Promise<Tokens> {
  const { url, verifier, state } = consentRequest(found);
  await page.goto(url);
  await expect(
    page.getByRole("heading", {
      name: `Allow ${FAKE_APP.name} to use your snippets?`,
    }),
  ).toBeVisible();
  // The spec says the page MUST show where the answer goes. The fake's
  // return address is on localhost, which the page says in words.
  await expect(
    page.getByText("It will send you back to a program on this computer."),
  ).toBeVisible();
  // What it's asking for: these two in words, and saving as a choice.
  await expect(
    page.getByText(
      "It can search your snippets and read them. It can't edit or delete any.",
    ),
  ).toBeVisible();
  // Ticked until someone says otherwise (ADR 0099, decision 2).
  await expect(saveCheckbox(page)).toBeChecked();
  if (!save) {
    // By its words, so the label is checked to be the checkbox's own.
    await page.getByText("Let it save new snippets").click();
    await expect(saveCheckbox(page)).not.toBeChecked();
  }
  const answer = await press(page, "Allow");
  expect(answer.get("state")).toBe(state);
  expect(answer.get("iss")).toBe(found.issuer);

  const traded = await tokenRequest(request, found, {
    grant_type: "authorization_code",
    code: answer.get("code")!,
    code_verifier: verifier,
    client_id: FAKE_APP.clientId,
    redirect_uri: FAKE_APP.callback,
    resource: found.resource,
  });
  expect(traded.status()).toBe(200);
  expect(traded.headers()["cache-control"]).toBe("no-store");
  const tokens = await traded.json();
  expect(tokens).toMatchObject({
    token_type: "Bearer",
    expires_in: 3600,
    scope: save ? "snippets" : "snippets:read",
  });
  return tokens;
}

function refresh(
  request: APIRequestContext,
  found: Discovered,
  refreshToken: string,
) {
  return tokenRequest(request, found, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: FAKE_APP.clientId,
    resource: found.resource,
  });
}

test("an app finds OAuth, connects, refreshes, and is disconnected", async ({
  page,
  request,
  baseURL,
}) => {
  const found = await discover(request);
  await signIn(page, await seedUser(), baseURL);

  const first = await connect(page, request, found);
  expect(await toolNames(request, first.access_token)).toContain(
    "save_snippet",
  );
  const saved = await saveSnippet(request, first.access_token, "From the app");
  expect(saved.status()).toBe(200);

  // An hour on, the app trades its refresh token for a new pair.
  const refreshed = await refresh(request, found, first.refresh_token);
  expect(refreshed.status()).toBe(200);
  const second: Tokens = await refreshed.json();
  expect(second.refresh_token).not.toBe(first.refresh_token);
  expect((await mcp(request, second.access_token)).status()).toBe(200);

  // One row, however many refreshes. Disconnect takes two presses, like
  // Revoke.
  await page.goto("/connect");
  await expect(connectedApps(page)).toHaveCount(1);
  await expect(connectedApps(page)).toContainText(FAKE_APP.name);
  await expect(connectedApps(page)).toContainText("Can search, read, and save");
  await page
    .getByRole("button", { name: `Disconnect ${FAKE_APP.name}`, exact: true })
    .click();
  await page
    .getByRole("button", {
      name: `Confirm disconnect ${FAKE_APP.name}`,
      exact: true,
    })
    .click();
  await expect(connectedApps(page)).toHaveCount(0);

  // Everything the app holds stops working at once.
  expect((await mcp(request, second.access_token)).status()).toBe(401);
  const after = await refresh(request, found, second.refresh_token);
  expect(after.status()).toBe(400);
  expect((await after.json()).error).toBe("invalid_grant");

  // What it saved while it could stays yours.
  await page.goto("/dashboard");
  await expect(
    page.getByRole("button", { name: "From the app", exact: true }),
  ).toBeVisible();
});

// Saving unticked (ADR 0099): the app is told it got less than it asked for,
// isn't offered the save tool, and is refused if it calls it anyway. A
// refresh doesn't change that, and the Connect page says it.
test("an app connected without saving can only search and read", async ({
  page,
  request,
  baseURL,
}) => {
  const found = await discover(request);
  await signIn(page, await seedUser(), baseURL);
  const first = await connect(page, request, found, { save: false });

  const refreshed = await refresh(request, found, first.refresh_token);
  expect(refreshed.status()).toBe(200);
  const second: Tokens = await refreshed.json();
  expect(second.scope).toBe("snippets:read");

  for (const { access_token } of [first, second]) {
    const tools = await toolNames(request, access_token);
    expect(tools.sort()).toEqual(["get_snippet", "search_snippets"]);
    const refused = await saveSnippet(request, access_token, "Sneaked in");
    expect(refused.status()).toBe(403);
    expect(refused.headers()["www-authenticate"]).toContain(
      'error="insufficient_scope", scope="snippets"',
    );
  }

  await page.goto("/connect");
  await expect(connectedApps(page)).toHaveCount(1);
  await expect(connectedApps(page)).toContainText(
    "Can search and read, not save",
  );
  await page.goto("/dashboard");
  await expect(
    page.getByRole("button", { name: "+ New snippet" }),
  ).toBeVisible();
  await expect(page.getByText("Sneaked in")).toHaveCount(0);
});

// Enter in a checkbox submits its form with the form's first submit button,
// which was Deny, so the app was told no. Now it does nothing. Without
// JavaScript too, since the page works before it has loaded.
for (const javaScriptEnabled of [true, false]) {
  test(`Enter on the saving checkbox answers nothing, JavaScript ${javaScriptEnabled ? "on" : "off"}`, async ({
    browser,
    request,
    baseURL,
  }) => {
    const found = await discover(request);
    const context = await browser.newContext({ javaScriptEnabled });
    const page = await context.newPage();
    await signIn(page, await seedUser(), baseURL);
    await page.goto(consentRequest(found).url);

    // Each answer is one POST, so a second one means Enter sent one too.
    let answers = 0;
    page.on("request", (sent) => {
      if (sent.method() === "POST") answers += 1;
    });

    await saveCheckbox(page).focus();
    await page.keyboard.press("Enter");
    await expect(saveCheckbox(page)).toBeChecked();
    // Space is the key that ticks and unticks, and still does.
    await page.keyboard.press("Space");
    await expect(saveCheckbox(page)).not.toBeChecked();

    const answer = await press(page, "Allow");
    expect(answer.get("error")).toBeNull();
    expect(answer.get("code")).toBeTruthy();
    expect(answers).toBe(1);
    await context.close();
  });
}

// An Allow that can't go ahead leads back to the consent page, which used to
// start over with saving ticked. Each test unticks it, has Allow fail one way,
// and then checks that a second Allow, with the box left alone, connects the
// app without saving.
test.describe("saving stays unticked when Allow has to be tried again", () => {
  /** Opens the question and unticks saving. Returns what `allowAgain` needs. */
  async function untick(page: Page, found: Discovered) {
    const asked = consentRequest(found);
    await page.goto(asked.url);
    await saveCheckbox(page).click();
    await expect(saveCheckbox(page)).not.toBeChecked();
    return { found, verifier: asked.verifier };
  }

  const allow = (page: Page) =>
    page.getByRole("button", { name: "Allow", exact: true }).click();

  async function allowAgain(
    page: Page,
    { found, verifier }: { found: Discovered; verifier: string },
  ) {
    await expect(saveCheckbox(page)).not.toBeChecked();
    const answer = await press(page, "Allow");
    // Snippr's note about the box is its own, not the app's to see.
    expect([...answer.keys()].sort()).toEqual(["code", "iss", "state"]);

    const traded = await tokenRequest(page.request, found, {
      grant_type: "authorization_code",
      code: answer.get("code")!,
      code_verifier: verifier,
      client_id: FAKE_APP.clientId,
      redirect_uri: FAKE_APP.callback,
      resource: found.resource,
    });
    expect(traded.status()).toBe(200);
    expect((await traded.json()).scope).toBe("snippets:read");
  }

  test("the app can't be looked up", async ({ page, request, baseURL }) => {
    const found = await discover(request);
    await signIn(page, await seedUser(), baseURL);
    const asked = await untick(page, found);

    fakeAppState.failures = Infinity;
    await allow(page);
    await expect(
      page.getByText("Snippr couldn't look the app up just now."),
    ).toBeVisible();

    fakeAppState.failures = 0;
    await page.getByRole("link", { name: "Try again" }).click();
    await allowAgain(page, asked);
  });

  // Only the button's own check fails, so the question comes straight back
  // with no page in between. Ticking the box then has to count too.
  test("the app can't be looked up, for a moment", async ({
    page,
    request,
    baseURL,
  }) => {
    const found = await discover(request);
    await signIn(page, await seedUser(), baseURL);
    const asked = await untick(page, found);

    fakeAppState.failures = 1;
    await allow(page);
    await expect(page).toHaveURL(/snippr_save=no/);
    await expect(saveCheckbox(page)).not.toBeChecked();

    await saveCheckbox(page).click();
    fakeAppState.failures = 1;
    await allow(page);
    await expect(page).not.toHaveURL(/snippr_save/);
    await expect(saveCheckbox(page)).toBeChecked();

    await saveCheckbox(page).click();
    await allowAgain(page, asked);
  });

  test("signed out by then", async ({ page, request, baseURL }) => {
    const found = await discover(request);
    const sessionToken = await seedUser();
    await signIn(page, sessionToken, baseURL);
    const asked = await untick(page, found);

    await page.context().clearCookies();
    await allow(page);
    await expect(page).toHaveURL(/\/login\?/);

    // Where NextAuth would send you after GitHub. "signing in on the way"
    // checks that the login page hands this address over.
    const returnTo = new URL(page.url()).searchParams.get("returnTo")!;
    await signIn(page, sessionToken, baseURL);
    await page.goto(returnTo);
    await allowAgain(page, asked);
  });

  test("the last place went to another app", async ({
    page,
    request,
    baseURL,
  }) => {
    const found = await discover(request);
    await signIn(page, await seedUser({ connections: 19 }), baseURL);
    const asked = await untick(page, found);

    const other = await page.context().newPage();
    await other.goto(consentRequest(found).url);
    await press(other, "Allow");

    await allow(page);
    await expect(
      page.getByRole("heading", {
        name: "You've hit the 20 connected app limit.",
      }),
    ).toBeVisible();

    await other.goto("/connect");
    await other
      .getByRole("button", { name: `Disconnect ${FAKE_APP.name} 1` })
      .first()
      .click();
    await other
      .getByRole("button", { name: `Confirm disconnect ${FAKE_APP.name} 1` })
      .first()
      .click();
    await expect(connectedApps(other)).toHaveCount(19);

    await page
      .getByRole("link", { name: `try ${FAKE_APP.name} again` })
      .click();
    await allowAgain(page, asked);
  });
});

// Nothing to choose when the app never asked to save, so the page has no
// checkbox, and says the app can't.
test("an app that asks only to read gets no checkbox", async ({
  page,
  request,
  baseURL,
}) => {
  const found = await discover(request);
  await signIn(page, await seedUser(), baseURL);
  await page.goto(consentRequest({ ...found, scope: "snippets:read" }).url);

  await expect(
    page.getByText("It can't save, edit, or delete any."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow" })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

// A refresh token works once. If one comes back after it was traded, a copy
// may be out there, so the whole connection goes (ADR 0093, decision 3).
test("a refresh token used twice disconnects the app", async ({
  page,
  request,
  baseURL,
}) => {
  const found = await discover(request);
  await signIn(page, await seedUser(), baseURL);
  const first = await connect(page, request, found);

  const refreshed = await refresh(request, found, first.refresh_token);
  expect(refreshed.status()).toBe(200);
  const second: Tokens = await refreshed.json();

  const again = await refresh(request, found, first.refresh_token);
  expect(again.status()).toBe(400);
  expect((await again.json()).error).toBe("invalid_grant");

  // The pair from the first refresh went with it.
  expect((await mcp(request, second.access_token)).status()).toBe(401);
  await page.goto("/connect");
  await expect(
    page.getByRole("heading", { name: "Connected apps" }),
  ).toBeVisible();
  await expect(connectedApps(page)).toHaveCount(0);
});

// Signed out, the consent page sends you to log in, and the login page
// hands its address to NextAuth as where to come back to. GitHub's own page
// is never reached: the test stops the request there, reads what was sent,
// and signs in the way the other specs do.
test("signing in on the way comes back to the question", async ({
  page,
  request,
  baseURL,
}) => {
  const found = await discover(request);
  const { url } = consentRequest(found);
  const consentPath = url.slice(new URL(url).origin.length);

  await page.goto(url);
  await expect(page).toHaveURL(/\/login\?/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(consentPath);

  await page.route("**/api/auth/signin/github**", (route) => route.abort());
  const signInRequest = page.waitForRequest("**/api/auth/signin/github**");
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  const sent = new URLSearchParams((await signInRequest).postData() ?? "");
  expect(sent.get("callbackUrl")).toBe(consentPath);

  await signIn(page, await seedUser(), baseURL);
  await page.goto(sent.get("callbackUrl")!);
  await expect(
    page.getByRole("heading", {
      name: `Allow ${FAKE_APP.name} to use your snippets?`,
    }),
  ).toBeVisible();
});

test("Deny tells the app no, and connects nothing", async ({
  page,
  request,
  baseURL,
}) => {
  const found = await discover(request);
  await signIn(page, await seedUser(), baseURL);
  const { url, state } = consentRequest(found);
  await page.goto(url);

  const answer = await press(page, "Deny");
  expect(answer.get("error")).toBe("access_denied");
  expect(answer.get("state")).toBe(state);
  expect(answer.get("iss")).toBe(found.issuer);
  expect(answer.has("code")).toBe(false);

  await page.goto("/connect");
  await expect(
    page.getByRole("heading", { name: "Connected apps" }),
  ).toBeVisible();
  await expect(connectedApps(page)).toHaveCount(0);
});

// Never a redirect: the only place to send you is an address that just
// failed its check.
test("an app Snippr doesn't know gets an error page", async ({
  page,
  request,
  baseURL,
}) => {
  const found = await discover(request);
  await signIn(page, await seedUser(), baseURL);
  const stranger = "https://evil.example/client.json";
  await page.goto(consentRequest(found, stranger).url);

  await expect(
    page.getByRole("heading", { name: "Snippr can't connect this app." }),
  ).toBeVisible();
  await expect(page.getByText("Snippr doesn't know this app")).toBeVisible();
  await expect(page.getByText(stranger)).toBeVisible();
  await expect(page).toHaveURL(/\/oauth\/authorize\?/);
  await expect(page.getByRole("button", { name: "Allow" })).toHaveCount(0);
});

test("at 20 connected apps there's no Allow", async ({
  page,
  request,
  baseURL,
}) => {
  const found = await discover(request);
  await signIn(page, await seedUser({ connections: 20 }), baseURL);
  await page.goto(consentRequest(found).url);

  await expect(
    page.getByRole("heading", {
      name: "You've hit the 20 connected app limit.",
    }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect page" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow" })).toHaveCount(0);

  // Cancel tells the app the same as Deny.
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.waitForURL((url) => url.href.startsWith(FAKE_APP.callback));
  expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied");
});

test("a demo guest is asked to sign in for real", async ({
  page,
  request,
  baseURL,
}) => {
  const found = await discover(request);
  await signIn(page, await seedUser({ guest: true }), baseURL);
  await page.goto(consentRequest(found).url);

  await expect(
    page.getByRole("heading", { name: "The demo can't connect apps." }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Leave the demo and sign in" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow" })).toHaveCount(0);
});
