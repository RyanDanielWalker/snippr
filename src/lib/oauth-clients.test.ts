import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLIENT_DOCUMENT_MAX_BYTES,
  CLIENT_NAME_MAX,
  checkClient,
  isLoopback,
  testClientHost,
  type ClientDeps,
} from "./oauth-clients";

const CLAUDE_CODE = "https://claude.ai/oauth/claude-code-client-metadata";
const HOSTED_CALLBACK = "https://claude.ai/api/mcp/auth_callback";

// Claude Code's real document, as claude.ai served it on 2026-12-07.
const claudeCode = {
  client_id: CLAUDE_CODE,
  client_name: "Claude Code",
  client_uri: "https://claude.ai",
  redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
};

const hosted = { ...claudeCode, redirect_uris: [HOSTED_CALLBACK] };

function setup(answer: () => Response | Promise<Response>) {
  const fetch = vi.fn<ClientDeps["fetch"]>(async () => answer());
  const log = vi.fn();
  return { fetch, log };
}

const serving = (document: unknown) => setup(() => Response.json(document));

const refused = (reason: string) => ({ ok: false, reason });

describe("checkClient", () => {
  it("accepts Claude Code's real document, on whatever port it picked", async () => {
    const deps = serving(claudeCode);

    expect(
      await checkClient(deps, CLAUDE_CODE, "http://localhost:3118/callback"),
    ).toEqual({ ok: true, client: { id: CLAUDE_CODE, name: "Claude Code" } });
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("fetches the client id itself, with redirects off and a time limit", async () => {
    const deps = serving(hosted);
    await checkClient(deps, CLAUDE_CODE, HOSTED_CALLBACK);

    expect(deps.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = deps.fetch.mock.calls[0];
    expect(url).toBe(CLAUDE_CODE);
    expect(init.redirect).toBe("manual");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  // The client document draft, sections 6, 6.2, 10.7.1 and 11.1.
  it("asks for JSON, sends nothing about the user, and keeps no copy", async () => {
    const deps = serving(hosted);
    await checkClient(deps, CLAUDE_CODE, HOSTED_CALLBACK);

    const [, init] = deps.fetch.mock.calls[0];
    expect(init.headers).toEqual({
      Accept: "application/json",
      "User-Agent": "snippr",
    });
    expect(init.credentials).toBeUndefined();
    // Nothing is cached, so an error or a bad document can't be either.
    expect(init.cache).toBe("no-store");
  });

  it("logs a refusal with the client id, inside an object", async () => {
    const deps = serving(claudeCode);
    const clientId = "https://claude.com/oauth/client";
    await checkClient(deps, clientId, HOSTED_CALLBACK);

    expect(deps.log).toHaveBeenCalledExactlyOnceWith(
      "Refused an OAuth client:",
      {
        reason: "untrusted-host",
        detail: "claude.com is not on the list",
        clientId,
        redirectUri: HOSTED_CALLBACK,
      },
    );
  });

  it("cuts long addresses short in the log", async () => {
    const deps = serving(claudeCode);
    await checkClient(deps, "x".repeat(10_000), "y".repeat(10_000));

    const { clientId, redirectUri } = deps.log.mock.calls[0][1];
    expect(clientId).toHaveLength(300);
    expect(redirectUri).toHaveLength(300);
  });
});

describe("the client id, checked before anything is fetched", () => {
  it.each([
    ["empty", ""],
    ["not a URL", "claude-code"],
    ["plain http", "http://claude.ai/oauth/client"],
    ["another scheme", "file:///etc/passwd"],
    ["a username", "https://me@claude.ai/oauth/client"],
    ["a password", "https://:pw@claude.ai/oauth/client"],
    ["a fragment", "https://claude.ai/oauth/client#x"],
    ["an empty fragment", "https://claude.ai/oauth/client#"],
    ["no path", "https://claude.ai/"],
    ["no path or slash", "https://claude.ai"],
    ["a double-dot path", "https://claude.ai/oauth/../client"],
    ["an encoded double-dot path", "https://claude.ai/oauth/%2e%2e/client"],
    ["a single-dot path", "https://claude.ai/./client"],
    ["capitals in the host", "https://Claude.ai/oauth/client"],
    ["the usual port spelled out", "https://claude.ai:443/oauth/client"],
    ["a space in front", " https://claude.ai/oauth/client"],
    ["a line break", "https://claude.ai/oauth/\nclient"],
  ])("refuses %s", async (_, clientId) => {
    const deps = serving({ ...hosted, client_id: clientId });

    expect(await checkClient(deps, clientId, HOSTED_CALLBACK)).toEqual(
      refused("invalid-client-id"),
    );
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["a stranger", "https://evil.example/client"],
    ["a subdomain", "https://files.claude.ai/client"],
    ["a name that ends the same", "https://notclaude.ai/client"],
    ["a name that starts the same", "https://claude.ai.evil.example/client"],
    ["another port", "https://claude.ai:8443/client"],
    ["a trailing dot", "https://claude.ai./client"],
    ["this machine", "https://localhost/client"],
    ["this machine by number", "https://127.0.0.1/client"],
    ["this machine over IPv6", "https://[::1]/client"],
    ["a private network", "https://10.0.0.1/client"],
    ["a cloud metadata service", "https://169.254.169.254/latest/meta-data"],
    // The draft's section 10.1: a client id that's also Snippr's own
    // address would make tokens ambiguous.
    ["Snippr itself", "https://snippr.dev/api/mcp"],
  ])("refuses a host that isn't on the list: %s", async (_, clientId) => {
    const deps = serving({ ...hosted, client_id: clientId });

    expect(await checkClient(deps, clientId, HOSTED_CALLBACK)).toEqual(
      refused("untrusted-host"),
    );
    expect(deps.fetch).not.toHaveBeenCalled();
  });
});

describe("the answer", () => {
  const check = (deps: ClientDeps) =>
    checkClient(deps, CLAUDE_CODE, HOSTED_CALLBACK);
  const body = JSON.stringify(hosted);
  const json = { "Content-Type": "application/json" };

  it.each([201, 301, 302, 403, 404])("refuses a %i", async (status) => {
    const deps = setup(() => new Response(body, { status, headers: json }));
    expect(await check(deps)).toEqual(refused("invalid-document"));
  });

  it.each([429, 500, 503])(
    "calls a %i unreachable, since it may pass",
    async (status) => {
      const deps = setup(() => new Response(body, { status, headers: json }));
      expect(await check(deps)).toEqual(refused("unreachable"));
    },
  );

  it("calls a failed fetch unreachable", async () => {
    const deps = setup(() => Promise.reject(new TypeError("fetch failed")));
    expect(await check(deps)).toEqual(refused("unreachable"));
  });

  it.each([
    "application/json; charset=utf-8",
    "application/cimd+json",
    "Application/JSON",
  ])("reads %s", async (type) => {
    const deps = setup(
      () => new Response(body, { headers: { "Content-Type": type } }),
    );
    expect(await check(deps)).toMatchObject({ ok: true });
  });

  it.each(["text/html", "text/plain", "application/jsonp", "text/json", ""])(
    'refuses the content type "%s"',
    async (type) => {
      const deps = setup(
        () => new Response(body, { headers: { "Content-Type": type } }),
      );
      expect(await check(deps)).toEqual(refused("invalid-document"));
    },
  );

  it("reads a document exactly at the size limit, and refuses one byte more", async () => {
    const sized = (bytes: number) =>
      setup(() => new Response(body.padEnd(bytes), { headers: json }));

    expect(await check(sized(CLIENT_DOCUMENT_MAX_BYTES))).toMatchObject({
      ok: true,
    });
    expect(await check(sized(CLIENT_DOCUMENT_MAX_BYTES + 1))).toEqual(
      refused("invalid-document"),
    );
  });

  it("stops reading a body that never ends", async () => {
    let sent = 0;
    const cancel = vi.fn();
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1024;
        controller.enqueue(new Uint8Array(1024).fill(32));
      },
      cancel,
    });
    const deps = setup(() => new Response(endless, { headers: json }));

    expect(await check(deps)).toEqual(refused("invalid-document"));
    expect(cancel).toHaveBeenCalled();
    expect(sent).toBeLessThan(CLIENT_DOCUMENT_MAX_BYTES * 2);
  });

  it("reads a character split across two chunks", async () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ ...hosted, client_name: "Café" }),
    );
    const middle = bytes.indexOf(0xc3) + 1;
    const split = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, middle));
        controller.enqueue(bytes.slice(middle));
        controller.close();
      },
    });
    const deps = setup(() => new Response(split, { headers: json }));
    expect(await check(deps)).toMatchObject({ client: { name: "Café" } });
  });
});

