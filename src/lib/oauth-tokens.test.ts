import { describe, expect, it, vi } from "vitest";
import { OAuthTokensSchema } from "@modelcontextprotocol/sdk/shared/auth.js";
import { TOKEN_PREFIX, hashToken } from "./api-tokens";
import { ACCESS_TOKEN_PREFIX, REFRESH_TOKEN_PREFIX } from "./oauth-server";
import type { StoredCode, StoredToken, Trade } from "./oauth-store";
import { REUSE_LOG, handleTokenRequest, verifierMatches } from "./oauth-tokens";

// RFC 7636, appendix B: the standard's own example of a secret and its hash,
// so the check is held to the standard and not only to itself.
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

const CLIENT_ID = "https://claude.ai/oauth/test-client";
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const RESOURCE = "https://snippr.dev/api/mcp";
const NOW = new Date("2026-12-08T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const after = (ms: number) => new Date(NOW.getTime() + ms);

const connection = {
  id: "connection",
  userId: "user-me",
  clientId: CLIENT_ID,
  scope: "snippets",
};

const codeRequest = {
  grant_type: "authorization_code",
  code: "the-code",
  code_verifier: VERIFIER,
  client_id: CLIENT_ID,
  redirect_uri: CALLBACK,
  resource: RESOURCE,
};

const refreshRequest = {
  grant_type: "refresh_token",
  refresh_token: "the-refresh-token",
  client_id: CLIENT_ID,
  resource: RESOURCE,
};

function setup({
  code = {},
  token = {},
  spent = true,
  connected = true,
}: {
  code?: Partial<StoredCode>;
  token?: Partial<StoredToken>;
  /** Whether the store still finds the code or token unused. */
  spent?: boolean;
  connected?: boolean;
} = {}) {
  const storedCode: StoredCode = {
    id: "code-row",
    codeChallenge: CHALLENGE,
    redirectUri: CALLBACK,
    resource: RESOURCE,
    expiresAt: after(60 * 1000),
    usedAt: null,
    connection,
    ...code,
  };
  const storedToken: StoredToken = {
    id: "token-row",
    kind: "REFRESH",
    resource: RESOURCE,
    expiresAt: after(30 * DAY),
    usedAt: null,
    connection: {
      ...connection,
      lastUsedAt: null,
      user: { guestExpiresAt: null },
    },
    ...token,
  };
  const store = {
    findCode: vi.fn(async (hash: string) =>
      hash === hashToken("the-code") ? storedCode : null,
    ),
    findToken: vi.fn(async (hash: string) =>
      hash === hashToken("the-refresh-token") ? storedToken : null,
    ),
    tradeCode: vi.fn<(trade: Trade) => Promise<boolean>>(async () => spent),
    rotateRefreshToken: vi.fn<(trade: Trade) => Promise<boolean>>(
      async () => spent,
    ),
    disconnect: vi.fn(async () => connected),
  };
  return { store, log: vi.fn(), now: () => NOW };
}

type Setup = ReturnType<typeof setup>;

function post(deps: Setup, body: BodyInit, contentType?: string) {
  return handleTokenRequest(
    deps,
    new Request("https://snippr.dev/api/oauth/token", {
      method: "POST",
      body,
      ...(contentType && { headers: { "Content-Type": contentType } }),
    }),
  );
}

/** Sends a request with some parameters changed, or left out with null. */
function send(
  deps: Setup,
  request: Record<string, string>,
  changes: Record<string, string | null> = {},
) {
  const params = new URLSearchParams(request);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) params.delete(name);
    else params.set(name, value);
  }
  return post(deps, params);
}

async function expectError(res: Response, error: string, status = 400) {
  expect(res.status).toBe(status);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toEqual({
    error,
    error_description: expect.any(String),
  });
}

function expectNothingChanged({ store }: Setup) {
  expect(store.tradeCode).not.toHaveBeenCalled();
  expect(store.rotateRefreshToken).not.toHaveBeenCalled();
  expect(store.disconnect).not.toHaveBeenCalled();
}

describe("verifierMatches", () => {
  it("accepts RFC 7636's example, and nothing else", () => {
    expect(verifierMatches(VERIFIER, CHALLENGE)).toBe(true);
    expect(verifierMatches(`${VERIFIER}x`, CHALLENGE)).toBe(false);
    // The "plain" method, where the hash is its own secret.
    expect(verifierMatches(CHALLENGE, CHALLENGE)).toBe(false);
  });
});

