import { afterEach, describe, expect, it, vi } from "vitest";
import type { Snippet } from "@prisma/client";
import { extractWWWAuthenticateParams } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { AskClaude } from "./ai";
import { hashToken, type TokenOwner, type TokenStore } from "./api-tokens";
import { callsSave, handleMcpRequest, type McpDeps } from "./mcp";
import { oauthServer } from "./oauth-server";
import type { OAuthStore, StoredToken } from "./oauth-store";
import type { IncrementUsage } from "./rate-limit";
import type { SnippetStore } from "./snippets";
import { SNIPPET_CAPS } from "./snippet-cap";
import packageJson from "../../package.json";

// The MCP server end to end: the SDK's own client talks to
// handleMcpRequest through a fake fetch, so every test goes through token
// sign-in, the JSON-RPC handshake, and a real tool call, with in-memory
// stores and a fake Claude.

const at = new Date("2026-10-21T12:00:00.000Z");

function snippet(id: string, userId: string, title = `Snippet ${id}`): Snippet {
  return {
    id,
    title,
    code: "console.log(1)",
    language: "javascript",
    tags: [],
    description: "",
    userId,
    folderId: null,
    archivedAt: null,
    deletedAt: null,
    createdAt: at,
    updatedAt: at,
  };
}

// The clock every request reads, three hours after `at`.
const now = new Date("2026-10-21T15:00:00.000Z");
const minutesAgo = (minutes: number) =>
  new Date(now.getTime() - minutes * 60 * 1000);

const owner = (
  id: string,
  guestExpiresAt: Date | null,
  {
    scope = "snippets",
    createdAt = at,
    ...token
  }: Partial<TokenOwner["token"]> & {
    id: string;
    lastUsedAt: Date | null;
  },
): TokenOwner => ({
  id,
  guestExpiresAt,
  token: { ...token, createdAt, scope },
});

const TOKENS: Record<string, TokenOwner> = {
  [hashToken("snippr_mine")]: owner("user-me", null, {
    id: "token-mine",
    lastUsedAt: null,
  }),
  [hashToken("snippr_recent")]: owner("user-me", null, {
    id: "token-recent",
    lastUsedAt: minutesAgo(10),
  }),
  [hashToken("snippr_stale")]: owner("user-me", null, {
    id: "token-stale",
    lastUsedAt: minutesAgo(61),
  }),
  // Last used exactly 90 days ago, and made 90 days ago but never used
  // (docs/adr/0104).
  [hashToken("snippr_unused")]: owner("user-me", null, {
    id: "token-unused",
    createdAt: minutesAgo(200 * 24 * 60),
    lastUsedAt: minutesAgo(90 * 24 * 60),
  }),
  [hashToken("snippr_never")]: owner("user-me", null, {
    id: "token-never",
    createdAt: minutesAgo(90 * 24 * 60),
    lastUsedAt: null,
  }),
  [hashToken("snippr_guest")]: owner("user-guest", at, {
    id: "token-guest",
    lastUsedAt: null,
  }),
  // Made with saving turned off (docs/adr/0102).
  [hashToken("snippr_read")]: owner("user-me", null, {
    id: "token-read",
    lastUsedAt: null,
    scope: "snippets:read",
  }),
  // A scope this code has never heard of.
  [hashToken("snippr_odd")]: owner("user-me", null, {
    id: "token-odd",
    lastUsedAt: null,
    scope: "snippets:everything",
  }),
};

const RESOURCE = "http://localhost/api/mcp";

/** An app's access token for user-me, good for another minute. */
const accessToken = (
  connectionId: string,
  lastUsedAt: Date | null,
  expiresAt = minutesAgo(-1),
  scope = "snippets",
): StoredToken => ({
  id: `access-${connectionId}`,
  kind: "ACCESS",
  resource: RESOURCE,
  expiresAt,
  usedAt: null,
  connection: {
    id: connectionId,
    userId: "user-me",
    clientId: "https://claude.ai/oauth/test-client",
    scope,
    lastUsedAt,
    user: { guestExpiresAt: null },
  },
});

