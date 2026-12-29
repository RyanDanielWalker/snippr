import { describe, expect, it, vi } from "vitest";
import { hashToken } from "./api-tokens";
import {
  CODE_LIFETIME_MS,
  CONNECTION_CAP,
  answerRequest,
  checkRequest,
  readConsentParams,
  returnHost,
  type ConsentAnswer,
} from "./oauth-authorize";
import type { NewConnection } from "./oauth-store";

const CLIENT_ID = "https://claude.ai/oauth/test-client";
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const NOW = new Date("2026-12-07T12:00:00.000Z");
const me = { id: "user-me", isGuest: false };
const server = {
  issuer: "https://snippr.dev",
  resource: "https://snippr.dev/api/mcp",
};

const good = {
  client_id: CLIENT_ID,
  redirect_uri: CALLBACK,
  response_type: "code",
  code_challenge: CHALLENGE,
  code_challenge_method: "S256",
  resource: server.resource,
  scope: "snippets",
  state: "a b&c=d",
};

/** A good request with some parameters changed, or left out with null. */
function request(changes: Partial<Record<keyof typeof good, string | null>>) {
  const params = new URLSearchParams(good);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) params.delete(name);
    else params.set(name, value);
  }
  return params;
}

function setup({ connected = 0, redirectUris = [CALLBACK] } = {}) {
  const saved: { data: NewConnection; now: Date }[] = [];
  const locks: string[] = [];
  const fetch = vi.fn(async () =>
    Response.json({
      client_id: CLIENT_ID,
      client_name: "Claude",
      redirect_uris: redirectUris,
    }),
  );
  const deps = {
    fetch,
    log: vi.fn(),
    server,
    now: () => NOW,
    store: {
      withConnectLock: <T>(
        userId: string,
        work: (store: {
          count: () => Promise<number>;
          connect: (data: NewConnection, now: Date) => Promise<{ id: string }>;
        }) => Promise<T>,
      ) => {
        locks.push(userId);
        return work({
          count: async () => connected + saved.length,
          connect: async (data, now) => {
            saved.push({ data, now });
            return { id: "connection" };
          },
        });
      },
    },
  };
  return { deps, saved, locks, fetch };
}

const ALLOW: ConsentAnswer = { allow: true, save: true };
const ALLOW_WITHOUT_SAVING: ConsentAnswer = { allow: true, save: false };
const DENY: ConsentAnswer = { allow: false };

const query = (url: string) => Object.fromEntries(new URL(url).searchParams);