describe("the document", () => {
  const check = (document: unknown) =>
    checkClient(serving(document), CLAUDE_CODE, HOSTED_CALLBACK);
  const without = (key: keyof typeof hosted) => {
    const copy: Partial<typeof hosted> = { ...hosted };
    delete copy[key];
    return copy;
  };

  it("refuses text that isn't JSON", async () => {
    const headers = { "Content-Type": "application/json" };
    const deps = setup(() => new Response("<html>", { headers }));
    expect(await checkClient(deps, CLAUDE_CODE, HOSTED_CALLBACK)).toEqual(
      refused("invalid-document"),
    );
  });

  it.each([
    ["null", null],
    ["a list", [hosted]],
    ["no client_id", without("client_id")],
    ["another app's client_id", { ...hosted, client_id: `${CLAUDE_CODE}2` }],
    ["no client_name", without("client_name")],
    ["a blank client_name", { ...hosted, client_name: "  " }],
    [
      "a client_name that's too long",
      { ...hosted, client_name: "x".repeat(CLIENT_NAME_MAX + 1) },
    ],
    ["a null character", { ...hosted, client_name: "Claude\u0000" }],
    ["half an emoji", { ...hosted, client_name: "Claude \ud83d" }],
    ["backwards text", { ...hosted, client_name: "Claude ‮edoC" }],
    ["no redirect_uris", without("redirect_uris")],
    ["redirect_uris as text", { ...hosted, redirect_uris: HOSTED_CALLBACK }],
    [
      "a javascript: return address",
      { ...hosted, redirect_uris: [HOSTED_CALLBACK, "javascript:alert(1)"] },
    ],
    [
      "a client that signs in with a key",
      { ...hosted, token_endpoint_auth_method: "private_key_jwt" },
    ],
    [
      "a client that only lists a key",
      {
        ...without("token_endpoint_auth_method"),
        token_endpoint_auth_methods_supported: ["private_key_jwt"],
      },
    ],
    [
      "a client that doesn't use codes",
      { ...hosted, grant_types: ["client_credentials"] },
    ],
    [
      "a client that wants a token in the redirect",
      { ...hosted, response_types: ["token"] },
    ],
  ])("refuses %s", async (_, document) => {
    expect(await check(document)).toEqual(refused("invalid-document"));
  });

  it("accepts one with only the three required fields", async () => {
    const { client_id, client_name, redirect_uris } = hosted;
    expect(
      await check({ client_id, client_name, redirect_uris }),
    ).toMatchObject({ ok: true });
  });

  it('accepts a list of methods that includes "none"', async () => {
    expect(
      await check({
        ...without("token_endpoint_auth_method"),
        token_endpoint_auth_methods_supported: ["private_key_jwt", "none"],
      }),
    ).toMatchObject({ ok: true });
  });
});