const OAUTH_TOKENS: Record<string, StoredToken> = {
  [hashToken("snippr-access_mine")]: accessToken("app-mine", null),
  [hashToken("snippr-access_recent")]: accessToken("app-recent", minutesAgo(9)),
  [hashToken("snippr-access_old")]: accessToken("app-old", null, now),
  // Connected with saving turned off (docs/adr/0099).
  [hashToken("snippr-access_read")]: accessToken(
    "app-read",
    null,
    minutesAgo(-1),
    "snippets:read",
  ),
};

function fakeDeps(extra: Snippet[] = []) {
  const snippets = new Map(
    [
      snippet("snippet-mine", "user-me", "Debounce"),
      snippet("snippet-theirs", "user-other", "Their secret"),
      ...extra,
    ].map((s) => [s.id, s]),
  );
  const folders = new Map([
    ["folder-mine", { userId: "user-me" }],
    ["folder-theirs", { userId: "user-other" }],
  ]);
  const own = (userId: string) =>
    [...snippets.values()].filter((s) => s.userId === userId);

  const store: SnippetStore = {
    count: vi.fn(async (userId) => own(userId).length),
    listActive: vi.fn(async (userId) =>
      own(userId).filter((s) => !s.archivedAt),
    ),
    countActive: vi.fn(
      async (userId) => own(userId).filter((s) => !s.archivedAt).length,
    ),
    get: vi.fn(async (id, userId) => {
      const found = snippets.get(id);
      return found && found.userId === userId ? found : null;
    }),
    findOwner: vi.fn(async (id) => {
      const found = snippets.get(id);
      return found ? { userId: found.userId } : null;
    }),
    findFolderOwner: vi.fn(async (id) => folders.get(id) ?? null),
    create: vi.fn(async (data) => {
      const created = { ...snippet("snippet-new", data.userId), ...data };
      snippets.set(created.id, created);
      return created;
    }),
    update: vi.fn(),
    trash: vi.fn(),
    deleteForever: vi.fn(),
    restore: vi.fn(),
    purgeExpiredTrash: vi.fn(),
    emptyTrash: vi.fn(),
    withCreateLock: (_userId, work) => work(store),
  };

  // What `after` would run once the response is sent. A test runs it when
  // it chooses, which is how it checks the response didn't wait for it.
  const afterWork: (() => Promise<void>)[] = [];

  const deps = {
    snippets: store,
    search: {
      // Wired like src/app/api/mcp/route.ts: search skips the archive.
      countSnippets: store.countActive,
      listSnippets: store.listActive,
      increment: vi.fn<IncrementUsage>(async () => 1),
      incrementGuestAiDay: vi.fn(async () => 1),
      incrementGuestAiAddressDay: vi.fn(async () => 1),
      guestAddress: () => "address-1",
      // Claude picks the first snippet in the list it's given.
      ask: vi.fn<AskClaude>(async () => ({
        text: "[0]",
        stopReason: "end_turn",
      })),
      log: vi.fn(),
    },
    findTokenUser: vi.fn(async (hash: string) => TOKENS[hash] ?? null),
    recordTokenUse: vi.fn<TokenStore["recordUse"]>(async () => {}),
    findOAuthToken: vi.fn(async (hash: string) => OAUTH_TOKENS[hash] ?? null),
    oauthResource: () => RESOURCE,
    oauthServer: () => oauthServer({ NEXTAUTH_URL: "http://localhost" }),
    recordConnectionUse: vi.fn<OAuthStore["recordUse"]>(async () => {}),
    afterResponse: vi.fn((work: () => Promise<void>) => {
      afterWork.push(work);
    }),
    now: () => now,
    log: vi.fn(),
  } satisfies McpDeps;
  return { deps, snippets, afterWork };
}

