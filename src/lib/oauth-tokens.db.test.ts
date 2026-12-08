import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashToken } from "@/lib/api-tokens";
import { oauthStore } from "@/lib/oauth-store";
import { handleTokenRequest } from "@/lib/oauth-tokens";
import { prisma } from "@/lib/prisma";

// The token endpoint's rules on the real store (`npm run test:db`). The unit
// tests check each rule against a fake. These check what only Postgres can
// show: that a second use really ends every token, even when both uses arrive
// at once.

const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CLIENT_ID = "https://client.example/metadata.json";
const NOW = new Date(Date.UTC(2026, 11, 8, 9, 0));

let userId: string;

beforeEach(async () => {
  await prisma.user.deleteMany();
  const ana = await prisma.user.create({ data: { email: "ana@example.com" } });
  userId = ana.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

/** Presses Allow, with the challenge RFC 7636 gives for VERIFIER. */
function allow(code: string) {
  return oauthStore.withConnectLock(userId, (locked) =>
    locked.connect(
      {
        userId,
        clientId: CLIENT_ID,
        clientName: "Claude",
        scope: "snippets",
        code: {
          codeHash: hashToken(code),
          codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
          redirectUri: "https://client.example/callback",
          resource: "https://snippr.example/api/mcp",
          expiresAt: new Date(NOW.getTime() + 60_000),
        },
      },
      NOW,
    ),
  );
}

async function send(params: Record<string, string>) {
  const res = await handleTokenRequest(
    { store: oauthStore, now: () => NOW, log: vi.fn() },
    new Request("https://snippr.example/api/oauth/token", {
      method: "POST",
      body: new URLSearchParams({ client_id: CLIENT_ID, ...params }),
    }),
  );
  return { status: res.status, body: await res.json() };
}

const trade = (code: string) =>
  send({ grant_type: "authorization_code", code, code_verifier: VERIFIER });

const refresh = (token: string) =>
  send({ grant_type: "refresh_token", refresh_token: token });

describe("the token endpoint", () => {
  it("trades a code, refreshes, and stores tokens that can be looked up", async () => {
    await allow("code");
    const first = await trade("code");
    expect(first.status).toBe(200);
    const second = await refresh(first.body.refresh_token);
    expect(second.status).toBe(200);

    const access = await oauthStore.findToken(
      hashToken(second.body.access_token),
    );
    expect(access).toMatchObject({ kind: "ACCESS", connection: { userId } });
  });

  it("ends every token when an old refresh token comes back, and only that app's", async () => {
    await allow("other");
    const other = await trade("other");
    await allow("code");
    const first = await trade("code");
    const second = await refresh(first.body.refresh_token);

    const replay = await refresh(first.body.refresh_token);
    expect(replay).toMatchObject({
      status: 400,
      body: { error: "invalid_grant" },
    });
    for (const token of [
      first.body.access_token,
      second.body.access_token,
      second.body.refresh_token,
    ]) {
      expect(await oauthStore.findToken(hashToken(token))).toBeNull();
    }
    expect((await refresh(other.body.refresh_token)).status).toBe(200);
  });

  it("ends every token when a code is traded twice", async () => {
    await allow("code");
    expect((await trade("code")).status).toBe(200);
    expect((await trade("code")).status).toBe(400);
    expect(await prisma.oAuthToken.count()).toBe(0);
    expect(await prisma.oAuthConnection.count()).toBe(0);
  });

  it("gives out at most one pair, and leaves none working, when 5 arrive at once", async () => {
    await allow("code");
    const results = await Promise.all(
      Array.from({ length: 5 }, () => trade("code")),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 400)).toHaveLength(4);
    expect(await prisma.oAuthToken.count()).toBe(0);
  });
});
