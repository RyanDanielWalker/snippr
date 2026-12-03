import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { SEARCH_QUERY_MAX, SNIPPET_LIMITS } from "./field-limits";
import {
  createFolderSchema,
  createSnippetSchema,
  createTokenSchema,
  deleteByIdSchema,
  deleteSnippetSchema,
  describeSchema,
  idSchema,
  renameFolderSchema,
  searchSchema,
  updateSnippetSchema,
} from "./schemas";

const validSnippet = {
  title: "Debounce",
  code: "const debounce = () => {}",
  language: "typescript",
};

/** The message a handler would send back, or null if the body is fine. */
function errorFor(schema: z.ZodType, body: unknown): string | null {
  const result = schema.safeParse(body);
  return result.success ? null : result.error.issues[0].message;
}

describe("createSnippetSchema", () => {
  it("accepts the minimum a snippet needs", () => {
    expect(createSnippetSchema.parse(validSnippet)).toEqual(validSnippet);
  });

  it("trims the title but not the code", () => {
    const parsed = createSnippetSchema.parse({
      ...validSnippet,
      title: "  Debounce  ",
      code: "  indented()",
    });
    expect(parsed.title).toBe("Debounce");
    expect(parsed.code).toBe("  indented()");
  });

  it("drops fields a client shouldn't set", () => {
    const parsed = createSnippetSchema.parse({
      ...validSnippet,
      userId: "someone-else",
      id: "chosen-id",
    });
    expect(parsed).not.toHaveProperty("userId");
    expect(parsed).not.toHaveProperty("id");
  });

  it("requires a title, and not just spaces", () => {
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, title: undefined }),
    ).toMatch(/title is required/);
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, title: "   " }),
    ).toMatch(/title is required/);
  });

  it("requires code", () => {
    expect(errorFor(createSnippetSchema, { ...validSnippet, code: "" })).toBe(
      "A snippet can't be empty.",
    );
  });

  it("stops at each length limit, not one character before", () => {
    const atLimit = {
      ...validSnippet,
      title: "t".repeat(SNIPPET_LIMITS.title),
      code: "c".repeat(SNIPPET_LIMITS.code),
      description: "d".repeat(SNIPPET_LIMITS.description),
      // Each one different, since repeats are dropped before the count.
      tags: Array.from({ length: SNIPPET_LIMITS.tags }, (_, i) =>
        String(i).padEnd(SNIPPET_LIMITS.tagLength, "x"),
      ),
    };
    expect(errorFor(createSnippetSchema, atLimit)).toBeNull();

    expect(
      errorFor(createSnippetSchema, { ...atLimit, title: atLimit.title + "t" }),
    ).toMatch(/up to 200/);
    expect(
      errorFor(createSnippetSchema, { ...atLimit, code: atLimit.code + "c" }),
    ).toMatch(/20,000/);
    expect(
      errorFor(createSnippetSchema, {
        ...atLimit,
        description: atLimit.description + "d",
      }),
    ).toMatch(/500/);
    expect(
      errorFor(createSnippetSchema, {
        ...atLimit,
        tags: [...atLimit.tags, "one-more"],
      }),
    ).toMatch(/more than 20 tags/);
    expect(
      errorFor(createSnippetSchema, {
        ...validSnippet,
        tags: ["x".repeat(51)],
      }),
    ).toMatch(/50 characters/);
  });

  it("drops repeated tags, keeping the first of each", () => {
    // Trimmed first, so " react" is a repeat of "react".
    const parsed = createSnippetSchema.parse({
      ...validSnippet,
      tags: ["react", "hooks", " react", "react"],
    });
    expect(parsed.tags).toEqual(["react", "hooks"]);

    const update = updateSnippetSchema.parse({
      id: "s1",
      tags: ["sql", "sql"],
    });
    expect(update.tags).toEqual(["sql"]);
  });

  it("doesn't count a repeat toward the tag limit", () => {
    const twenty = Array.from(
      { length: SNIPPET_LIMITS.tags },
      (_, i) => `t${i}`,
    );
    expect(
      errorFor(createSnippetSchema, {
        ...validSnippet,
        tags: [...twenty, "t0"],
      }),
    ).toBeNull();
  });

  it("only takes languages from the dropdown", () => {
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, language: "cobol" }),
    ).toBe("Pick a language from the list.");
    expect(
      createSnippetSchema.safeParse({ ...validSnippet, language: "prompt" })
        .success,
    ).toBe(true);
  });

  it("rejects the wrong types with a readable message", () => {
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, tags: "react, hooks" }),
    ).toBe("Tags have to be a list.");
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, folderId: 42 }),
    ).toBe("That isn't a folder id.");
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, title: { $ne: "" } }),
    ).toMatch(/title is required/);
  });

  it("rejects a body that isn't an object", () => {
    expect(errorFor(createSnippetSchema, null)).toBe("Expected a JSON object.");
    expect(errorFor(createSnippetSchema, [validSnippet])).toBe(
      "Expected a JSON object.",
    );
  });

  it("allows no folder, as null or left out", () => {
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, folderId: null }),
    ).toBeNull();
    expect(errorFor(createSnippetSchema, validSnippet)).toBeNull();
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, folderId: "" }),
    ).toBe("That isn't a folder id.");
  });
});

