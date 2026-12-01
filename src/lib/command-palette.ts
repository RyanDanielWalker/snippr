/**
 * What the command palette lists, and which of it matches what you typed
 * (docs/adr/0086). The palette is the box ⌘K (Ctrl+K off a Mac) opens on the
 * dashboard: you type a few letters of a snippet, a folder, or a thing to do,
 * and Enter goes there.
 *
 * Everything here is plain data in and plain data out, so it's tested
 * without a browser. `CommandPalette` draws the list, and `DashboardClient`
 * decides what running each command does.
 */
import { THEME_NAMES, THEMES, type Theme } from "./theme";
import type { Folder, Snippet } from "./library-types";

/** The things a command can do that aren't going somewhere. */
export type PaletteAction =
  "new" | "search" | "shortcuts" | "connect" | "sign-out";

/** Where running a command takes you, or what it does. */
export type PaletteTarget =
  | { kind: "snippet"; snippetId: string }
  /** A sidebar view: a folder's id, a named view, or null for All snippets. */
  | { kind: "view"; view: string | null }
  | { kind: "action"; action: PaletteAction }
  | { kind: "theme"; theme: Theme }
  | { kind: "ai"; query: string };

/** The headings the list is split under, in the order they're shown. */
export const PALETTE_GROUPS = [
  "Snippets",
  "Folders",
  "Actions",
  "Ask AI",
] as const;
export type PaletteGroup = (typeof PALETTE_GROUPS)[number];

export type PaletteCommand = {
  /** Unique in the list. */
  id: string;
  group: PaletteGroup;
  /** What the row says, and what a search is matched against first. */
  label: string;
  /** Faint text at the end of the row: a folder, a key, "Current". */
  hint?: string;
  /** More words a search can match, like a snippet's language and tags. */
  keywords?: string[];
  /**
   * Why it can't run right now, said in the row. It stays in the list, so
   * the palette doesn't look like it lost the command.
   */
  unavailable?: string;
  target: PaletteTarget;
};

export type PaletteInput = {
  /** The library and the archive. Recently deleted isn't listed. */
  snippets: Snippet[];
  folders: Folder[];
  unorganizedCount: number;
  archivedCount: number;
  deletedCount: number;
  isGuest: boolean;
  theme: Theme;
  /** The cap message when the library is full, so New snippet can say it. */
  libraryFull: string | null;
};

/**
 * Every command the palette can offer right now, before any typing.
 *
 * The views follow the sidebar: Unorganized, Archive, and Recently deleted
 * only show when they have something in them, like their rows. Connect is
 * for members only, as in the header, since guests can't make tokens.
 */
export function paletteCommands(input: PaletteInput): PaletteCommand[] {
  const folderName = new Map(input.folders.map((f) => [f.id, f.name]));

  const snippets: PaletteCommand[] = input.snippets
    .filter((s) => !s.deletedAt)
    .map((s) => ({
      id: `snippet:${s.id}`,
      group: "Snippets",
      label: s.title,
      hint: s.archivedAt
        ? "Archived"
        : ((s.folderId && folderName.get(s.folderId)) ?? "Unorganized"),
      keywords: [s.language, ...s.tags],
      target: { kind: "snippet", snippetId: s.id },
    }));

  const view = (id: string, label: string, target: string | null) =>
    ({
      id: `view:${id}`,
      group: "Folders",
      label,
      keywords: ["folder"],
      target: { kind: "view", view: target },
    }) satisfies PaletteCommand;
  const views: PaletteCommand[] = [
    view("all", "All snippets", null),
    ...(input.unorganizedCount > 0
      ? [view("unorganized", "Unorganized", "unorganized")]
      : []),
    ...input.folders.map((f) => view(f.id, f.name, f.id)),
    ...(input.archivedCount > 0 ? [view("archive", "Archive", "archive")] : []),
    ...(input.deletedCount > 0
      ? [view("trash", "Recently deleted", "trash")]
      : []),
  ];

  const action = (
    id: PaletteAction,
    label: string,
    extra: Partial<PaletteCommand> = {},
  ): PaletteCommand => ({
    id: `action:${id}`,
    group: "Actions",
    label,
    target: { kind: "action", action: id },
    ...extra,
  });
  const actions: PaletteCommand[] = [
    action("new", "New snippet", {
      hint: "N",
      keywords: ["create", "add"],
      unavailable: input.libraryFull ?? undefined,
    }),
    action("search", "Search snippets", { hint: "/", keywords: ["find"] }),
    ...THEMES.map((theme): PaletteCommand => ({
      id: `theme:${theme}`,
      group: "Actions",
      label: `Theme: ${THEME_NAMES[theme]}`,
      hint: theme === input.theme ? "Current" : undefined,
      keywords: ["color", "colour", "dark", "light", "look"],
      target: { kind: "theme", theme },
    })),
    action("shortcuts", "Keyboard shortcuts", {
      hint: "?",
      keywords: ["keys", "help"],
    }),
    ...(input.isGuest
      ? []
      : [
          action("connect", "Connect an AI tool", {
            keywords: ["mcp", "token", "claude", "cursor"],
          }),
        ]),
    action("sign-out", input.isGuest ? "Leave demo" : "Sign out", {
      keywords: ["log out", "exit"],
    }),
  ];

  return [...snippets, ...views, ...actions];
}

