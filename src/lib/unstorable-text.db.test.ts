import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { snippetStore } from "@/lib/library-store";
import { createSnippet, getSnippet } from "@/lib/snippets";

// Why the schemas refuse the null character (`\u0000`) and lone surrogates,
// and proof that they do. Before `schemas.ts` checked for them, each one
// passed the input checks, the database layer threw, and the handler's
// catch-all answered 500.
//
// - Postgres can't keep a null character in a text value: a write or a
//   lookup that carries one throws "invalid byte sequence for encoding
//   UTF8: 0x00" (error 22021, docs/adr/0084).
// - A lone surrogate, half of an emoji like 😀 sent on its own, never
//   reaches Postgres: Prisma's client throws `InvalidArg` while it encodes
//   the query (ROADMAP.md, 1.6.1).

let userId: string;

beforeEach(async () => {
  await prisma.user.deleteMany();
  ({ id: userId } = await prisma.user.create({
    data: { name: "nul", email: "nul@example.com" },
  }));
});

afterAll(async () => {
  await prisma.$disconnect();
});

const snippet = (fields: { title?: string; tags?: string[] }) =>
  prisma.snippet.create({
    data: {
      userId,
      title: "Fine",
      code: "x",
      language: "typescript",
      tags: [],
      ...fields,
    },
  });

describe("Postgres and the null character", () => {
  it("refuses one in a text column", async () => {
    await expect(snippet({ title: "abc\u0000" })).rejects.toThrow(
      /invalid byte sequence for encoding \\?"UTF8\\?": 0x00/,
    );
  });

  it("refuses one in a text array", async () => {
    await expect(snippet({ tags: ["a\u0000b"] })).rejects.toThrow(/0x00/);
  });

  it("refuses one in a lookup by id, not just in a write", async () => {
    await expect(
      prisma.snippet.findFirst({ where: { id: "abc\u0000", userId } }),
    ).rejects.toThrow(/0x00/);
  });
});

describe("Prisma and a lone surrogate", () => {
  it("refuses one in a write", async () => {
    await expect(snippet({ title: "a\ud83db" })).rejects.toThrow();
  });

  it("refuses one in a lookup by id", async () => {
    await expect(
      prisma.snippet.findFirst({ where: { id: "a\ud83d", userId } }),
    ).rejects.toThrow();
  });

  it("stores a whole emoji", async () => {
    await expect(
      snippet({ title: "Party \ud83d\ude00" }),
    ).resolves.toMatchObject({ title: "Party 😀" });
  });
});

describe("the handlers on the Prisma store", () => {
  const user = () => ({ id: userId, isGuest: false });

  it("answer a create with one with a 400, and store nothing", async () => {
    const res = await createSnippet(
      snippetStore,
      user(),
      new Request("http://localhost/api/snippets", {
        method: "POST",
        body: JSON.stringify({
          title: "abc\u0000",
          code: "x",
          language: "typescript",
        }),
      }),
    );

    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/null character/);
    expect(await prisma.snippet.count()).toBe(0);
  });

  it("answer a lookup with one with a 400", async () => {
    const res = await getSnippet(snippetStore, user(), "abc\u0000");
    expect(res.status).toBe(400);
  });

  it("answer a create with half an emoji with a 400, and store nothing", async () => {
    // Written by hand: JSON.stringify would escape the half the same way,
    // but this is the request a hand-made client sends.
    const res = await createSnippet(
      snippetStore,
      user(),
      new Request("http://localhost/api/snippets", {
        method: "POST",
        body: '{"title":"a\\ud83db","code":"x","language":"typescript"}',
      }),
    );

    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/broken character/);
    expect(await prisma.snippet.count()).toBe(0);
  });

  it("answer a lookup with half an emoji with a 400", async () => {
    const res = await getSnippet(snippetStore, user(), "a\ud83d");
    expect(res.status).toBe(400);
  });
});