describe("token prefixes", () => {
  it("can't start a personal token, or each other", () => {
    const prefixes = [TOKEN_PREFIX, ACCESS_TOKEN_PREFIX, REFRESH_TOKEN_PREFIX];
    for (const a of prefixes) {
      for (const b of prefixes) {
        if (a !== b) expect(a.startsWith(b)).toBe(false);
      }
    }
  });
});

describe.each([
  {
    name: "a code",
    request: codeRequest as Record<string, string>,
    method: "tradeCode" as const,
    row: "code-row",
    stored: "code" as const,
  },
  {
    name: "a refresh token",
    request: refreshRequest as Record<string, string>,
    method: "rotateRefreshToken" as const,
    row: "token-row",
    stored: "token" as const,
  },
])("trading $name", ({ request, method, row, stored }) => {
  it("answers with a new pair and stores only their hashes", async () => {
    const deps = setup();
    const res = await send(deps, request);

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toEqual({
      access_token: expect.stringMatching(/^snippr-access_[\w-]{43}$/),
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: expect.stringMatching(/^snippr-refresh_[\w-]{43}$/),
      scope: "snippets",
    });
    expect(OAuthTokensSchema.safeParse(body).success).toBe(true);

    expect(deps.store[method]).toHaveBeenCalledExactlyOnceWith({
      id: row,
      connectionId: "connection",
      userId: "user-me",
      now: NOW,
      access: {
        tokenHash: hashToken(body.access_token),
        expiresAt: after(HOUR),
      },
      refresh: {
        tokenHash: hashToken(body.refresh_token),
        expiresAt: after(30 * DAY),
      },
    });
    expect(deps.store.disconnect).not.toHaveBeenCalled();
  });

  // RFC 6749, section 3.3: when the scope given isn't the one asked for, the
  // answer MUST say so. It comes from the connection, so asking for more in
  // the body, which OAuth lets a refresh try, changes nothing.
  it.each([null, "snippets"])(
    "says snippets:read for a read-only connection, asked for %s",
    async (scope) => {
      const readOnly = { ...connection, scope: "snippets:read" };
      const deps = setup({
        code: { connection: readOnly },
        token: {
          connection: {
            ...readOnly,
            lastUsedAt: null,
            user: { guestExpiresAt: null },
          },
        },
      });
      const res = await send(deps, request, { scope });
      expect(res.status).toBe(200);
      expect((await res.json()).scope).toBe("snippets:read");
    },
  );

  // The same rule the other way round. A refresh may ask for less, and OAuth
  // lets the server ignore that, as Snippr does, but it has to say so.
  it("says snippets for a connection that may save, asked for snippets:read", async () => {
    const res = await send(setup(), request, { scope: "snippets:read" });
    expect(res.status).toBe(200);
    expect((await res.json()).scope).toBe("snippets");
  });

  it("makes different tokens every time", async () => {
    const deps = setup();
    const first = await (await send(deps, request)).json();
    const second = await (await send(deps, request)).json();
    expect(first.access_token).not.toBe(second.access_token);
    expect(first.refresh_token).not.toBe(second.refresh_token);
  });

  it("refuses one at the moment it expires, without disconnecting", async () => {
    const deps = setup({ [stored]: { expiresAt: NOW } });
    await expectError(await send(deps, request), "invalid_grant");
    expectNothingChanged(deps);
  });

  it("disconnects the app when one is used a second time", async () => {
    // Expired since, too: a late second use still means there's a copy.
    const deps = setup({
      [stored]: { usedAt: after(-2 * HOUR), expiresAt: after(-HOUR) },
    });
    await expectError(await send(deps, request), "invalid_grant");

    expect(deps.store[method]).not.toHaveBeenCalled();
    expect(deps.store.disconnect).toHaveBeenCalledExactlyOnceWith(
      "connection",
      "user-me",
    );
    expect(deps.log).toHaveBeenCalledExactlyOnceWith(
      REUSE_LOG,
      expect.objectContaining({ clientId: CLIENT_ID }),
    );
  });

  it("disconnects when another request used it in the meantime", async () => {
    const deps = setup({ spent: false });
    await expectError(await send(deps, request), "invalid_grant");
    expect(deps.store.disconnect).toHaveBeenCalledOnce();
    expect(deps.log).toHaveBeenCalledOnce();
  });

  it("logs nothing when the app was disconnected in the meantime", async () => {
    const deps = setup({ spent: false, connected: false });
    await expectError(await send(deps, request), "invalid_grant");
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("goes by the stored resource when none is sent, and refuses another", async () => {
    expect((await send(setup(), request, { resource: null })).status).toBe(200);

    const deps = setup();
    await expectError(
      await send(deps, request, { resource: "https://evil.example/api/mcp" }),
      "invalid_target",
    );
    expectNothingChanged(deps);
  });

  it("answers server_error when the database fails, and logs why", async () => {
    const deps = setup();
    const err = new Error("secret details");
    deps.store[method].mockRejectedValue(err);
    const res = await send(deps, request);
    expect(await res.clone().text()).not.toContain("secret details");
    await expectError(res, "server_error", 500);
    expect(deps.log).toHaveBeenCalledWith(expect.any(String), err);
  });
});

describe("a code's checks", () => {
  it.each(["code", "code_verifier", "client_id"])(
    "needs %s, and counts an empty one as missing",
    async (name) => {
      for (const value of [null, ""]) {
        const deps = setup();
        await expectError(
          await send(deps, codeRequest, { [name]: value }),
          "invalid_request",
        );
        expectNothingChanged(deps);
      }
    },
  );

  const wrong = {
    code: "made-up",
    code_verifier: "x".repeat(43),
    client_id: "https://claude.ai/oauth/another-client",
    redirect_uri: "https://claude.ai/elsewhere",
  };

  it.each(Object.entries(wrong))("refuses a wrong %s", async (name, value) => {
    const deps = setup();
    await expectError(
      await send(deps, codeRequest, { [name]: value }),
      "invalid_grant",
    );
    expectNothingChanged(deps);
  });

  it.each(Object.entries({ ...wrong, resource: "https://evil.example" }))(
    "doesn't disconnect for a used code with a wrong %s",
    async (name, value) => {
      const deps = setup({ code: { usedAt: after(-1000) } });
      const res = await send(deps, codeRequest, { [name]: value });
      expect(res.status).toBe(400);
      expectNothingChanged(deps);
    },
  );

  it("allows leaving out the return address, as OAuth 2.1 apps do", async () => {
    const res = await send(setup(), codeRequest, { redirect_uri: null });
    expect(res.status).toBe(200);
  });
});

describe("a refresh token's checks", () => {
  it("needs refresh_token", async () => {
    await expectError(
      await send(setup(), refreshRequest, { refresh_token: null }),
      "invalid_request",
    );
  });

  it("refuses a made-up one, and another app's", async () => {
    for (const [name, value] of [
      ["refresh_token", "made-up"],
      ["client_id", "https://claude.ai/oauth/another-client"],
    ]) {
      const deps = setup();
      await expectError(
        await send(deps, refreshRequest, { [name]: value }),
        "invalid_grant",
      );
      expectNothingChanged(deps);
    }
  });

  it("refuses an access token", async () => {
    const deps = setup({ token: { kind: "ACCESS" } });
    await expectError(await send(deps, refreshRequest), "invalid_grant");
    expectNothingChanged(deps);
  });

  it("allows leaving out the client id", async () => {
    const res = await send(setup(), refreshRequest, { client_id: null });
    expect(res.status).toBe(200);
  });
});

describe("reading the request", () => {
  it("refuses anything but a form", async () => {
    const json = JSON.stringify(codeRequest);
    await expectError(
      await post(setup(), json, "application/json"),
      "invalid_request",
    );
    // The right body under the wrong name.
    await expectError(
      await post(
        setup(),
        new URLSearchParams(codeRequest).toString(),
        "text/plain",
      ),
      "invalid_request",
    );
  });

  it("reads the content type in any case, with or without a charset", async () => {
    for (const type of [
      "application/x-www-form-urlencoded",
      "Application/X-WWW-Form-Urlencoded; charset=UTF-8",
    ]) {
      const body = new URLSearchParams(codeRequest).toString();
      expect((await post(setup(), body, type)).status).toBe(200);
    }
  });

  it("refuses a parameter sent twice, even with the same value", async () => {
    for (const [name, value] of Object.entries(codeRequest)) {
      const params = new URLSearchParams(codeRequest);
      params.append(name, value);
      const deps = setup();
      await expectError(await post(deps, params), "invalid_request");
      expectNothingChanged(deps);
    }
  });

  it("ignores parameters it doesn't know", async () => {
    const params = new URLSearchParams(codeRequest);
    params.append("extra", "1");
    params.append("extra", "2");
    expect((await post(setup(), params)).status).toBe(200);
  });

  it("needs a grant type it supports", async () => {
    await expectError(
      await send(setup(), codeRequest, { grant_type: null }),
      "invalid_request",
    );
    for (const type of ["client_credentials", "password", "constructor"]) {
      await expectError(
        await send(setup(), codeRequest, { grant_type: type }),
        "unsupported_grant_type",
      );
    }
  });
});