describe("checkRequest", () => {
  it("accepts a good request", async () => {
    expect(await checkRequest(setup().deps, request({}))).toEqual({
      kind: "ok",
      request: {
        client: { id: CLIENT_ID, name: "Claude" },
        redirectUri: CALLBACK,
        codeChallenge: CHALLENGE,
        scope: "snippets",
        state: "a b&c=d",
      },
    });
  });

  it.each([
    // Naming none has meant `snippets` since 1.9.
    ["no scope", null, "snippets"],
    ["an empty scope", "", "snippets"],
    ["another scope beside it", "openid snippets", "snippets"],
    ["snippets:read", "snippets:read", "snippets:read"],
    ["another scope beside that", "snippets:read admin", "snippets:read"],
    // The wider one includes the other, in either order.
    ["both", "snippets:read snippets", "snippets"],
    ["both, the other way round", "snippets snippets:read", "snippets"],
  ])("accepts %s, and says which was asked for", async (_, scope, asked) => {
    expect(await checkRequest(setup().deps, request({ scope }))).toMatchObject({
      kind: "ok",
      request: { scope: asked },
    });
  });

  it("accepts no state", async () => {
    expect(
      await checkRequest(setup().deps, request({ state: null })),
    ).toMatchObject({ kind: "ok", request: { state: null } });
  });

  it.each([
    ["no client", { client_id: null }, "invalid-client-id"],
    [
      "an unknown client",
      { client_id: "https://evil.example/client" },
      "untrusted-host",
    ],
    ["no return address", { redirect_uri: null }, "invalid-redirect-uri"],
    [
      "someone else's return address",
      { redirect_uri: "https://evil.example/" },
      "invalid-redirect-uri",
    ],
  ])("refuses %s without a redirect", async (_, changes, reason) => {
    // The rest of the request is wrong too, and that mustn't be what decides.
    const params = request({ response_type: "token", ...changes });
    expect(await checkRequest(setup().deps, params)).toEqual({
      kind: "refused",
      reason,
      clientId: params.get("client_id") ?? "",
    });
  });

  // The client document draft, section 6.1: a document that can't be read,
  // or is wrong, MUST NOT lead to a redirect.
  it.each([
    [
      "a document that can't be read",
      () => Promise.reject(new TypeError("fetch failed")),
      "unreachable",
    ],
    [
      "a document for another app",
      async () =>
        Response.json({
          client_id: `${CLIENT_ID}2`,
          client_name: "Claude",
          redirect_uris: [CALLBACK],
        }),
      "invalid-document",
    ],
  ])("refuses %s without a redirect", async (_, answer, reason) => {
    const { deps, fetch } = setup();
    fetch.mockImplementation(answer);
    expect(await checkRequest(deps, request({}))).toEqual({
      kind: "refused",
      reason,
      clientId: CLIENT_ID,
    });
  });

  it.each([
    ["client_id", CLIENT_ID, "invalid-client-id"],
    ["redirect_uri", "https://evil.example/", "invalid-redirect-uri"],
  ])("refuses two of %s without a redirect", async (name, value, reason) => {
    const params = request({});
    params.append(name, value);
    expect(await checkRequest(setup().deps, params)).toMatchObject({
      kind: "refused",
      reason,
    });
  });

  it.each([
    ["no response_type", { response_type: null }, "invalid_request"],
    [
      "a token straight away",
      { response_type: "token" },
      "unsupported_response_type",
    ],
    ["no PKCE challenge", { code_challenge: null }, "invalid_request"],
    ["a short challenge", { code_challenge: "abc" }, "invalid_request"],
    [
      "a challenge in the wrong alphabet",
      { code_challenge: CHALLENGE.replace("-", "+") },
      "invalid_request",
    ],
    ["no PKCE method", { code_challenge_method: null }, "invalid_request"],
    ["plain PKCE", { code_challenge_method: "plain" }, "invalid_request"],
    ["no resource", { resource: null }, "invalid_target"],
    [
      "another server's resource",
      { resource: "https://other.example/api/mcp" },
      "invalid_target",
    ],
    ["only other scopes", { scope: "openid admin" }, "invalid_scope"],
    // Close to a real one isn't one.
    ["a made-up scope", { scope: "snippets:write" }, "invalid_scope"],
    // RFC 6749, section 3.3: scopes are case-sensitive.
    ["a scope in capitals", { scope: "Snippets" }, "invalid_scope"],
  ])("tells the app about %s", async (_, changes, error) => {
    const checked = await checkRequest(setup().deps, request(changes));
    if (checked.kind !== "send-back") throw new Error(checked.kind);
    expect(checked.url.startsWith(`${CALLBACK}?`)).toBe(true);
    expect(query(checked.url)).toEqual({
      error,
      state: good.state,
      iss: server.issuer,
    });
  });

  it.each([
    "response_type",
    "code_challenge",
    "code_challenge_method",
    "resource",
    "scope",
    "state",
  ] as const)("tells the app about two of %s", async (name) => {
    const params = request({});
    params.append(name, good[name]);
    const checked = await checkRequest(setup().deps, params);
    if (checked.kind !== "send-back") throw new Error(checked.kind);
    expect(query(checked.url).error).toBe("invalid_request");
  });
});