const clients: Client[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

async function connect(deps: McpDeps, token = "snippr_mine") {
  const client = new Client({ name: "test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(
    new URL("http://localhost/api/mcp"),
    {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: (url, init) => handleMcpRequest(deps, new Request(url, init)),
    },
  );
  await client.connect(transport);
  clients.push(client);
  return client;
}

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
) {
  return (await client.callTool({ name, arguments: args })) as CallToolResult;
}

function text(result: CallToolResult): string {
  const [first] = result.content;
  return first.type === "text" ? first.text : "";
}

const LIST_TOOLS = { jsonrpc: "2.0", id: 1, method: "tools/list" };

function mcpPost(authorization?: string, body: unknown = LIST_TOOLS) {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(authorization ? { Authorization: authorization } : {}),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("signing in", () => {
  // Discovery starts here (docs/adr/0093): the 401 tells an app where to
  // read how to connect, and which scope to ask for. Read with the SDK's
  // own parser, the one Claude Code's client uses.
  it("is 401 pointing at the resource metadata without a token", async () => {
    const { deps } = fakeDeps();
    const res = await handleMcpRequest(deps, mcpPost());
    expect(res.status).toBe(401);
    expect(extractWWWAuthenticateParams(res)).toEqual({
      resourceMetadataUrl: new URL(
        "http://localhost/.well-known/oauth-protected-resource/api/mcp",
      ),
      scope: "snippets",
      // Nothing was sent, so nothing was wrong with it.
      error: undefined,
    });
    expect((await res.json()).error).toMatch(/token/);
  });

  it("is 401 for a token that doesn't exist, and says to make one", async () => {
    const { deps } = fakeDeps();
    const res = await handleMcpRequest(deps, mcpPost("Bearer snippr_nope"));
    expect(res.status).toBe(401);
    expect(extractWWWAuthenticateParams(res)).toMatchObject({
      scope: "snippets",
      error: "invalid_token",
    });
    expect((await res.json()).error).toBe(
      "That token doesn't work. Make a new one on snippr.dev/connect.",
    );
  });

  // docs/adr/0104, decision 5. Only the message differs from any other bad
  // token's: the header is compared whole, so a change to either shows.
  it.each(["snippr_unused", "snippr_never"])(
    "is 401 for %s, and says it stopped from going unused",
    async (token) => {
      const { deps } = fakeDeps();
      const res = await handleMcpRequest(deps, mcpPost(`Bearer ${token}`));
      const unknown = await handleMcpRequest(
        deps,
        mcpPost("Bearer snippr_nope"),
      );
      expect(res.status).toBe(401);
      expect(res.headers.get("WWW-Authenticate")).toBe(
        unknown.headers.get("WWW-Authenticate"),
      );
      expect((await res.json()).error).toBe(
        "That token stopped working because it wasn't used for 90 days. Make a new one on snippr.dev/connect and put it in this app's settings.",
      );
    },
  );

  // A new personal token is the wrong advice for an app: its access token
  // runs out every hour, and the fix is a refresh or a new Allow.
  it.each(["snippr-access_nope", "snippr-refresh_nope"])(
    "is 401 for an app's %s, without sending it to the Connect page",
    async (token) => {
      const { deps } = fakeDeps();
      const res = await handleMcpRequest(deps, mcpPost(`Bearer ${token}`));
      expect(res.status).toBe(401);
      expect(extractWWWAuthenticateParams(res).error).toBe("invalid_token");
      const { error } = await res.json();
      expect(error).toMatch(/connect the app again/);
      expect(error).not.toMatch(/snippr.dev\/connect/);
    },
  );

  it("is 401 for a demo guest's token", async () => {
    const { deps } = fakeDeps();
    const res = await handleMcpRequest(deps, mcpPost("Bearer snippr_guest"));
    expect(res.status).toBe(401);
  });

  it("lists the three tools for a good token", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "get_snippet",
      "save_snippet",
      "search_snippets",
    ]);
  });

  it("signs an app in as the user who allowed it", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps, "snippr-access_mine");
    const mine = await call(client, "get_snippet", { id: "snippet-mine" });
    expect(text(mine)).toContain("Debounce");
    const theirs = await call(client, "get_snippet", { id: "snippet-theirs" });
    expect(theirs.isError).toBe(true);
    expect(text(theirs)).not.toContain("Their secret");
  });

  it("is 401 for an app's expired token, so the app refreshes", async () => {
    const { deps } = fakeDeps();
    const res = await handleMcpRequest(
      deps,
      mcpPost("Bearer snippr-access_old"),
    );
    expect(res.status).toBe(401);
    expect(extractWWWAuthenticateParams(res).error).toBe("invalid_token");
    expect(deps.afterResponse).not.toHaveBeenCalled();
  });

  // MCP authorization spec, "Access Token Privilege Restriction": the MCP
  // server MUST NOT pass through the token it received. The one call that
  // leaves Snippr during a tool is Claude's, which signs in with Snippr's own
  // key (src/lib/ai.ts). This checks the token isn't anywhere in what it's
  // handed.
  it.each(["snippr_mine", "snippr-access_mine"])(
    "never hands %s on, even to Claude",
    async (token) => {
      const { deps } = fakeDeps();
      const client = await connect(deps, token);
      await call(client, "search_snippets", { query: "debounce" });
      expect(deps.search.ask).toHaveBeenCalled();
      const handed = JSON.stringify(vi.mocked(deps.search.ask).mock.calls);
      expect(handed).not.toContain(token);
      expect(handed).not.toContain(hashToken(token));
    },
  );

  // The version is written by hand in package.json and in mcp.ts (ADR
  // 0041). This keeps a later bump from changing one and missing the other.
  it("reports the same version as package.json", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps);
    expect(client.getServerVersion()).toMatchObject({
      name: "snippr",
      version: packageJson.version,
    });
  });
});

