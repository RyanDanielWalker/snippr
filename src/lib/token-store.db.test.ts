import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { tokenStore } from "@/lib/token-store";
import { TOKEN_CAP, createToken } from "@/lib/api-tokens";

// The token store against a real Postgres (`npm run test:db`,
// docs/adr/0020). Two users each get a token; every read and write checks
// it only touches its own user's rows.

let ana: { id: string };
let ben: { id: string };

beforeEach(async () => {
  // Deleting users cascades to their tokens.
  await prisma.user.deleteMany();
  ana = await prisma.user.create({ data: { email: "ana@example.com" } });
  ben = await prisma.user.create({ data: { email: "ben@example.com" } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("tokenStore", () => {
  it("lists only the user's tokens, oldest first, without the hash", async () => {
    await prisma.apiToken.create({
      data: {
        userId: ana.id,
        name: "Older",
        tokenHash: "a1",
        createdAt: new Date(Date.UTC(2026, 0, 1)),
      },
    });
    await prisma.apiToken.create({
      data: {
        userId: ana.id,
        name: "Newer",
        tokenHash: "a2",
        scope: "snippets:read",
        createdAt: new Date(Date.UTC(2026, 0, 2)),
      },
    });
    await tokenStore.create({
      userId: ben.id,
      name: "Ben's",
      tokenHash: "b",
      scope: "snippets",
    });

    const tokens = await tokenStore.list(ana.id);
    expect(tokens.map((t) => t.name)).toEqual(["Older", "Newer"]);
    // What the Connect page's rows say each one may do (docs/adr/0102).
    expect(tokens.map((t) => t.scope)).toEqual(["snippets", "snippets:read"]);
    expect(Object.keys(tokens[0]).sort()).toEqual([
      "createdAt",
      "id",
      "lastUsedAt",
      "name",
      "scope",
    ]);
  });

  it("counts only the user's tokens", async () => {
    await tokenStore.create({
      userId: ana.id,
      name: "One",
      tokenHash: "a",
      scope: "snippets",
    });
    await tokenStore.create({
      userId: ben.id,
      name: "Two",
      tokenHash: "b1",
      scope: "snippets",
    });
    await tokenStore.create({
      userId: ben.id,
      name: "Three",
      tokenHash: "b2",
      scope: "snippets",
    });

    expect(await tokenStore.count(ana.id)).toBe(1);
    expect(await tokenStore.count(ben.id)).toBe(2);
  });

  it("creates a token without returning its hash", async () => {
    const created = await tokenStore.create({
      userId: ana.id,
      name: "Laptop",
      tokenHash: "a",
      scope: "snippets",
    });
    expect(created).not.toHaveProperty("tokenHash");
  });

  it("deletes only a token the user owns", async () => {
    const bens = await tokenStore.create({
      userId: ben.id,
      name: "Ben's",
      tokenHash: "b",
      scope: "snippets",
    });

    expect(await tokenStore.delete(bens.id, ana.id)).toBe(false);
    expect(await tokenStore.count(ben.id)).toBe(1);

    expect(await tokenStore.delete(bens.id, ben.id)).toBe(true);
    expect(await tokenStore.count(ben.id)).toBe(0);
  });

  it("finds a token's owner by hash, with the token's id and dates, or null", async () => {
    const bens = await tokenStore.create({
      userId: ben.id,
      name: "Ben's",
      tokenHash: "b",
      scope: "snippets",
    });
    expect(bens.lastUsedAt).toBeNull();

    expect(await tokenStore.findUser("b")).toEqual({
      id: ben.id,
      guestExpiresAt: null,
      token: {
        id: bens.id,
        createdAt: bens.createdAt,
        lastUsedAt: null,
        scope: "snippets",
      },
    });
    expect(await tokenStore.findUser("nope")).toBeNull();
  });

  it("finds the scope a token was stored with", async () => {
    await tokenStore.create({
      userId: ana.id,
      name: "Read-only",
      tokenHash: "read",
      scope: "snippets:read",
    });
    expect((await tokenStore.findUser("read"))?.token.scope).toBe(
      "snippets:read",
    );
  });

  // The migration runs while the old code is still live, and that code's
  // INSERT doesn't name the column. Written as SQL because Prisma fills in
  // the default itself, which would hide a missing one in the database.
  it("gives a token from code that doesn't know the column the default", async () => {
    await prisma.$executeRaw`
      INSERT INTO "ApiToken" ("id", "name", "tokenHash", "userId")
      VALUES ('old-code', 'Old code', 'old', ${ana.id})`;
    expect((await tokenStore.findUser("old"))?.token.scope).toBe("snippets");
  });

  it("records a use only on a token the user owns", async () => {
    const bens = await tokenStore.create({
      userId: ben.id,
      name: "Ben's",
      tokenHash: "b",
      scope: "snippets",
    });
    const at = new Date(Date.UTC(2026, 11, 6, 9, 30));

    // Ana can't stamp Ben's token.
    await tokenStore.recordUse(bens.id, ana.id, at);
    expect((await tokenStore.findUser("b"))?.token.lastUsedAt).toBeNull();

    await tokenStore.recordUse(bens.id, ben.id, at);
    expect((await tokenStore.findUser("b"))?.token.lastUsedAt).toEqual(at);
    expect((await tokenStore.list(ben.id))[0].lastUsedAt).toEqual(at);
  });

  it("records nothing, and doesn't throw, for a token revoked since", async () => {
    const bens = await tokenStore.create({
      userId: ben.id,
      name: "Ben's",
      tokenHash: "b",
      scope: "snippets",
    });
    await tokenStore.delete(bens.id, ben.id);
    await expect(
      tokenStore.recordUse(bens.id, ben.id, new Date()),
    ).resolves.toBeUndefined();
  });

  it("refuses two tokens with the same hash", async () => {
    await tokenStore.create({
      userId: ana.id,
      name: "One",
      tokenHash: "same",
      scope: "snippets",
    });
    await expect(
      tokenStore.create({
        userId: ben.id,
        name: "Two",
        tokenHash: "same",
        scope: "snippets",
      }),
    ).rejects.toThrow();
  });
});

// Like snippets.db.test.ts: fire creates at once and check the cap still
// holds (docs/adr/0025).
describe("createToken on the Prisma store", () => {
  it("stops at the cap when 20 creates arrive at once", async () => {
    await prisma.apiToken.createMany({
      data: Array.from({ length: TOKEN_CAP - 5 }, (_, i) => ({
        userId: ana.id,
        name: `Existing ${i}`,
        tokenHash: `existing-${i}`,
      })),
    });
    const user = { id: ana.id, isGuest: false };

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        createToken(
          tokenStore,
          user,
          new Request("http://localhost/api/tokens", {
            method: "POST",
            body: JSON.stringify({ name: `Parallel ${i}`, save: true }),
          }),
        ),
      ),
    );

    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(5);
    expect(statuses.filter((s) => s === 409)).toHaveLength(15);
    expect(await prisma.apiToken.count({ where: { userId: ana.id } })).toBe(
      TOKEN_CAP,
    );
  });
});