describe("Allow", () => {
  it("stores a code as its hash and sends the code to the app", async () => {
    const { deps, saved, locks } = setup();
    const url = await answerRequest(deps, me, request({}), ALLOW);

    const { code, ...rest } = query(url);
    expect(url.startsWith(`${CALLBACK}?`)).toBe(true);
    expect(rest).toEqual({ state: good.state, iss: server.issuer });
    expect(code).toMatch(/^[\w-]{43}$/);
    expect(locks).toEqual([me.id]);
    expect(saved).toEqual([
      {
        now: NOW,
        data: {
          userId: me.id,
          clientId: CLIENT_ID,
          clientName: "Claude",
          scope: "snippets",
          code: {
            codeHash: hashToken(code),
            codeChallenge: CHALLENGE,
            redirectUri: CALLBACK,
            resource: server.resource,
            expiresAt: new Date(NOW.getTime() + CODE_LIFETIME_MS),
          },
        },
      },
    ]);
  });

  // Every pairing of what the app asked for and what was ticked (docs/adr/0099,
  // decision 2). The smaller of the two is stored, as a single scope. The
  // page shows no checkbox for `snippets:read`, so a tick beside it can only
  // come from a form someone wrote by hand.
  it.each([
    ["snippets", true, "snippets"],
    ["snippets", false, "snippets:read"],
    ["snippets:read", true, "snippets:read"],
    ["snippets:read", false, "snippets:read"],
    ["snippets:read snippets", true, "snippets"],
    ["snippets:read snippets", false, "snippets:read"],
    ["admin snippets", true, "snippets"],
    [null, true, "snippets"],
    [null, false, "snippets:read"],
  ])("asked for %s with saving %s, stores %s", async (scope, save, stored) => {
    const { deps, saved } = setup();
    const answer = { allow: true, save };
    await answerRequest(deps, me, request({ scope }), answer);
    expect(saved.map((s) => s.data.scope)).toEqual([stored]);
  });

  it("keeps a localhost port and the address's own query", async () => {
    const { deps, saved } = setup({
      redirectUris: ["http://localhost/callback?from=cli"],
    });
    const redirect_uri = "http://localhost:3118/callback?from=cli";
    const params = request({ redirect_uri, state: null });
    const url = await answerRequest(deps, me, params, ALLOW);

    expect(url.startsWith("http://localhost:3118/callback?")).toBe(true);
    expect(query(url)).toEqual({
      from: "cli",
      code: expect.any(String),
      iss: server.issuer,
    });
    expect(saved[0].data.code.redirectUri).toBe(redirect_uri);
  });

  it("fills the last place, then goes back to the page at the limit", async () => {
    const { deps, saved } = setup({ connected: CONNECTION_CAP - 1 });
    const params = request({});

    expect(query(await answerRequest(deps, me, params, ALLOW))).toHaveProperty(
      "code",
    );
    expect(await answerRequest(deps, me, params, ALLOW)).toBe(
      `/oauth/authorize?${params}`,
    );
    expect(saved).toHaveLength(1);
  });
});

describe("Deny", () => {
  it("tells the app and stores nothing, even at the limit", async () => {
    const { deps, saved } = setup({ connected: CONNECTION_CAP });
    const url = await answerRequest(deps, me, request({}), DENY);

    expect(query(url)).toEqual({
      error: "access_denied",
      state: good.state,
      iss: server.issuer,
    });
    expect(saved).toEqual([]);
  });
});