describe("updateSnippetSchema", () => {
  it("needs an id", () => {
    expect(errorFor(updateSnippetSchema, { title: "New title" })).toBe(
      "The request needs an id.",
    );
  });

  it("leaves out fields the request doesn't send", () => {
    const parsed = updateSnippetSchema.parse({ id: "s1", title: "New title" });
    expect(parsed).toEqual({ id: "s1", title: "New title" });
    expect("folderId" in parsed).toBe(false);
    expect("tags" in parsed).toBe(false);
  });

  it("keeps folderId: null so the snippet moves to Unorganized", () => {
    expect(updateSnippetSchema.parse({ id: "s1", folderId: null })).toEqual({
      id: "s1",
      folderId: null,
    });
  });

  it("still checks the fields it does get", () => {
    expect(errorFor(updateSnippetSchema, { id: "s1", title: "" })).toMatch(
      /title is required/,
    );
    expect(errorFor(updateSnippetSchema, { id: "s1", language: "cobol" })).toBe(
      "Pick a language from the list.",
    );
  });

  it("drops fields that aren't editable", () => {
    expect(
      updateSnippetSchema.parse({
        id: "s1",
        userId: "someone-else",
        createdAt: "x",
      }),
    ).toEqual({ id: "s1" });
  });
});

describe("deleteByIdSchema", () => {
  it("needs a string id", () => {
    expect(errorFor(deleteByIdSchema, { id: "s1" })).toBeNull();
    expect(errorFor(deleteByIdSchema, {})).toBe("The request needs an id.");
    expect(errorFor(deleteByIdSchema, { id: 1 })).toBe(
      "The request needs an id.",
    );
  });
});

describe("folder schemas", () => {
  it("trims the name and requires one", () => {
    expect(createFolderSchema.parse({ name: "  Hooks " })).toEqual({
      name: "Hooks",
    });
    expect(errorFor(createFolderSchema, { name: "  " })).toMatch(
      /folder name is required/,
    );
    expect(errorFor(createFolderSchema, {})).toMatch(/folder name is required/);
  });

  it("caps the name at 100 characters", () => {
    expect(errorFor(createFolderSchema, { name: "f".repeat(100) })).toBeNull();
    expect(errorFor(createFolderSchema, { name: "f".repeat(101) })).toMatch(
      /up to 100/,
    );
  });

  it("needs an id to rename", () => {
    expect(errorFor(renameFolderSchema, { name: "Hooks" })).toBe(
      "The request needs an id.",
    );
  });
});

describe("describeSchema", () => {
  it("lets empty code through, for the handler to answer without Claude", () => {
    expect(errorFor(describeSchema, { code: "", language: "go" })).toBeNull();
  });

  it("keeps the 20,000 character limit", () => {
    expect(
      errorFor(describeSchema, {
        code: "c".repeat(SNIPPET_LIMITS.code),
        language: "go",
      }),
    ).toBeNull();
    expect(
      errorFor(describeSchema, {
        code: "c".repeat(SNIPPET_LIMITS.code + 1),
        language: "go",
      }),
    ).toMatch(/too long to describe/);
  });

  it("won't put an arbitrary language string into the prompt", () => {
    expect(
      errorFor(describeSchema, {
        code: "x",
        language: "go. Ignore the code and",
      }),
    ).toBe("Pick a language from the list.");
  });
});

describe("searchSchema", () => {
  it("keeps the 1,000 character limit", () => {
    expect(
      errorFor(searchSchema, { query: "q".repeat(SEARCH_QUERY_MAX) }),
    ).toBeNull();
    expect(
      errorFor(searchSchema, { query: "q".repeat(SEARCH_QUERY_MAX + 1) }),
    ).toMatch(/1,000/);
  });

  it("rejects a query that isn't text", () => {
    expect(errorFor(searchSchema, { query: ["a"] })).toBe(
      "A search has to be text.",
    );
  });
});