// docs/adr/0092, decision 3: at most one write an hour per token, after
// the response, and a failed write never fails the request.
describe("recording a token's use", () => {
  it("saves a never-used token's first use, only after the response", async () => {
    const { deps, afterWork } = fakeDeps();
    const res = await handleMcpRequest(deps, mcpPost("Bearer snippr_mine"));

    expect(res.status).toBe(200);
    expect(deps.recordTokenUse).not.toHaveBeenCalled();
    expect(afterWork).toHaveLength(1);

    await afterWork[0]();
    expect(deps.recordTokenUse).toHaveBeenCalledWith(
      "token-mine",
      "user-me",
      now,
    );
  });

  it("writes nothing for a token used in the last hour", async () => {
    const { deps } = fakeDeps();
    const res = await handleMcpRequest(deps, mcpPost("Bearer snippr_recent"));
    expect(res.status).toBe(200);
    expect(deps.afterResponse).not.toHaveBeenCalled();
  });

  it("writes again once the last use is more than an hour old", async () => {
    const { deps, afterWork } = fakeDeps();
    await handleMcpRequest(deps, mcpPost("Bearer snippr_stale"));
    await afterWork[0]();
    expect(deps.recordTokenUse).toHaveBeenCalledWith(
      "token-stale",
      "user-me",
      now,
    );
  });

  it("logs a failed write and leaves the response alone", async () => {
    const { deps, afterWork } = fakeDeps();
    deps.recordTokenUse.mockRejectedValue(new Error("database down"));
    const res = await handleMcpRequest(deps, mcpPost("Bearer snippr_mine"));

    expect(res.status).toBe(200);
    await expect(afterWork[0]()).resolves.toBeUndefined();
    expect(deps.log).toHaveBeenCalledWith(
      "Couldn't record a token's use:",
      expect.any(Error),
    );
  });

  it("records an app's use on its connection, by the same rules", async () => {
    const { deps, afterWork } = fakeDeps();
    await handleMcpRequest(deps, mcpPost("Bearer snippr-access_recent"));
    expect(afterWork).toHaveLength(0);

    await handleMcpRequest(deps, mcpPost("Bearer snippr-access_mine"));
    expect(deps.recordConnectionUse).not.toHaveBeenCalled();
    await afterWork[0]();
    expect(deps.recordConnectionUse).toHaveBeenCalledExactlyOnceWith(
      "app-mine",
      "user-me",
      now,
    );
    expect(deps.recordTokenUse).not.toHaveBeenCalled();
  });

  it("records nothing for a token that doesn't sign in", async () => {
    const { deps } = fakeDeps();
    await handleMcpRequest(deps, mcpPost("Bearer snippr_guest"));
    await handleMcpRequest(deps, mcpPost("Bearer snippr_nope"));
    // A recorded use would start a stopped token's 90 days again.
    await handleMcpRequest(deps, mcpPost("Bearer snippr_unused"));
    await handleMcpRequest(deps, mcpPost("Bearer snippr_never"));
    await handleMcpRequest(deps, mcpPost());
    expect(deps.afterResponse).not.toHaveBeenCalled();
  });
});

