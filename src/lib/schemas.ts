/**
 * The shape of every Route Handler's request body (see docs/adr/0014).
 *
 * Each field carries its own message, written for the person who will see
 * it in the UI, so `parseBody` can show the first one as it is.
 *
 * `z.object` drops keys it doesn't list, so a body can't set `userId`,
 * `id` on create, or anything else the handler didn't ask for.
 *
 * No `.default()` anywhere: snippet PATCH reuses these fields as optional,
 * and a default would quietly fill in fields the request left out.
 *
 * Every string is built on `text`, which refuses what Postgres can't store.
 */

import { z } from "zod";
import {
  FOLDER_NAME_MAX,
  LANGUAGES,
  SEARCH_QUERY_MAX,
  SNIPPET_LIMITS,
  TOKEN_NAME_MAX,
} from "@/lib/field-limits";
import { uniqueTags } from "@/lib/tags";

const n = (value: number) => value.toLocaleString("en-US");

/**
 * A string the database can store. `what` names the field, like "The title".
 *
 * Two kinds of text pass a plain `z.string()` and then fail on the way into
 * Postgres, which the handlers' catch-all used to answer with a 500. Each is
 * refused here with its own message instead (`unstorable-text.db.test.ts`):
 *
 * - The null character (`\u0000`, the character with code zero). Postgres
 *   can't keep one in a text value, and refuses it in a lookup by id too
 *   (docs/adr/0084). It's invisible, so the message says what to look for.
 * - A lone surrogate. JavaScript stores an emoji like 😀 as two halves,
 *   called surrogates, that only mean something together. JSON can carry one
 *   half alone, like `"\ud800"`, and Prisma's client throws on it before the
 *   query is sent. `isWellFormed()` is false for a string with one. Ryan
 *   chose refusing it over replacing it with � on 2026-11-30 (ROADMAP.md).
 *
 * These run before `.trim()` and the length checks, so their message is the
 * one that shows when there's more than one problem: they're the ones a
 * person can't see for themselves.
 */
function text(typeError: string, what: string) {
  return z
    .string({ error: typeError })
    .refine((value) => !value.includes("\u0000"), {
      error: `${what} has an invisible null character (\\u0000) in it. Take it out and try again.`,
    })
    .refine((value) => value.isWellFormed(), {
      error: `${what} has a broken character in it, half of an emoji or symbol. Take it out and try again.`,
    });
}

/** A trimmed, non-empty string up to `max` characters, one message for any failure. */
function requiredText(max: number, message: string, what: string) {
  return text(message, what)
    .trim()
    .min(1, { error: message })
    .max(max, { error: message });
}

function body<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.object(shape, { error: "Expected a JSON object." });
}

const id = text("The request needs an id.", "That id").min(1, {
  error: "The request needs an id.",
});

/** The same check on its own, for `getSnippet`, whose id doesn't come in a body. */
export const idSchema = id;

const language = z.enum(LANGUAGES, { error: "Pick a language from the list." });

const snippetFields = {
  title: requiredText(
    SNIPPET_LIMITS.title,
    `A title is required, up to ${n(SNIPPET_LIMITS.title)} characters.`,
    "The title",
  ),
  // Not trimmed: leading whitespace is indentation.
  code: text("A snippet can't be empty.", "The code")
    .min(1, { error: "A snippet can't be empty." })
    .max(SNIPPET_LIMITS.code, {
      error: `That snippet is too long. The limit is ${n(SNIPPET_LIMITS.code)} characters.`,
    }),
  language,
  description: text("A description has to be text.", "The description")
    .max(SNIPPET_LIMITS.description, {
      error: `Descriptions max out at ${n(SNIPPET_LIMITS.description)} characters.`,
    })
    .nullish(),
  tags: z
    .array(
      requiredText(
        SNIPPET_LIMITS.tagLength,
        `Tags can be up to ${n(SNIPPET_LIMITS.tagLength)} characters each.`,
        "A tag",
      ),
      { error: "Tags have to be a list." },
    )
    // Repeats go before the count, so `react, react` saves one `react` and
    // a repeat never counts toward the limit.
    .transform(uniqueTags)
    .refine((tags) => tags.length <= SNIPPET_LIMITS.tags, {
      error: `That's more than ${n(SNIPPET_LIMITS.tags)} tags.`,
    }),
  // null or missing means Unorganized. Ownership is checked in the handler.
  folderId: text("That isn't a folder id.", "That folder id")
    .min(1, { error: "That isn't a folder id." })
    .nullish(),
};

export const createSnippetSchema = body({
  ...snippetFields,
  tags: snippetFields.tags.optional(),
});

/**
 * Partial update: a field the request leaves out stays as it is. `archived`
 * is here and not on create: a snippet starts in the library, and archiving
 * is a change to one that exists (docs/adr/0056).
 */
export const updateSnippetSchema = createSnippetSchema.partial().extend({
  id,
  archived: z
    .boolean({ error: "Archived has to be true or false." })
    .optional(),
  // Restores a snippet from Recently deleted. Only false: DELETE is how a
  // snippet gets there (docs/adr/0067).
  deleted: z
    .literal(false, {
      error: "To delete a snippet, send DELETE. deleted: false restores one.",
    })
    .optional(),
});

/** Any DELETE: the body is just the record's id. */
export const deleteByIdSchema = body({ id });

/**
 * Deleting a snippet moves it to Recently deleted. `forever: true` purges
 * one that's already there (docs/adr/0067).
 */
export const deleteSnippetSchema = body({
  id,
  forever: z.boolean({ error: "Forever has to be true or false." }).optional(),
});

const folderName = requiredText(
  FOLDER_NAME_MAX,
  `A folder name is required, up to ${n(FOLDER_NAME_MAX)} characters.`,
  "The folder name",
);

export const createFolderSchema = body({ name: folderName });

export const renameFolderSchema = body({ id, name: folderName });

// Empty code and empty queries are allowed through; the handlers answer
// them without calling Claude.
export const describeSchema = body({
  code: text("A snippet has to be text.", "The code").max(SNIPPET_LIMITS.code, {
    error: `That snippet is too long to describe. The limit is ${n(SNIPPET_LIMITS.code)} characters.`,
  }),
  language,
});

export const searchSchema = body({
  query: text("A search has to be text.", "The search").max(SEARCH_QUERY_MAX, {
    error: `That search is too long. The limit is ${n(SEARCH_QUERY_MAX)} characters.`,
  }),
});

export const createTokenSchema = body({
  name: requiredText(
    TOKEN_NAME_MAX,
    `Give the token a name, up to ${n(TOKEN_NAME_MAX)} characters.`,
    "The token name",
  ),
  // Required, so nothing is guessed about what a token may do. The one person
  // who sees the message has the Connect page open from before it had the
  // checkbox, and refreshing fixes that (docs/adr/0102).
  save: z.boolean({
    error:
      "Snippr needs to know if this token can save. Refresh the page and try again.",
  }),
});