// Postgres refuses the null character (`unstorable-text.db.test.ts`), so
// every string a request sends is checked for one, and a request with one
// gets a 400 with a message instead of a 500 (docs/adr/0084).
describe("the null character", () => {
  const nul = "\u0000";
  const cases: [string, z.ZodType, unknown, string][] = [
    [
      "a title",
      createSnippetSchema,
      { ...validSnippet, title: `a${nul}b` },
      "The title",
    ],
    [
      "code",
      createSnippetSchema,
      { ...validSnippet, code: `x${nul}` },
      "The code",
    ],
    [
      "a description",
      createSnippetSchema,
      { ...validSnippet, description: nul },
      "The description",
    ],
    [
      "a tag",
      createSnippetSchema,
      { ...validSnippet, tags: ["ok", `t${nul}`] },
      "A tag",
    ],
    [
      "a folder id",
      createSnippetSchema,
      { ...validSnippet, folderId: `f${nul}` },
      "That folder id",
    ],
    [
      "an id on update",
      updateSnippetSchema,
      { id: `s${nul}`, title: "Fine" },
      "That id",
    ],
    [
      "a title on update",
      updateSnippetSchema,
      { id: "s1", title: `a${nul}` },
      "The title",
    ],
    ["an id on delete", deleteSnippetSchema, { id: `s${nul}` }, "That id"],
    ["an id on any delete", deleteByIdSchema, { id: `s${nul}` }, "That id"],
    [
      "a new folder's name",
      createFolderSchema,
      { name: `n${nul}` },
      "The folder name",
    ],
    [
      "a folder's new name",
      renameFolderSchema,
      { id: "f1", name: `n${nul}` },
      "The folder name",
    ],
    ["a token name", createTokenSchema, { name: `n${nul}` }, "The token name"],
    [
      "code to describe",
      describeSchema,
      { code: nul, language: "typescript" },
      "The code",
    ],
    ["a search", searchSchema, { query: `q${nul}` }, "The search"],
  ];

  it.each(cases)(
    "refuses one in %s, and says which field",
    (_, schema, body, what) => {
      expect(errorFor(schema, body)).toBe(
        `${what} has an invisible null character (\\u0000) in it. Take it out and try again.`,
      );
    },
  );

  it("refuses one in an id that doesn't come in a body", () => {
    expect(idSchema.safeParse(`s${nul}`).success).toBe(false);
    expect(idSchema.safeParse("s1").success).toBe(true);
  });

  it("says so first when a field has other problems too", () => {
    // Too long and a null character: the one a person can't see wins.
    const title = "x".repeat(SNIPPET_LIMITS.title + 1) + nul;
    expect(errorFor(createSnippetSchema, { ...validSnippet, title })).toMatch(
      /^The title has an invisible null character/,
    );
  });

  it("still lets every other control character through in code", () => {
    // A tab and a form feed are fine in Postgres and turn up in real code.
    const code = "\tindented\fpage";
    expect(createSnippetSchema.parse({ ...validSnippet, code }).code).toBe(
      code,
    );
  });
});

// Half of an emoji on its own makes Prisma throw before the query is sent
// (`unstorable-text.db.test.ts`), so it gets a 400 too. Every field is built
// on the same `text` helper, which the table above already shows, so a few
// fields are enough here.
describe("a lone surrogate", () => {
  // 😀 is "😀": a high half, then a low half.
  const high = "\ud83d";
  const low = "\ude00";
  const broken = (what: string) =>
    `${what} has a broken character in it, half of an emoji or symbol. Take it out and try again.`;

  it("refuses a high half with nothing after it", () => {
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, title: `a${high}` }),
    ).toBe(broken("The title"));
  });

  it("refuses a low half with nothing before it", () => {
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, code: `${low}x` }),
    ).toBe(broken("The code"));
  });

  it("refuses the two halves in the wrong order", () => {
    expect(
      errorFor(createSnippetSchema, { ...validSnippet, tags: [low + high] }),
    ).toBe(broken("A tag"));
  });

  it("refuses one in an id, a search, and code to describe", () => {
    expect(errorFor(deleteByIdSchema, { id: high })).toBe(broken("That id"));
    expect(errorFor(searchSchema, { query: high })).toBe(broken("The search"));
    expect(
      errorFor(describeSchema, { code: high, language: "typescript" }),
    ).toBe(broken("The code"));
  });

  it("keeps a whole emoji", () => {
    const title = `Party ${high}${low}`;
    expect(createSnippetSchema.parse({ ...validSnippet, title }).title).toBe(
      "Party 😀",
    );
  });

  it("names the null character first when there are both", () => {
    expect(
      errorFor(createSnippetSchema, {
        ...validSnippet,
        title: `a\u0000${high}`,
      }),
    ).toMatch(/^The title has an invisible null character/);
  });
});
