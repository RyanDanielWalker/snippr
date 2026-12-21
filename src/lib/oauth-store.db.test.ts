import { setTimeout } from "node:timers/promises";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { oauthStore, type NewConnection } from "@/lib/oauth-store";

// The OAuth store against a real Postgres (`npm run test:db`,
// docs/adr/0020). Times are passed in, so a test moves the clock by naming a
// later one. Hashes are plain words here: the store never looks inside them.

const RESOURCE = "https://snippr.example/api/mcp";
const NOW = new Date(Date.UTC(2026, 11, 7, 9, 0));
const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
const DAY = 24 * HOUR;

const after = (ms: number) => new Date(NOW.getTime() + ms);

let ana: { id: string };
let ben: { id: string };

beforeEach(async () => {
  // Deleting users cascades to their connections, codes, and tokens.
  await prisma.user.deleteMany();
  ana = await prisma.user.create({ data: { email: "ana@example.com" } });
  ben = await prisma.user.create({ data: { email: "ben@example.com" } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

/** What Allow stores: a connection with a code that lasts 60 seconds. */
function newConnection(
  userId: string,
  codeHash: string,
  now = NOW,
): NewConnection {
  return {
    userId,
    clientId: "https://client.example/metadata.json",
    clientName: "Claude",
    scope: "snippets",
    code: {
      codeHash,
      codeChallenge: "challenge",
      redirectUri: "https://client.example/callback",
      resource: RESOURCE,
      expiresAt: new Date(now.getTime() + 60 * SECOND),
    },
  };
}

/** Presses Allow. */
function allow(
  userId: string,
  codeHash: string,
  { now = NOW, ...rest }: Partial<NewConnection> & { now?: Date } = {},
) {
  return oauthStore.withConnectLock(userId, (locked) =>
    locked.connect({ ...newConnection(userId, codeHash, now), ...rest }, now),
  );
}

/** A new pair: `<name>-access` for an hour, `<name>-refresh` for 30 days. */
function pair(name: string, now: Date) {
  return {
    now,
    access: {
      tokenHash: `${name}-access`,
      expiresAt: new Date(now.getTime() + HOUR),
    },
    refresh: {
      tokenHash: `${name}-refresh`,
      expiresAt: new Date(now.getTime() + 30 * DAY),
    },
  };
}

/** Looks a code up and trades it, the way the token endpoint will. */
async function trade(codeHash: string, name: string, now = NOW) {
  const code = await oauthStore.findCode(codeHash);
  if (!code) throw new Error(`No code ${codeHash}`);
  return oauthStore.tradeCode({
    id: code.id,
    connectionId: code.connection.id,
    userId: code.connection.userId,
    ...pair(name, now),
  });
}

async function rotate(tokenHash: string, name: string, now: Date) {
  const token = await oauthStore.findToken(tokenHash);
  if (!token) throw new Error(`No token ${tokenHash}`);
  return oauthStore.rotateRefreshToken({
    id: token.id,
    connectionId: token.connection.id,
    userId: token.connection.userId,
    ...pair(name, now),
  });
}

const tokenHashes = async () =>
  (await prisma.oAuthToken.findMany({ orderBy: { tokenHash: "asc" } })).map(
    (t) => t.tokenHash,
  );

describe("connect", () => {
  it("stores a connection with its code", async () => {
    const { id } = await allow(ana.id, "code");

    expect(await oauthStore.findCode("code")).toEqual({
      id: expect.any(String),
      codeChallenge: "challenge",
      redirectUri: "https://client.example/callback",
      resource: RESOURCE,
      expiresAt: after(60 * SECOND),
      usedAt: null,
      connection: {
        id,
        userId: ana.id,
        clientId: "https://client.example/metadata.json",
        scope: "snippets",
      },
    });
    expect(await oauthStore.findCode("nope")).toBeNull();
  });

  it("makes a second connection when the same app is allowed again", async () => {
    const laptop = await allow(ana.id, "laptop");
    await trade("laptop", "laptop");
    const desktop = await allow(ana.id, "desktop");
    await trade("desktop", "desktop");

    expect(
      (await oauthStore.list(ana.id, NOW)).map((c) => c.id).sort(),
    ).toEqual([laptop.id, desktop.id].sort());

    // Either can go without the other (docs/adr/0094).
    await oauthStore.disconnect(laptop.id, ana.id);
    expect(await tokenHashes()).toEqual(["desktop-access", "desktop-refresh"]);
  });

  it("clears away only the user's own connections that can't be used again", async () => {
    await allow(ana.id, "abandoned");
    const working = await allow(ana.id, "working");
    await trade("working", "working");
    const bens = await allow(ben.id, "bens");

    // Two minutes on, both untraded codes have expired.
    const later = after(120 * SECOND);
    const pending = await allow(ana.id, "pending", { now: later });
    const newest = await allow(ana.id, "newest", { now: later });

    const left = await prisma.oAuthConnection.findMany();
    expect(left.map((c) => c.id).sort()).toEqual(
      [working.id, bens.id, pending.id, newest.id].sort(),
    );
  });
});

describe("count", () => {
  it("counts the user's connections that work or still could", async () => {
    await allow(ana.id, "untraded");
    await allow(ana.id, "traded");
    await trade("traded", "traded");
    await allow(ben.id, "bens");
    expect(await oauthStore.count(ana.id, NOW)).toBe(2);

    // The untraded code runs out first, then the refresh token.
    expect(await oauthStore.count(ana.id, after(60 * SECOND))).toBe(1);
    expect(await oauthStore.count(ana.id, after(30 * DAY))).toBe(0);
  });
});

describe("withConnectLock", () => {
  it("keeps a limit when many presses of Allow arrive at once", async () => {
    const limit = 3;
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        oauthStore.withConnectLock(ana.id, async (locked) => {
          if ((await locked.count(ana.id, NOW)) >= limit) return false;
          await locked.connect(newConnection(ana.id, `code-${i}`), NOW);
          return true;
        }),
      ),
    );

    expect(results.filter(Boolean)).toHaveLength(limit);
    expect(await prisma.oAuthConnection.count()).toBe(limit);
  });
});

describe("list", () => {
  it("lists only the user's connections, oldest first, with each one's scope and without the client id", async () => {
    const older = await allow(ana.id, "older", { clientName: "Older" });
    await trade("older", "older");
    // One of each scope, so the Connect page can say which may save.
    const newer = await allow(ana.id, "newer", {
      clientName: "Newer",
      scope: "snippets:read",
    });
    await trade("newer", "newer");
    await allow(ben.id, "bens");
    await trade("bens", "bens");
    // Named out of order, so the order can't come from insertion.
    await prisma.oAuthConnection.update({
      where: { id: newer.id },
      data: { createdAt: after(DAY) },
    });
    await prisma.oAuthConnection.update({
      where: { id: older.id },
      data: { createdAt: after(0) },
    });

    expect(await oauthStore.list(ana.id, NOW)).toEqual([
      {
        id: older.id,
        clientName: "Older",
        scope: "snippets",
        createdAt: after(0),
        lastUsedAt: null,
      },
      {
        id: newer.id,
        clientName: "Newer",
        scope: "snippets:read",
        createdAt: after(DAY),
        lastUsedAt: null,
      },
    ]);
  });

  it("leaves out one that never finished, and one unused for 30 days", async () => {
    await allow(ana.id, "code");
    expect(await oauthStore.list(ana.id, NOW)).toEqual([]);

    await trade("code", "first");
    expect(await oauthStore.list(ana.id, after(30 * DAY - 1))).toHaveLength(1);
    expect(await oauthStore.list(ana.id, after(30 * DAY))).toEqual([]);
  });
});

describe("tradeCode", () => {
  it("stores a pair for the code's resource and marks the code used", async () => {
    const { id } = await allow(ana.id, "code");
    expect(await trade("code", "first")).toBe(true);

    expect((await oauthStore.findCode("code"))?.usedAt).toEqual(NOW);
    const connection = {
      id,
      userId: ana.id,
      clientId: "https://client.example/metadata.json",
      scope: "snippets",
      lastUsedAt: null,
      user: { guestExpiresAt: null },
    };
    expect(await oauthStore.findToken("first-access")).toEqual({
      id: expect.any(String),
      kind: "ACCESS",
      resource: RESOURCE,
      expiresAt: after(HOUR),
      usedAt: null,
      connection,
    });
    expect(await oauthStore.findToken("first-refresh")).toEqual({
      id: expect.any(String),
      kind: "REFRESH",
      resource: RESOURCE,
      expiresAt: after(30 * DAY),
      usedAt: null,
      connection,
    });
    expect(await oauthStore.findToken("nope")).toBeNull();
  });

  it("refuses a used code, and still finds it so the reuse shows", async () => {
    await allow(ana.id, "code");
    await trade("code", "first");

    expect(await trade("code", "second")).toBe(false);
    expect(await tokenHashes()).toEqual(["first-access", "first-refresh"]);
    expect((await oauthStore.findCode("code"))?.usedAt).toEqual(NOW);
  });

  it("refuses a code at the moment it expires", async () => {
    await allow(ana.id, "code");
    expect(await trade("code", "late", after(60 * SECOND))).toBe(false);
    expect(await tokenHashes()).toEqual([]);
  });

  it("refuses a code paired with another user or connection", async () => {
    await allow(ana.id, "anas");
    const bens = await allow(ben.id, "bens");
    const code = await oauthStore.findCode("anas");

    for (const wrong of [
      { connectionId: code!.connection.id, userId: ben.id },
      { connectionId: bens.id, userId: ben.id },
    ]) {
      expect(
        await oauthStore.tradeCode({
          id: code!.id,
          ...wrong,
          ...pair("stolen", NOW),
        }),
      ).toBe(false);
    }
    expect(await tokenHashes()).toEqual([]);
  });

  it("lets one through when 10 arrive at once", async () => {
    await allow(ana.id, "code");
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => trade("code", `try${i}`)),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await tokenHashes()).toHaveLength(2);
  });
});

