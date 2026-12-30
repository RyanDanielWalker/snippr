import { describe, expect, it, vi } from "vitest";
import {
  TOKEN_CAP,
  TOKEN_PREFIX,
  bearerToken,
  createToken,
  deleteToken,
  generateToken,
  hashToken,
  signInWithToken,
  type SignInDeps,
  type TokenStore,
  type TokenSummary,
} from "./api-tokens";
import type { StoredToken as OAuthToken } from "./oauth-store";

const me = { id: "user-me", isGuest: false };
const guest = { id: "user-guest", isGuest: true };
const at = new Date("2026-10-21T12:00:00.000Z");

type StoredToken = Omit<TokenSummary, "scope"> & {
  userId: string;
  tokenHash: string;
  /** Left out for a token that has the column's default. */
  scope?: string;
};

// An in-memory stand-in for the database: two users with a token each,
// and a guest. Real hashes, so signInWithToken is tested end to end.
function fakeStore(extra: StoredToken[] = []) {
  const tokens = new Map<string, StoredToken>(
    [
      {
        id: "token-mine",
        name: "Laptop",
        createdAt: at,
        lastUsedAt: null,
        userId: "user-me",
        tokenHash: hashToken("snippr_mine"),
      },
      {
        id: "token-theirs",
        name: "Theirs",
        createdAt: at,
        lastUsedAt: null,
        userId: "user-other",
        tokenHash: hashToken("snippr_theirs"),
      },
      {
        id: "token-guest",
        name: "Guest",
        createdAt: at,
        lastUsedAt: null,
        userId: "user-guest",
        tokenHash: hashToken("snippr_guest"),
      },
      ...extra,
    ].map((t) => [t.id, t]),
  );
  const users = new Map([
    ["user-me", { id: "user-me", guestExpiresAt: null }],
    ["user-other", { id: "user-other", guestExpiresAt: null }],
    ["user-guest", { id: "user-guest", guestExpiresAt: at }],
  ]);
  let nextId = 1;
  const own = (userId: string) =>
    [...tokens.values()].filter((t) => t.userId === userId);
  const toSummary = ({
    id,
    name,
    createdAt,
    lastUsedAt,
    scope = "snippets",
  }: StoredToken) => ({ id, name, createdAt, lastUsedAt, scope });
  // Whether the lock was held at each count and create, in order.
  let held = false;
  const heldAt: boolean[] = [];

  const store = {
    tokens,
    heldAt,
    list: vi.fn(async (userId: string) => own(userId).map(toSummary)),
    count: vi.fn(async (userId: string) => {
      heldAt.push(held);
      return own(userId).length;
    }),
    create: vi.fn(
      async (data: {
        userId: string;
        name: string;
        tokenHash: string;
        scope: string;
      }) => {
        heldAt.push(held);
        const created = {
          id: `token-new-${nextId++}`,
          createdAt: at,
          lastUsedAt: null,
          ...data,
        };
        tokens.set(created.id, created);
        return toSummary(created);
      },
    ),
    // Matches on id and userId, like the Prisma store.
    delete: vi.fn(async (id: string, userId: string) => {
      if (tokens.get(id)?.userId !== userId) return false;
      return tokens.delete(id);
    }),
    findUser: vi.fn(async (tokenHash: string) => {
      const token = [...tokens.values()].find((t) => t.tokenHash === tokenHash);
      const user = token && users.get(token.userId);
      if (!token || !user) return null;
      const { id, createdAt, lastUsedAt, scope = "snippets" } = token;
      return { ...user, token: { id, createdAt, lastUsedAt, scope } };
    }),
    // Matches on id and userId, like the Prisma store.
    recordUse: vi.fn(async (id: string, userId: string, at: Date) => {
      const token = tokens.get(id);
      if (token?.userId === userId) token.lastUsedAt = at;
    }),
    // Nothing here runs at once, so the lock just hands over the store.
    withCreateLock: vi.fn(async (_userId: string, work) => {
      held = true;
      try {
        return await work(store);
      } finally {
        held = false;
      }
    }) as TokenStore["withCreateLock"],
  } satisfies TokenStore & { tokens: unknown; heldAt: boolean[] };
  return store;
}