// docs/adr/0099, decision 3: a connection holding `snippets:read` isn't
// offered save_snippet, and a call to it anyway is a 403 the app can act on.
// A personal token goes by the same scopes, with its own words and no way to
// ask for more (docs/adr/0102).
describe("a connection or token that can't save", () => {
  const READ = "Bearer snippr-access_read";
  const READ_TOKEN = "Bearer snippr_read";
  const fields = { title: "Sleep", code: "sleep(1)", language: "python" };
  const saveCall = (id: number) => ({
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name: "save_snippet", arguments: fields },
  });

  it.each([
    ["a personal token holding snippets", "snippr_mine", true],
    ["a personal token holding snippets:read", "snippr_read", false],
    ["a personal token holding an unknown scope", "snippr_odd", false],
    ["an app holding snippets", "snippr-access_mine", true],
    ["an app holding snippets:read", "snippr-access_read", false],
  ])("offers saving to %s: %s", async (_who, token, offered) => {
    const { deps } = fakeDeps();
    const client = await connect(deps, token);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).includes("save_snippet")).toBe(offered);
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining(["search_snippets", "get_snippet"]),
    );
    expect(client.getInstructions()?.includes("save to it")).toBe(offered);
  });

  // docs/adr/0101: without this, Claude took the missing tool to mean Snippr
  // can't save, and looked for another way in. Checked in both places because
  // claude.ai reads tool descriptions but doesn't seem to read instructions.
  // The two are told different things, because a token has nothing to
  // disconnect and an app has no token to replace.
  it("tells only what can't save that saving was turned off, and how to turn it on", async () => {
    const { deps } = fakeDeps();
    const told = async (token: string) => {
      const client = await connect(deps, token);
      const { tools } = await client.listTools();
      const search = tools.find((t) => t.name === "search_snippets");
      return [search?.description, client.getInstructions()];
    };

    for (const text of await told("snippr-access_read")) {
      expect(text).toContain("the user turned saving off");
      expect(text).toContain("disconnect this app on snippr.dev/connect");
      expect(text).toContain('"Let it save new snippets" ticked');
      expect(text).not.toContain("new token");
    }
    for (const token of ["snippr_read", "snippr_odd"]) {
      for (const text of await told(token)) {
        expect(text).toContain("the user turned saving off");
        expect(text).toContain("make a new token on snippr.dev/connect");
        expect(text).toContain('"Let it save new snippets" ticked');
        expect(text).not.toContain("disconnect");
      }
    }
    for (const token of ["snippr_mine", "snippr-access_mine"]) {
      for (const text of await told(token)) {
        expect(text).toBeTruthy();
        expect(text).not.toContain("saving off");
      }
    }
  });

  // The MCP spec says a broader scope MUST count as the narrower ones in it,
  // so `snippets` has to do everything `snippets:read` does.
  it.each([
    ["an app holding snippets:read", "snippr-access_read"],
    ["an app holding snippets, which includes it", "snippr-access_mine"],
    ["a token holding snippets:read", "snippr_read"],
  ])("lets %s search and read", async (_scope, token) => {
    const { deps } = fakeDeps();
    const client = await connect(deps, token);
    const found = await call(client, "search_snippets", { query: "debounce" });
    expect(JSON.parse(text(found))[0].id).toBe("snippet-mine");
    const got = await call(client, "get_snippet", { id: "snippet-mine" });
    expect(JSON.parse(text(got)).title).toBe("Debounce");
  });

  it("answers a save with a 403 that asks for snippets, and saves nothing", async () => {
    const { deps, snippets } = fakeDeps();
    const res = await handleMcpRequest(deps, mcpPost(READ, saveCall(1)));

    expect(res.status).toBe(403);
    // Read with the SDK's own parser, as for the 401 above.
    expect(extractWWWAuthenticateParams(res)).toEqual({
      resourceMetadataUrl: new URL(
        "http://localhost/.well-known/oauth-protected-resource/api/mcp",
      ),
      scope: "snippets",
      error: "insufficient_scope",
    });
    expect((await res.json()).error).toMatch(/connected without saving/);
    expect(deps.snippets.create).not.toHaveBeenCalled();
    expect(snippets.has("snippet-new")).toBe(false);
  });

  // docs/adr/0102, decision 3: the header is what sends someone to the Allow
  // page to ask for more, and they made this token read-only on purpose.
  it.each(["snippr_read", "snippr_odd"])(
    "answers a save by the token %s with a 403 that doesn't ask for more, and saves nothing",
    async (token) => {
      const { deps, snippets } = fakeDeps();
      const res = await handleMcpRequest(
        deps,
        mcpPost(`Bearer ${token}`, saveCall(1)),
      );

      expect(res.status).toBe(403);
      expect(res.headers.has("WWW-Authenticate")).toBe(false);
      const { error } = await res.json();
      expect(error).toMatch(/^This token was made without saving/);
      expect(error).toContain("make a new one on snippr.dev/connect");
      expect(error).not.toMatch(/disconnect/);
      expect(deps.snippets.create).not.toHaveBeenCalled();
      expect(snippets.has("snippet-new")).toBe(false);
    },
  );

  // An app that listed the tools before it was connected again might still
  // call save_snippet. The SDK's client gets the 403, not a saved snippet.
  it.each([
    ["an app", "snippr-access_read", /connected without saving/],
    ["a personal token", "snippr_read", /made without saving/],
  ])(
    "refuses a save from the SDK's own client, signed in by %s",
    async (_who, token, message) => {
      const { deps } = fakeDeps();
      const client = await connect(deps, token);
      await expect(call(client, "save_snippet", fields)).rejects.toMatchObject({
        code: 403,
        message: expect.stringMatching(message),
      });
      expect(deps.snippets.create).not.toHaveBeenCalled();
    },
  );

  it.each([READ, READ_TOKEN])(
    "refuses a whole batch with a save in it, from %s",
    async (authorization) => {
      const { deps } = fakeDeps();
      const search = {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "search_snippets", arguments: { query: "x" } },
      };
      const res = await handleMcpRequest(
        deps,
        mcpPost(authorization, [search, saveCall(2)]),
      );
      expect(res.status).toBe(403);
      expect(deps.search.ask).not.toHaveBeenCalled();
      expect(deps.snippets.create).not.toHaveBeenCalled();
    },
  );

  it("still counts as a use of the connection", async () => {
    const { deps, afterWork } = fakeDeps();
    await handleMcpRequest(deps, mcpPost(READ, saveCall(1)));
    await afterWork[0]();
    expect(deps.recordConnectionUse).toHaveBeenCalledWith(
      "app-read",
      "user-me",
      now,
    );
  });

  // The body is read from a copy, so the library still answers anything
  // that isn't a save, including a body it can't parse, as it always has.
  it("leaves a body that isn't JSON to the library's own error", async () => {
    const { deps } = fakeDeps();
    const res = await handleMcpRequest(deps, mcpPost(READ, "{not json"));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe(-32700);
  });

  it("lets an app holding snippets save, as before", async () => {
    const { deps, snippets } = fakeDeps();
    const client = await connect(deps, "snippr-access_mine");
    const result = await call(client, "save_snippet", fields);
    expect(result.isError).toBeFalsy();
    expect(snippets.get("snippet-new")).toMatchObject({
      ...fields,
      userId: "user-me",
    });
  });
});