describe("the return address", () => {
  const check = (redirect_uris: string[], requested: string) =>
    checkClient(
      serving({ ...claudeCode, redirect_uris }),
      CLAUDE_CODE,
      requested,
    );

  it.each([
    "http://localhost/callback",
    "http://localhost:3118/callback",
    "http://127.0.0.1:65535/callback",
  ])("accepts %s for a program on this computer", async (requested) => {
    expect(await check(claudeCode.redirect_uris, requested)).toMatchObject({
      ok: true,
    });
  });

  it.each([
    ["another path", "http://localhost:3118/other"],
    ["a longer path", "http://localhost:3118/callback/more"],
    ["an added query", "http://localhost:3118/callback?x=1"],
    ["https", "https://localhost:3118/callback"],
    ["a port that can't exist", "http://localhost:99999/callback"],
    ["a port that isn't a number", "http://localhost:x/callback"],
    ["a host after an @", "http://localhost:1@evil.example/callback"],
    ["a host after a bare @", "http://localhost@evil.example/callback"],
    ["a longer name", "http://localhost.evil.example/callback"],
    ["another loopback address", "http://127.0.0.2/callback"],
    ["empty", ""],
  ])("refuses a localhost one with %s", async (_, requested) => {
    expect(await check(claudeCode.redirect_uris, requested)).toEqual(
      refused("invalid-redirect-uri"),
    );
  });

  it.each([
    ["another host", "https://evil.example/api/mcp/auth_callback"],
    ["a port", "https://claude.ai:8443/api/mcp/auth_callback"],
    ["the usual port", "https://claude.ai:443/api/mcp/auth_callback"],
    ["a trailing slash", `${HOSTED_CALLBACK}/`],
    ["an added query", `${HOSTED_CALLBACK}?next=evil`],
    ["an added fragment", `${HOSTED_CALLBACK}#x`],
    ["capitals", "https://CLAUDE.ai/api/mcp/auth_callback"],
  ])("refuses an https one that differs by %s", async (_, requested) => {
    expect(await check([HOSTED_CALLBACK], requested)).toEqual(
      refused("invalid-redirect-uri"),
    );
  });

  it.each([
    ["plain http to another machine", "http://example.com/callback"],
    ["an app's own scheme", "cursor://callback"],
    ["a fragment", "https://claude.ai/callback#x"],
  ])("refuses %s even when the document lists it", async (_, uri) => {
    expect(await check([uri], uri)).toEqual(refused("invalid-redirect-uri"));
  });
});