function request(body: unknown, headers: HeadersInit = {}) {
  return new Request("http://localhost/api/tokens", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function withAuth(authorization: string) {
  return new Request("http://localhost/api/mcp", {
    headers: { authorization },
  });
}

describe("generateToken", () => {
  it("makes a prefixed token with 32 random bytes", () => {
    const token = generateToken();
    expect(token.startsWith(TOKEN_PREFIX)).toBe(true);
    // 32 bytes of base64url is 43 characters.
    expect(token).toMatch(/^snippr_[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(token);
  });
});

describe("hashToken", () => {
  it("is the SHA-256 in hex", () => {
    expect(hashToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("bearerToken", () => {
  it("reads the token from a Bearer header, whatever the scheme's case", () => {
    expect(bearerToken(withAuth("Bearer snippr_x"))).toBe("snippr_x");
    expect(bearerToken(withAuth("bearer snippr_x"))).toBe("snippr_x");
  });

  it("is null for no header, another scheme, or a header with spaces in the token", () => {
    expect(bearerToken(new Request("http://localhost/"))).toBeNull();
    expect(bearerToken(withAuth("Basic dXNlcjpwYXNz"))).toBeNull();
    expect(bearerToken(withAuth("Bearer"))).toBeNull();
    expect(bearerToken(withAuth("Bearer a b"))).toBeNull();
  });
});

const RESOURCE = "https://snippr.dev/api/mcp";

/** Signs in with a header, with no OAuth tokens unless some are passed. */
function signIn(
  store: Pick<TokenStore, "findUser">,
  authorization: string,
  oauth: Partial<SignInDeps> = {},
  now = at,
) {
  return signInWithToken(
    {
      findTokenUser: store.findUser,
      findOAuthToken: async () => null,
      oauthResource: () => RESOURCE,
      ...oauth,
    },
    withAuth(authorization),
    now,
  );
}

/** What every refusal but a stopped token's says. */
const INVALID = { ok: false, reason: "invalid" };

describe("signInWithToken", () => {
  it("finds the token's owner, and which token it is", async () => {
    const store = fakeStore();
    expect(await signIn(store, "Bearer snippr_mine")).toEqual({
      ok: true,
      signIn: {
        user: me,
        kind: "personal",
        used: { id: "token-mine", lastUsedAt: null },
        maySave: true,
      },
    });
  });

  // docs/adr/0102, decision 1: the same rule as an app's connection, below.
  it.each([
    ["snippets:read", false],
    ["something-new", false],
    ["", false],
    ["snippets", true],
  ])("says a token holding %j may save: %s", async (scope, maySave) => {
    const store = fakeStore([
      {
        id: "token-scoped",
        name: "Scoped",
        createdAt: at,
        lastUsedAt: null,
        userId: "user-me",
        tokenHash: hashToken("snippr_scoped"),
        scope,
      },
    ]);
    expect(await signIn(store, "Bearer snippr_scoped")).toEqual({
      ok: true,
      signIn: {
        user: me,
        kind: "personal",
        used: { id: "token-scoped", lastUsedAt: null },
        maySave,
      },
    });
  });

  it("refuses an unknown token", async () => {
    const store = fakeStore();
    expect(await signIn(store, "Bearer snippr_nope")).toEqual(INVALID);
  });

  it("doesn't look up something that isn't a Snippr token", async () => {
    const store = fakeStore();
    expect(await signIn(store, "Bearer ghp_abc")).toEqual(INVALID);
    expect(store.findUser).not.toHaveBeenCalled();
  });

  it("refuses a guest's token", async () => {
    const store = fakeStore();
    expect(await signIn(store, "Bearer snippr_guest")).toEqual(INVALID);
  });

  // docs/adr/0104: 90 days without a use, counted from the last one, or from
  // the day it was made if there never was one. `at` is when they were made.
  describe("a token that goes unused", () => {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const afterDays = (days: number, ms = 0) =>
      new Date(at.getTime() + days * DAY_MS + ms);
    const UNUSED = { ok: false, reason: "unused" };

    const signInAt = (now: Date, lastUsedAt: Date | null, user = "user-me") =>
      signIn(
        fakeStore([
          {
            id: "token-old",
            name: "Old",
            createdAt: at,
            lastUsedAt,
            userId: user,
            tokenHash: hashToken("snippr_old"),
          },
        ]),
        "Bearer snippr_old",
        {},
        now,
      );

    it("works until a moment before the limit, and not at it", async () => {
      expect(await signInAt(afterDays(90, -1), null)).toMatchObject({
        ok: true,
      });
      expect(await signInAt(afterDays(90), null)).toEqual(UNUSED);
    });

    it("counts from the last use, not from when it was made", async () => {
      const lastUsedAt = afterDays(400);
      expect(await signInAt(afterDays(490, -1), lastUsedAt)).toMatchObject({
        ok: true,
        signIn: { used: { id: "token-old", lastUsedAt } },
      });
      expect(await signInAt(afterDays(490), lastUsedAt)).toEqual(UNUSED);
    });

    // The reason would tell a guest's token apart from a made-up one.
    it("says nothing special about a guest's", async () => {
      expect(await signInAt(afterDays(90), null, "user-guest")).toEqual(
        INVALID,
      );
    });
  });

  it("needs nothing from OAuth for a personal token", async () => {
    const oauth = {
      findOAuthToken: vi.fn(async () => null),
      oauthResource: () => {
        throw new Error("NEXTAUTH_URL is not set");
      },
    };
    expect(
      await signIn(fakeStore(), "Bearer snippr_mine", oauth),
    ).toMatchObject({ ok: true });
    expect(oauth.findOAuthToken).not.toHaveBeenCalled();
  });
});

describe("signInWithToken, with an OAuth access token", () => {
  const ACCESS = "snippr-access_mine";

  /** Signs in with ACCESS, stored as a good token with some changes. */
  async function signInOAuth(
    changes: Partial<OAuthToken> = {},
    {
      token = ACCESS,
      guestExpiresAt = null as Date | null,
      scope = "snippets",
    } = {},
  ) {
    const store = fakeStore();
    const stored: OAuthToken = {
      id: "access-row",
      kind: "ACCESS",
      resource: RESOURCE,
      expiresAt: new Date(at.getTime() + 1),
      usedAt: null,
      connection: {
        id: "connection-mine",
        userId: "user-me",
        clientId: "https://claude.ai/oauth/test-client",
        scope,
        lastUsedAt: at,
        user: { guestExpiresAt },
      },
      ...changes,
    };
    const findOAuthToken = vi.fn(async (hash: string) =>
      hash === hashToken(ACCESS) ? stored : null,
    );
    const result = await signIn(store, `Bearer ${token}`, { findOAuthToken });
    return { result, store, findOAuthToken };
  }

  it("finds the user who allowed the app, and its connection", async () => {
    const { result, store } = await signInOAuth();
    expect(result).toEqual({
      ok: true,
      signIn: {
        user: me,
        kind: "oauth",
        used: { id: "connection-mine", lastUsedAt: at },
        maySave: true,
      },
    });
    expect(store.findUser).not.toHaveBeenCalled();
  });

  // docs/adr/0099, decision 3: the connection's scope decides whether the
  // request may save, and only `snippets` may.
  it.each([
    ["snippets:read", false],
    ["something-new", false],
    ["snippets", true],
  ])("says a connection holding %j may save: %s", async (scope, maySave) => {
    const { result } = await signInOAuth({}, { scope });
    expect(result).toMatchObject({ signIn: { kind: "oauth", maySave } });
  });

  it("refuses one that isn't stored, like after a disconnect", async () => {
    const { result } = await signInOAuth({}, { token: "snippr-access_gone" });
    expect(result).toEqual(INVALID);
  });

  it("refuses one at the moment it expires", async () => {
    expect((await signInOAuth({ expiresAt: at })).result).toEqual(INVALID);
  });

  it("refuses one issued for another address", async () => {
    for (const resource of [
      "https://other.example/api/mcp",
      "https://snippr.dev",
      `${RESOURCE}/`,
    ]) {
      expect((await signInOAuth({ resource })).result).toEqual(INVALID);
    }
  });

  // An app has its own 30 days, on its refresh token (docs/adr/0104).
  it("isn't stopped by a connection's old last use", async () => {
    const { result } = await signInOAuth({
      connection: {
        id: "connection-mine",
        userId: "user-me",
        clientId: "https://claude.ai/oauth/test-client",
        scope: "snippets",
        lastUsedAt: new Date("2025-01-01T00:00:00.000Z"),
        user: { guestExpiresAt: null },
      },
    });
    expect(result).toMatchObject({ ok: true, signIn: { kind: "oauth" } });
  });

  it("refuses a guest's", async () => {
    const { result } = await signInOAuth({}, { guestExpiresAt: at });
    expect(result).toEqual(INVALID);
  });

  it("refuses a refresh token, without looking it up", async () => {
    const { result, findOAuthToken } = await signInOAuth(
      {},
      { token: "snippr-refresh_mine" },
    );
    expect(result).toEqual(INVALID);
    expect(findOAuthToken).not.toHaveBeenCalled();

    // And by its row, should one ever carry the wrong prefix.
    expect((await signInOAuth({ kind: "REFRESH" })).result).toEqual(INVALID);
  });
});

describe("createToken", () => {
  it("is 401 without a user", async () => {
    const res = await createToken(
      fakeStore(),
      null,
      request({ name: "x", save: true }),
    );
    expect(res.status).toBe(401);
  });

  it("is 403 for a demo guest, before anything is stored", async () => {
    const store = fakeStore();
    const res = await createToken(
      store,
      guest,
      request({ name: "x", save: true }),
    );
    expect(res.status).toBe(403);
    expect(store.create).not.toHaveBeenCalled();
  });

  // Two parallel creates at 9 would otherwise both count 9 (docs/adr/0025).
  it("counts and creates while holding the user's lock", async () => {
    const store = fakeStore();
    const res = await createToken(
      store,
      me,
      request({ name: "Laptop", save: true }),
    );
    expect(res.status).toBe(200);
    expect(store.withCreateLock).toHaveBeenCalledWith(
      "user-me",
      expect.any(Function),
    );
    expect(store.heldAt).toEqual([true, true]);
  });

  it("is 400 without a name", async () => {
    const res = await createToken(
      fakeStore(),
      me,
      request({ name: "  ", save: true }),
    );
    expect(res.status).toBe(400);
  });

  it("is 409 at the cap", async () => {
    const extra = Array.from({ length: TOKEN_CAP - 1 }, (_, i) => ({
      id: `token-extra-${i}`,
      name: "Extra",
      createdAt: at,
      lastUsedAt: null,
      userId: "user-me",
      tokenHash: `hash-${i}`,
    }));
    const store = fakeStore(extra);
    const res = await createToken(
      store,
      me,
      request({ name: "One more", save: true }),
    );
    expect(res.status).toBe(409);
    expect(store.create).not.toHaveBeenCalled();
  });

  it("answers with the token once and stores only its hash", async () => {
    const store = fakeStore();
    const res = await createToken(
      store,
      me,
      request({ name: "  Claude Code  ", save: true, userId: "user-other" }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe("Claude Code");
    expect(body.token).toMatch(/^snippr_/);

    const stored = store.tokens.get(body.id)!;
    expect(stored.userId).toBe("user-me");
    expect(stored.tokenHash).toBe(hashToken(body.token));
    expect(JSON.stringify([...store.tokens.values()])).not.toContain(
      body.token,
    );

    // And the new token signs in as its owner, never used yet.
    expect(await signIn(store, `Bearer ${body.token}`)).toEqual({
      ok: true,
      signIn: {
        user: me,
        kind: "personal",
        used: { id: body.id, lastUsedAt: null },
        maySave: true,
      },
    });
  });

  // docs/adr/0102, decision 2: what the form's checkbox sent decides what is
  // stored, and the new token signs in with exactly that.
  it.each([
    [true, "snippets"],
    [false, "snippets:read"],
  ])("stores save: %s as %s", async (save, scope) => {
    const store = fakeStore();
    const res = await createToken(store, me, request({ name: "Cursor", save }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(store.tokens.get(body.id)!.scope).toBe(scope);
    expect(await signIn(store, `Bearer ${body.token}`)).toMatchObject({
      signIn: { maySave: save },
    });
  });

  // A page open from before the checkbox existed sends only a name.
  it.each([[undefined], ["false"], [null], [0]])(
    "is 400 when save is %j, says to refresh, and stores nothing",
    async (save) => {
      const store = fakeStore();
      const res = await createToken(store, me, request({ name: "x", save }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/Refresh the page/);
      expect(store.create).not.toHaveBeenCalled();
    },
  );
});

describe("deleteToken", () => {
  it("is 401 without a user", async () => {
    const res = await deleteToken(
      fakeStore(),
      null,
      request({ id: "token-mine" }),
    );
    expect(res.status).toBe(401);
  });

  it("is 400 without an id", async () => {
    const res = await deleteToken(fakeStore(), me, request({}));
    expect(res.status).toBe(400);
  });

  it("is 403 for someone else's token, and leaves it alone", async () => {
    const store = fakeStore();
    const res = await deleteToken(store, me, request({ id: "token-theirs" }));
    expect(res.status).toBe(403);
    expect(store.tokens.has("token-theirs")).toBe(true);
  });

  it("is 403 for a token that doesn't exist", async () => {
    const res = await deleteToken(fakeStore(), me, request({ id: "nope" }));
    expect(res.status).toBe(403);
  });

  it("revokes the user's own token, which then stops working", async () => {
    const store = fakeStore();
    const res = await deleteToken(store, me, request({ id: "token-mine" }));
    expect(res.status).toBe(200);
    expect(await signIn(store, "Bearer snippr_mine")).toEqual(INVALID);
  });
});