// Bodies that aren't the shape it expects never count as a save. The library
// answers those itself.
describe("callsSave", () => {
  const save = { method: "tools/call", params: { name: "save_snippet" } };

  it.each([
    ["a save", save, true],
    ["a save inside a batch", [{ method: "tools/list" }, save], true],
    [
      "a search",
      { method: "tools/call", params: { name: "search_snippets" } },
      false,
    ],
    ["a list of tools", { method: "tools/list" }, false],
    ["a call with no params", { method: "tools/call" }, false],
    ["a save named by another method", { method: "save_snippet" }, false],
    ["null", null, false],
    ["a string", "save_snippet", false],
    ["an empty batch", [], false],
    ["a batch of nulls", [null, 1], false],
  ])("is %s: %s", (_what, body, expected) => {
    expect(callsSave(body)).toBe(expected);
  });
});

describe("search_snippets", () => {
  it("searches only the token owner's snippets", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps);
    const result = await call(client, "search_snippets", {
      query: "debounce",
    });

    expect(result.isError).toBeFalsy();
    const found = JSON.parse(text(result));
    expect(found.map((s: Snippet) => s.id)).toEqual(["snippet-mine"]);
    expect(deps.search.ask.mock.calls[0][0]).not.toContain("Their secret");
  });

  it("leaves out snippets the user archived", async () => {
    const { deps } = fakeDeps([
      {
        ...snippet("snippet-archived", "user-me", "Old session prompt"),
        archivedAt: at,
      },
    ]);
    const client = await connect(deps);
    await call(client, "search_snippets", { query: "session" });
    expect(deps.search.ask.mock.calls[0][0]).not.toContain(
      "Old session prompt",
    );
  });

  it("counts against the AI rate limit, and stops at it", async () => {
    const { deps } = fakeDeps();
    deps.search.increment.mockResolvedValue(1_000);
    const client = await connect(deps);
    const result = await call(client, "search_snippets", { query: "x" });

    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/a lot of AI/);
    expect(deps.search.ask).not.toHaveBeenCalled();
  });
});