// The end-to-end build's fake app (docs/adr/0093, "Tests").
describe("the test build's extra host", () => {
  const TEST_APP = "http://localhost:3102/client.json";
  const TEST_CALLBACK = "http://localhost:3102/callback";
  const testApp = {
    client_id: TEST_APP,
    client_name: "Test App",
    redirect_uris: [TEST_CALLBACK],
  };

  it("accepts the fake app over plain HTTP when its host is named", async () => {
    const deps = { ...serving(testApp), testClientHost: "localhost:3102" };
    expect(await checkClient(deps, TEST_APP, TEST_CALLBACK)).toEqual({
      ok: true,
      client: { id: TEST_APP, name: "Test App" },
    });
  });

  it("refuses it when the host isn't named, as in production", async () => {
    const deps = serving(testApp);
    expect(await checkClient(deps, TEST_APP, TEST_CALLBACK)).toEqual(
      refused("invalid-client-id"),
    );
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["another port", "http://localhost:3103/client.json"],
    ["another host", "http://127.0.0.1:3102/client.json"],
    ["HTTPS on another host", "https://localhost/client.json"],
  ])("trusts nothing else: %s", async (_, clientId) => {
    const deps = {
      ...serving({ ...testApp, client_id: clientId }),
      testClientHost: "localhost:3102",
    };
    const result = await checkClient(deps, clientId, TEST_CALLBACK);
    expect(result.ok).toBe(false);
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  it("still holds claude.ai to HTTPS", async () => {
    const clientId = "http://claude.ai/oauth/client";
    const deps = {
      ...serving({ ...hosted, client_id: clientId }),
      testClientHost: "localhost:3102",
    };
    expect(await checkClient(deps, clientId, HOSTED_CALLBACK)).toEqual(
      refused("invalid-client-id"),
    );
  });
});

describe("testClientHost", () => {
  const local = "http://localhost:3100";

  it("is nothing when the variable isn't set", () => {
    expect(testClientHost({ NEXTAUTH_URL: "https://snippr.dev" })).toBe(
      undefined,
    );
  });

  it("reads localhost and a port on a build running on localhost", () => {
    expect(
      testClientHost({
        OAUTH_TEST_CLIENT_HOST: "localhost:3102",
        NEXTAUTH_URL: local,
      }),
    ).toBe("localhost:3102");
  });

  it.each(["claude.ai", "evil.example:3102", "localhost", "127.0.0.1:3102"])(
    "throws for %s, which isn't localhost and a port",
    (host) => {
      expect(() =>
        testClientHost({ OAUTH_TEST_CLIENT_HOST: host, NEXTAUTH_URL: local }),
      ).toThrow("localhost and a port");
    },
  );

  it.each([["https://snippr.dev"], [undefined]])(
    "throws on a build that isn't on localhost: %s",
    (NEXTAUTH_URL) => {
      expect(() =>
        testClientHost({
          OAUTH_TEST_CLIENT_HOST: "localhost:3102",
          NEXTAUTH_URL,
        }),
      ).toThrow("only for a build on localhost");
    },
  );
});

describe("isLoopback", () => {
  it("knows this computer from everywhere else", () => {
    expect(isLoopback("http://localhost:3118/callback")).toBe(true);
    expect(isLoopback("http://127.0.0.1/callback")).toBe(true);
    expect(isLoopback(HOSTED_CALLBACK)).toBe(false);
    expect(isLoopback("http://localhost:1@evil.example/callback")).toBe(false);
  });
});

// A fake fetch can't show that the options do what they're there for, so
// these use the real one against a small server on this machine.
describe("with the real fetch", () => {
  let server: Server | undefined;

  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  async function servedBy(handler: RequestListener): Promise<ClientDeps> {
    const started = createServer(handler);
    server = started;
    await new Promise<void>((done) => started.listen(0, "127.0.0.1", done));
    const { port } = started.address() as AddressInfo;
    return {
      fetch: (url, init) =>
        fetch(`http://127.0.0.1:${port}${new URL(url).pathname}`, init),
      log: vi.fn(),
      timeoutMs: 200,
    };
  }

  it("doesn't follow a redirect, even to a good document", async () => {
    const paths: (string | undefined)[] = [];
    const deps = await servedBy((req, res) => {
      paths.push(req.url);
      if (req.url === "/moved") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(hosted));
      } else {
        res.writeHead(302, { Location: "/moved" }).end();
      }
    });

    expect(await checkClient(deps, CLAUDE_CODE, HOSTED_CALLBACK)).toEqual(
      refused("invalid-document"),
    );
    expect(paths).toEqual([new URL(CLAUDE_CODE).pathname]);
  });

  it("gives up on a server that never answers", async () => {
    const deps = await servedBy(() => {});
    expect(await checkClient(deps, CLAUDE_CODE, HOSTED_CALLBACK)).toEqual(
      refused("unreachable"),
    );
  });

  it("gives up on a body that stops halfway", async () => {
    const deps = await servedBy((_, res) => {
      res.setHeader("Content-Type", "application/json");
      res.write('{"client_id":');
    });
    expect(await checkClient(deps, CLAUDE_CODE, HOSTED_CALLBACK)).toEqual(
      refused("unreachable"),
    );
  });
});
