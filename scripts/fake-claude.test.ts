import type { AddressInfo } from "node:net";
import type { Snippet } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { askClaude } from "@/lib/ai";
import {
  describePrompt,
  looksLikeDescription,
  savedPromptMessage,
} from "@/lib/ai-describe";
import { pickWithClaude, searchPrompt } from "@/lib/ai-search";
import { FAKE_DESCRIPTION as SPEC_DESCRIPTION } from "../e2e/fake-claude";
import base from "../playwright.config";
import images from "../playwright.images.config";
import {
  createFakeClaude,
  DEFAULT_PORT,
  FAKE_DESCRIPTION,
  matchingLines,
  respond,
  searchQuery,
} from "./fake-claude.mjs";

// The fake Anthropic API the end-to-end tests run against (ADR 0090). Every
// prompt here comes from the app's own prompt builders, so if one of them
// changes in a way the fake no longer recognizes, these tests fail before
// the end-to-end ones do.

function snippet(title: string, extra: Partial<Snippet> = {}): Snippet {
  const at = new Date("2026-12-05T12:00:00.000Z");
  return {
    id: title.toLowerCase().replace(/\s+/g, "-"),
    title,
    code: "",
    language: "typescript",
    tags: [],
    description: null,
    userId: "user-me",
    folderId: null,
    archivedAt: null,
    deletedAt: null,
    createdAt: at,
    updatedAt: at,
    ...extra,
  };
}

const library = [
  snippet("Debounce", { tags: ["timing"] }),
  snippet("Retry with backoff", { description: "Retries a failed request." }),
  snippet("Throttle", { language: "javascript", tags: ["timing"] }),
];

/** Sends one request body to `respond` the way the SDK would. */
function ask(prompt: string) {
  return respond(
    "POST",
    "/v1/messages",
    JSON.stringify({
      model: "claude-haiku-5-5",
      max_tokens: 100,
      messages: [{ role: "user", content: prompt }],
    }),
  );
}

/** The text of a 200 reply from `respond`. */
function textOf(reply: ReturnType<typeof respond>): string {
  const body = reply.body as { content: { text: string }[] };
  return body.content[0].text;
}

describe("searchQuery", () => {
  it("reads the query from a real search prompt", () => {
    expect(searchQuery(searchPrompt("wait for a pause", library))).toBe(
      "wait for a pause",
    );
  });

  it("keeps quotes inside the query", () => {
    expect(searchQuery(searchPrompt('the "fast" one', library))).toBe(
      'the "fast" one',
    );
  });

  it("is null for a prompt without the line", () => {
    expect(searchQuery("Hello")).toBeNull();
  });
});

describe("matchingLines", () => {
  it("finds a snippet by a word in its title, ignoring case", () => {
    expect(
      matchingLines(searchPrompt("DEBOUNCE", library), "DEBOUNCE"),
    ).toEqual([0]);
  });

  it("needs every word, wherever each one is on the line", () => {
    const prompt = searchPrompt("timing javascript", library);
    expect(matchingLines(prompt, "timing javascript")).toEqual([2]);
    expect(matchingLines(prompt, "timing")).toEqual([0, 2]);
  });

  it("reads descriptions too", () => {
    const prompt = searchPrompt("failed request", library);
    expect(matchingLines(prompt, "failed request")).toEqual([1]);
  });

  it("finds nothing when no line has every word", () => {
    const prompt = searchPrompt("debounce backoff", library);
    expect(matchingLines(prompt, "debounce backoff")).toEqual([]);
  });
});

