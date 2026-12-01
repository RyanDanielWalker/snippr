import { describe, expect, it } from "vitest";
import {
  filterCommands,
  matchScore,
  paletteCommands,
  stepIndex,
  viewForSnippet,
  type PaletteCommand,
  type PaletteInput,
} from "./command-palette";
import type { Snippet } from "./library-types";

function snippet(id: string, title: string, extra: Partial<Snippet> = {}) {
  return {
    id,
    title,
    code: "",
    language: "typescript",
    tags: [],
    folderId: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    ...extra,
  } satisfies Snippet;
}

const input: PaletteInput = {
  snippets: [
    snippet("s1", "Debounce", { folderId: "f1", tags: ["timing"] }),
    snippet("s2", "Retry a fetch"),
    snippet("s3", "Old SQL", {
      language: "sql",
      archivedAt: "2026-11-02T00:00:00.000Z",
    }),
    snippet("s4", "Gone", { deletedAt: "2026-11-03T00:00:00.000Z" }),
  ],
  folders: [{ id: "f1", name: "Frontend", _count: { snippets: 1 } }],
  unorganizedCount: 1,
  archivedCount: 1,
  deletedCount: 1,
  isGuest: false,
  theme: "default",
  libraryFull: null,
};

const labels = (commands: PaletteCommand[]) => commands.map((c) => c.label);

describe("paletteCommands", () => {
  it("lists the library and the archive, not Recently deleted", () => {
    const commands = paletteCommands(input).filter(
      (c) => c.group === "Snippets",
    );
    expect(labels(commands)).toEqual(["Debounce", "Retry a fetch", "Old SQL"]);
    expect(commands.map((c) => c.hint)).toEqual([
      "Frontend",
      "Unorganized",
      "Archived",
    ]);
  });

  it("lists the views the sidebar shows, and only those", () => {
    const views = (i: PaletteInput) =>
      labels(paletteCommands(i).filter((c) => c.group === "Folders"));
    expect(views(input)).toEqual([
      "All snippets",
      "Unorganized",
      "Frontend",
      "Archive",
      "Recently deleted",
    ]);
    expect(
      views({
        ...input,
        unorganizedCount: 0,
        archivedCount: 0,
        deletedCount: 0,
      }),
    ).toEqual(["All snippets", "Frontend"]);
  });

  it("marks the current theme", () => {
    const themes = paletteCommands({ ...input, theme: "light" }).filter(
      (c) => c.target.kind === "theme",
    );
    expect(themes.map((c) => [c.label, c.hint])).toEqual([
      ["Theme: Default", undefined],
      ["Theme: Light", "Current"],
      ["Theme: 8-bit", undefined],
      ["Theme: Synthwave", undefined],
    ]);
  });

  it("offers Connect to members only, and says Leave demo to guests", () => {
    const member = labels(paletteCommands(input));
    expect(member).toContain("Connect an AI tool");
    expect(member).toContain("Sign out");
    const guest = labels(paletteCommands({ ...input, isGuest: true }));
    expect(guest).not.toContain("Connect an AI tool");
    expect(guest).toContain("Leave demo");
  });

  it("keeps New snippet in the list when the library is full, and says why", () => {
    const full = paletteCommands({ ...input, libraryFull: "Library full." });
    expect(full.find((c) => c.id === "action:new")?.unavailable).toBe(
      "Library full.",
    );
    expect(
      paletteCommands(input).find((c) => c.id === "action:new")?.unavailable,
    ).toBeUndefined();
  });

  it("gives every command its own id", () => {
    const ids = paletteCommands(input).map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("matchScore", () => {
  const command = (label: string, keywords?: string[]): PaletteCommand => ({
    id: label,
    group: "Snippets",
    label,
    keywords,
    target: { kind: "snippet", snippetId: label },
  });

  it("ranks the start of the label, then a word, then anywhere, then a keyword", () => {
    expect(matchScore(command("Debounce"), "deb")).toBe(0);
    expect(matchScore(command("Retry a fetch"), "fetch")).toBe(1);
    expect(matchScore(command("use-local-storage"), "local")).toBe(1);
    expect(matchScore(command("Debounce"), "bounce")).toBe(2);
    expect(matchScore(command("Debounce", ["typescript"]), "type")).toBe(3);
    expect(matchScore(command("Debounce", ["typescript"]), "zzz")).toBeNull();
  });

  it("ignores case and extra spaces", () => {
    expect(matchScore(command("Retry a fetch"), "  RETRY   a ")).toBe(0);
  });

  it("matches everything when nothing is typed", () => {
    expect(matchScore(command("Debounce"), "   ")).toBe(0);
  });
});

describe("filterCommands", () => {
  const commands = paletteCommands(input);

  it("shows everything, with no Ask AI row, before anything is typed", () => {
    expect(filterCommands(commands, "")).toEqual(commands);
    expect(filterCommands(commands, "  ")).toEqual(commands);
  });

  it("keeps the groups in order and the best match first in each", () => {
    const rows = filterCommands(
      [
        ...commands,
        {
          id: "snippet:x",
          group: "Snippets",
          label: "A theme toggle",
          target: { kind: "snippet", snippetId: "x" },
        },
      ],
      "theme",
    );
    expect(labels(rows)).toEqual([
      "A theme toggle",
      "Theme: Default",
      "Theme: Light",
      "Theme: 8-bit",
      "Theme: Synthwave",
      'Ask AI: "theme"',
    ]);

    // In one group, a label starting with "fetch" comes before one with a
    // later word starting with it, though it was listed second.
    const fetches = paletteCommands({
      ...input,
      snippets: [snippet("a", "Retry a fetch"), snippet("b", "Fetch JSON")],
    });
    expect(labels(filterCommands(fetches, "fetch"))).toEqual([
      "Fetch JSON",
      "Retry a fetch",
      'Ask AI: "fetch"',
    ]);
  });

  it("finds a snippet by its language or a tag", () => {
    expect(labels(filterCommands(commands, "timing"))[0]).toBe("Debounce");
    expect(labels(filterCommands(commands, "sql"))[0]).toBe("Old SQL");
  });

  it("ends with Ask AI, even when nothing else matches", () => {
    const rows = filterCommands(commands, "  parse   a date ");
    expect(rows).toEqual([
      {
        id: "ai",
        group: "Ask AI",
        label: 'Ask AI: "parse a date"',
        target: { kind: "ai", query: "parse a date" },
      },
    ]);
  });
});

describe("viewForSnippet", () => {
  it("is the archive, the snippet's folder, or Unorganized", () => {
    expect(
      viewForSnippet(
        snippet("a", "A", {
          folderId: "f1",
          archivedAt: "2026-11-02T00:00:00.000Z",
        }),
      ),
    ).toBe("archive");
    expect(viewForSnippet(snippet("b", "B", { folderId: "f1" }))).toBe("f1");
    expect(viewForSnippet(snippet("c", "C"))).toBe("unorganized");
  });
});

describe("stepIndex", () => {
  it("moves one row and wraps at the ends", () => {
    expect(stepIndex(0, 1, 3)).toBe(1);
    expect(stepIndex(2, 1, 3)).toBe(0);
    expect(stepIndex(0, -1, 3)).toBe(2);
    expect(stepIndex(0, 1, 0)).toBe(0);
  });
});