describe.each([
  ["Allow", ALLOW],
  ["Deny", DENY],
])("%s, checked again", (_name, answer) => {
  it.each([
    ["signed out", null],
    ["a demo guest", { id: "user-guest", isGuest: true }],
  ])("goes back to the page for someone %s", async (_, user) => {
    const { deps, saved, fetch } = setup();
    const params = request({});
    expect(await answerRequest(deps, user, params, answer)).toBe(
      `/oauth/authorize?${params}`,
    );
    expect(saved).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("never goes to a return address that isn't the app's", async () => {
    const { deps, saved } = setup();
    const params = request({ redirect_uri: "https://evil.example/" });
    expect(await answerRequest(deps, me, params, answer)).toBe(
      `/oauth/authorize?${params}`,
    );
    expect(saved).toEqual([]);
  });

  it("tells the app about a request changed to drop PKCE", async () => {
    const { deps, saved } = setup();
    const params = request({ code_challenge: null });
    expect(query(await answerRequest(deps, me, params, answer)).error).toBe(
      "invalid_request",
    );
    expect(saved).toEqual([]);
  });

  it("copes with a form that has no request in it", async () => {
    const { deps } = setup();
    expect(await answerRequest(deps, me, new URLSearchParams(), answer)).toBe(
      "/oauth/authorize?",
    );
  });
});

describe("Allow with saving unticked, when it can't go ahead", () => {
  /** What the page makes of the address it was sent back to. */
  const readBack = (path: string) => {
    const url = new URL(path, server.issuer);
    expect(url.pathname).toBe("/oauth/authorize");
    const { request, saveTicked } = readConsentParams(url.searchParams);
    return { request: request.toString(), saveTicked };
  };

  const cases: [string, () => ReturnType<typeof setup>, typeof me | null][] = [
    ["signed out", () => setup(), null],
    ["at the limit", () => setup({ connected: CONNECTION_CAP }), me],
    [
      "the app can't be looked up",
      () => {
        const made = setup();
        made.fetch.mockRejectedValue(new TypeError("fetch failed"));
        return made;
      },
      me,
    ],
  ];

  it.each(cases)("stays unticked: %s", async (_, make, user) => {
    const { deps, saved } = make();
    const params = request({});
    const path = await answerRequest(deps, user, params, ALLOW_WITHOUT_SAVING);
    // The app's request comes back as it was, without Snippr's note in it.
    expect(readBack(path)).toEqual({
      request: params.toString(),
      saveTicked: false,
    });
    expect(saved).toEqual([]);
  });

  it.each(cases)("stays ticked if it was: %s", async (_, make, user) => {
    const params = request({});
    const path = await answerRequest(make().deps, user, params, ALLOW);
    expect(path).toBe(`/oauth/authorize?${params}`);
    expect(readBack(path).saveTicked).toBe(true);
  });

  it("follows the last answer, not a note left in the form", async () => {
    const params = request({});
    params.append("snippr_save", "no");
    const path = await answerRequest(setup().deps, null, params, ALLOW);
    expect(readBack(path)).toEqual({
      request: request({}).toString(),
      saveTicked: true,
    });
  });

  it("never sends the note to the app", async () => {
    const params = request({});
    params.append("snippr_save", "no");
    for (const answer of [ALLOW, ALLOW_WITHOUT_SAVING, DENY]) {
      const url = await answerRequest(setup().deps, me, params, answer);
      expect(url.startsWith(`${CALLBACK}?`)).toBe(true);
      expect(url).not.toContain("snippr_save");
    }
  });
});

describe("readConsentParams", () => {
  it.each(["yes", "", "true", "NO"])(
    "starts ticked, as usual, when the note says %j",
    (value) => {
      const params = new URLSearchParams({ ...good, snippr_save: value });
      const read = readConsentParams(params);
      expect(read.saveTicked).toBe(true);
      expect(read.request.toString()).toBe(request({}).toString());
    },
  );
});

// MCP authorization spec, "Localhost Redirect URI Risks": the consent page
// MUST clearly display the redirect URI's hostname.
describe("returnHost", () => {
  it.each([
    [
      "claude.ai's own page",
      "https://claude.ai/api/mcp/auth_callback",
      "claude.ai",
    ],
    [
      "a port, which stays",
      "https://claude.ai:8443/callback",
      "claude.ai:8443",
    ],
    ["another site", "https://evil.example/claude.ai", "evil.example"],
  ])("names the host for %s", (_, uri, host) => {
    expect(returnHost(uri)).toBe(host);
  });

  it.each([
    "http://localhost:3118/callback",
    "http://127.0.0.1:50211/callback",
  ])("says this computer, in words, for %s", (uri) => {
    expect(returnHost(uri)).toBeNull();
  });
});