describe("respond", () => {
  it("answers a search prompt with the matching numbers as JSON", () => {
    const reply = ask(searchPrompt("debounce", library));
    expect(reply.status).toBe(200);
    expect(textOf(reply)).toBe("[0]");
  });

  it("answers a code describe prompt with the fixed sentence", () => {
    const reply = ask(describePrompt("const x = 1;", "typescript"));
    expect(reply.status).toBe(200);
    expect(textOf(reply)).toBe(FAKE_DESCRIPTION);
  });

  it("answers a saved prompt with a reply that passes looksLikeDescription", () => {
    const reply = ask(savedPromptMessage("Summarize this thread."));
    expect(reply.status).toBe(200);
    const body = reply.body as { stop_reason: string };
    expect(
      looksLikeDescription({
        text: textOf(reply),
        stopReason: body.stop_reason,
      }),
    ).toBe(true);
  });

  it("treats code that holds a query line as code to describe", () => {
    const code = 'console.log(`\nUser query: "x"\n[0] x`);';
    expect(textOf(ask(describePrompt(code, "javascript")))).toBe(
      FAKE_DESCRIPTION,
    );
  });

  it("reads a message sent as a list of text blocks", () => {
    const reply = respond(
      "POST",
      "/v1/messages",
      JSON.stringify({
        messages: [
          {
            role: "user",
            content: [{ type: "text", text: describePrompt("x", "python") }],
          },
        ],
      }),
    );
    expect(textOf(reply)).toBe(FAKE_DESCRIPTION);
  });

  it("fails loudly on a prompt it doesn't know", () => {
    const reply = ask("Write me a poem.");
    expect(reply.status).toBe(500);
    expect(reply.body).toMatchObject({
      type: "error",
      error: { type: "api_error" },
    });
  });

  it("turns down a body that isn't JSON, or has no message", () => {
    expect(respond("POST", "/v1/messages", "not json").status).toBe(400);
    expect(respond("POST", "/v1/messages", "{}").status).toBe(400);
  });

  it("answers only POST /v1/messages", () => {
    expect(respond("GET", "/v1/messages", "").status).toBe(404);
    expect(respond("POST", "/v1/complete", "{}").status).toBe(404);
  });

  it("ignores a query string on the path", () => {
    const reply = respond(
      "POST",
      "/v1/messages?beta=true",
      JSON.stringify({
        messages: [{ role: "user", content: describePrompt("x", "go") }],
      }),
    );
    expect(reply.status).toBe(200);
  });
});

// The fake on a real port, reached through src/lib/ai.ts and the Anthropic
// SDK, the way the end-to-end build reaches it. This is what proves the SDK
// accepts the fake's replies and honours ANTHROPIC_BASE_URL.
describe("through the real client", () => {
  const server = createFakeClaude();

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    // ai.ts builds its client on first use, so these are read then.
    vi.stubEnv("ANTHROPIC_BASE_URL", `http://localhost:${port}`);
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-fake-unit-test");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await new Promise((resolve) => server.close(resolve));
  });

  it("describes code", async () => {
    await expect(
      askClaude(describePrompt("const x = 1;", "typescript"), 100),
    ).resolves.toEqual({ text: FAKE_DESCRIPTION, stopReason: "end_turn" });
  });

  it("picks snippets for a search, as the search route does", async () => {
    const picked = await pickWithClaude("timing", library, askClaude);
    expect(picked.map((s) => s.title)).toEqual(["Debounce", "Throttle"]);
  });

  it("throws the SDK's error, with the status, for a prompt it doesn't know", async () => {
    await expect(askClaude("Write me a poem.", 100)).rejects.toMatchObject({
      status: 500,
    });
  });
});

// Which runs get the fake. A mistake here fails quietly: the tests would
// reach the real Claude and spend money, or the README's screenshot would
// show the fake's answer.
describe("the Playwright configs", () => {
  it("start the fake and point the tests' app at it", () => {
    const servers = base.webServer;
    expect(Array.isArray(servers)).toBe(true);
    if (!Array.isArray(servers)) return;
    expect(servers[0]).toMatchObject({
      command: `node scripts/fake-claude.mjs ${DEFAULT_PORT}`,
      port: DEFAULT_PORT,
    });
    expect(servers[1].env).toMatchObject({
      ANTHROPIC_BASE_URL: `http://localhost:${DEFAULT_PORT}`,
      ANTHROPIC_API_KEY: expect.stringContaining("fake"),
    });
  });

  it("give the specs the fake's own description", () => {
    // e2e/fake-claude.ts holds a copy, since a spec can't import this file.
    expect(SPEC_DESCRIPTION).toBe(FAKE_DESCRIPTION);
  });

  it("leave readme-images on the real Claude", () => {
    const server = images.webServer;
    expect(Array.isArray(server)).toBe(false);
    if (!server || Array.isArray(server)) return;
    expect(server.command).not.toContain("fake-claude");
    expect(server.env).not.toHaveProperty("ANTHROPIC_BASE_URL");
    expect(server.env).not.toHaveProperty("ANTHROPIC_API_KEY");
  });
});