/**
 * How well a command matches the query, lower is better, or null for no
 * match. Matching ignores case and extra spaces.
 *
 * 0. The label starts with it: "deb" for "Debounce".
 * 1. A word in the label starts with it: "fetch" for "Retry a fetch".
 * 2. The label has it anywhere: "bounce" for "Debounce".
 * 3. One of its keywords starts with it: "py" for a Python snippet.
 */
export function matchScore(
  command: PaletteCommand,
  query: string,
): number | null {
  const q = normalize(query);
  if (!q) return 0;
  const label = normalize(command.label);
  if (label.startsWith(q)) return 0;
  // A word starts after anything that isn't a letter or a digit.
  if (label.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(q))) {
    return 1;
  }
  if (label.includes(q)) return 2;
  if (command.keywords?.some((k) => normalize(k).startsWith(q))) return 3;
  return null;
}

/**
 * The rows to show for a query: the commands that match, best first inside
 * each group, with the groups always in the same order. With nothing typed,
 * that's every command.
 *
 * Once something is typed, the last row is always "Ask AI", which runs an AI
 * search over the whole library with the same words. It's there even when
 * nothing else matches, since that's when it helps most.
 */
export function filterCommands(
  commands: PaletteCommand[],
  query: string,
): PaletteCommand[] {
  const scored = commands
    .map((command, index) => ({
      command,
      index,
      score: matchScore(command, query),
    }))
    .filter((row) => row.score !== null);
  // Sort is stable, but spelled out: group, then score, then where it was.
  scored.sort(
    (a, b) =>
      PALETTE_GROUPS.indexOf(a.command.group) -
        PALETTE_GROUPS.indexOf(b.command.group) ||
      a.score! - b.score! ||
      a.index - b.index,
  );
  const rows = scored.map((row) => row.command);
  const asked = query.trim().replace(/\s+/g, " ");
  if (asked) {
    rows.push({
      id: "ai",
      group: "Ask AI",
      label: `Ask AI: "${asked}"`,
      target: { kind: "ai", query: asked },
    });
  }
  return rows;
}

/**
 * The sidebar view a snippet shows up in: Archive if it's archived,
 * otherwise its folder, or Unorganized. Opening a snippet from the palette
 * goes here first when the snippet isn't on screen, since its preview opens
 * from its card.
 */
export function viewForSnippet(snippet: Snippet): string {
  if (snippet.archivedAt) return "archive";
  return snippet.folderId ?? "unorganized";
}

/** The next row with the arrow keys, wrapping at the ends like the menus. */
export function stepIndex(index: number, step: 1 | -1, length: number) {
  if (length === 0) return 0;
  return (index + step + length) % length;
}

function normalize(text: string): string {
  return text.toLowerCase().trim().replace(/\s+/g, " ");
}