describe("rotateRefreshToken", () => {
  beforeEach(async () => {
    await allow(ana.id, "code");
    await trade("code", "first");
  });

  it("stores a new pair for the same resource and keeps the old one as used", async () => {
    const later = after(HOUR / 2);
    expect(await rotate("first-refresh", "second", later)).toBe(true);

    expect((await oauthStore.findToken("first-refresh"))?.usedAt).toEqual(
      later,
    );
    const refresh = await oauthStore.findToken("second-refresh");
    expect(refresh).toMatchObject({ resource: RESOURCE, usedAt: null });
    // The old access token runs out on its own, so a request already on its
    // way isn't refused.
    expect(await oauthStore.findToken("first-access")).not.toBeNull();
  });

  it("refuses a used one, an expired one, and an access token", async () => {
    await rotate("first-refresh", "second", after(HOUR / 2));

    expect(await rotate("first-refresh", "copy", after(HOUR / 2))).toBe(false);
    expect(await rotate("second-refresh", "late", after(31 * DAY))).toBe(false);
    expect(await rotate("second-access", "wrong", after(HOUR / 2))).toBe(false);
    expect(await tokenHashes()).toEqual([
      "first-access",
      "first-refresh",
      "second-access",
      "second-refresh",
    ]);
  });

  it("deletes the connection's expired codes and tokens, and nobody else's", async () => {
    await allow(ben.id, "bens");
    await trade("bens", "bens");

    await rotate("first-refresh", "second", after(2 * HOUR));

    expect(await oauthStore.findCode("code")).toBeNull();
    expect(await oauthStore.findCode("bens")).not.toBeNull();
    expect(await tokenHashes()).toEqual([
      "bens-access",
      "bens-refresh",
      "first-refresh",
      "second-access",
      "second-refresh",
    ]);
  });

  it("lets one through when 10 arrive at once", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        rotate("first-refresh", `try${i}`, after(HOUR / 2)),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("takes turns with a disconnect, and leaves no tokens behind", async () => {
    // Whichever goes first, neither throws and nothing outlives the
    // connection. Each round disconnects a little later than the last, so
    // some land in the middle of the rotation.
    for (let round = 0; round < 40; round++) {
      const { id } = await allow(ben.id, `code${round}`);
      await trade(`code${round}`, `old${round}`);
      const token = await oauthStore.findToken(`old${round}-refresh`);

      const [, disconnected] = await Promise.all([
        oauthStore.rotateRefreshToken({
          id: token!.id,
          connectionId: id,
          userId: ben.id,
          ...pair(`new${round}`, NOW),
        }),
        setTimeout(round / 4).then(() => oauthStore.disconnect(id, ben.id)),
      ]);

      expect(disconnected).toBe(true);
      expect(
        await prisma.oAuthToken.count({ where: { connectionId: id } }),
      ).toBe(0);
    }
  });
});

describe("disconnect", () => {
  it("deletes only a connection the user owns, with its code and tokens", async () => {
    const { id } = await allow(ben.id, "bens");
    await trade("bens", "bens");

    expect(await oauthStore.disconnect(id, ana.id)).toBe(false);
    expect(await oauthStore.findToken("bens-access")).not.toBeNull();

    expect(await oauthStore.disconnect(id, ben.id)).toBe(true);
    expect(await oauthStore.findCode("bens")).toBeNull();
    expect(await tokenHashes()).toEqual([]);
    expect(await oauthStore.disconnect(id, ben.id)).toBe(false);
  });

  it("happens to every connection when the user is deleted", async () => {
    await allow(ben.id, "bens");
    await trade("bens", "bens");
    await prisma.user.delete({ where: { id: ben.id } });

    expect(await prisma.oAuthConnection.count()).toBe(0);
    expect(await prisma.oAuthCode.count()).toBe(0);
    expect(await prisma.oAuthToken.count()).toBe(0);
  });
});

describe("recordUse", () => {
  it("records a use only on a connection the user owns", async () => {
    const { id } = await allow(ben.id, "bens");
    await trade("bens", "bens");
    const lastUsed = async () =>
      (await oauthStore.findToken("bens-access"))?.connection.lastUsedAt;

    await oauthStore.recordUse(id, ana.id, NOW);
    expect(await lastUsed()).toBeNull();

    await oauthStore.recordUse(id, ben.id, NOW);
    expect(await lastUsed()).toEqual(NOW);
    expect((await oauthStore.list(ben.id, NOW))[0].lastUsedAt).toEqual(NOW);
  });

  it("records nothing, and doesn't throw, for one disconnected since", async () => {
    const { id } = await allow(ben.id, "bens");
    await oauthStore.disconnect(id, ben.id);
    await expect(
      oauthStore.recordUse(id, ben.id, NOW),
    ).resolves.toBeUndefined();
  });
});