describe("get_snippet", () => {
  it("returns the token owner's snippet", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps);
    const result = await call(client, "get_snippet", { id: "snippet-mine" });
    expect(JSON.parse(text(result)).title).toBe("Debounce");
  });

  it("won't return someone else's snippet", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps);
    const result = await call(client, "get_snippet", { id: "snippet-theirs" });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Snippet not found.");
    expect(text(result)).not.toContain("Their secret");
  });

  // Postgres refuses the null character even in a lookup, and this id never
  // passes through a schema in a body (docs/adr/0084).
  it("answers an id with a null character without asking the store", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps);
    const result = await call(client, "get_snippet", {
      id: "snippet-mine\u0000",
    });

    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/^That id has an invisible null character/);
    expect(deps.snippets.get).not.toHaveBeenCalled();
    expect(deps.log).not.toHaveBeenCalled();
  });
});

describe("save_snippet", () => {
  const fields = {
    title: "Sleep",
    code: "await new Promise((r) => setTimeout(r, ms));",
    language: "typescript",
  };

  it("saves it to the token owner's library", async () => {
    const { deps, snippets } = fakeDeps();
    const client = await connect(deps);
    const result = await call(client, "save_snippet", {
      ...fields,
      userId: "user-other",
    });

    expect(result.isError).toBeFalsy();
    expect(snippets.get("snippet-new")).toMatchObject({
      ...fields,
      userId: "user-me",
    });
  });

  it("uses the API's validation and its messages", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps);
    const result = await call(client, "save_snippet", {
      ...fields,
      title: "x".repeat(201),
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/up to 200 characters/);
  });

  it("won't save a null character, and says so", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps);
    const result = await call(client, "save_snippet", {
      ...fields,
      code: "a\u0000b",
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/^The code has an invisible null character/);
    expect(deps.snippets.create).not.toHaveBeenCalled();
  });

  // The MCP client's JSON goes through JSON.stringify on its way to the
  // API's schema, which writes a lone half back out as "\ud83d", so the
  // schema still sees it.
  it("won't save half of an emoji, and says so", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps);
    const result = await call(client, "save_snippet", {
      ...fields,
      title: "Party \ud83d",
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/^The title has a broken character/);
    expect(deps.snippets.create).not.toHaveBeenCalled();
  });

  it("won't save into someone else's folder", async () => {
    const { deps } = fakeDeps();
    const client = await connect(deps);
    const result = await call(client, "save_snippet", {
      ...fields,
      folderId: "folder-theirs",
    });
    expect(result.isError).toBe(true);
    expect(deps.snippets.create).not.toHaveBeenCalled();
  });

  it("stops at the snippet cap", async () => {
    const full = Array.from({ length: SNIPPET_CAPS.member - 1 }, (_, i) =>
      snippet(`snippet-extra-${i}`, "user-me"),
    );
    const { deps } = fakeDeps(full);
    const client = await connect(deps);
    const result = await call(client, "save_snippet", fields);
    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/limit/);
  });

  it("answers a crash with the usual message, never the exception's", async () => {
    const { deps } = fakeDeps();
    vi.mocked(deps.snippets.create).mockRejectedValue(
      new Error("connection string postgres://secret"),
    );
    const client = await connect(deps);
    const result = await call(client, "save_snippet", fields);

    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Something broke on our end. Try again.");
    expect(deps.log).toHaveBeenCalled();
  });
});
