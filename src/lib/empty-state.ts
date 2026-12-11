import { TRASH_DAYS } from "@/lib/trash";

/**
 * What the dashboard says when there are no cards to show.
 *
 * "Nothing here" means different things: a new library, one whose snippets
 * are all archived or deleted, an empty folder, a search that missed, or
 * Claude not answering. Each gets its own words, and the ones you can do
 * something about say what.
 */

export type EmptyStateInput = {
  /** The whole library, before any folder or search. Archived and deleted snippets aren't in it. */
  librarySize: number;
  /** How many snippets are archived (docs/adr/0056). */
  archivedCount?: number;
  /** How many snippets are in Recently deleted (docs/adr/0067). */
  deletedCount?: number;
  /** A demo guest, whose whole account goes after 24 hours (docs/adr/0012). */
  isGuest?: boolean;
  /** Which part of the library is open. */
  view: "all" | "unorganized" | "folder" | "archive" | "trash";
  search: string;
  aiMode: boolean;
  /** An AI search ran and came back, with or without results. */
  aiSearched: boolean;
  aiError: string | null;
  /** False once the snippet cap is reached. */
  canCreate: boolean;
};

export type EmptyState = {
  title: string;
  hint?: string;
  tone: "empty" | "error";
  /** Show a "New snippet" button right there. */
  offerNewSnippet: boolean;
};

export function emptyState({
  librarySize,
  archivedCount = 0,
  deletedCount = 0,
  isGuest = false,
  view,
  search,
  aiMode,
  aiSearched,
  aiError,
  canCreate,
}: EmptyStateInput): EmptyState {
  const empty = (
    title: string,
    hint?: string,
    offerNewSnippet = false,
  ): EmptyState => ({
    title,
    hint,
    tone: "empty",
    offerNewSnippet,
  });

  if (aiMode && aiError)
    return { title: aiError, tone: "error", offerNewSnippet: false };

  // Archive and Recently deleted list what the library leaves out, so an
  // empty library says nothing about them.
  const outside = view === "archive" || view === "trash";

  if (librarySize === 0 && !outside) {
    // Everything archived or deleted is not the same as never having started.
    // Each line names only the sidebar rows that are there: Archive and
    // Recently deleted both hide at zero. Deleted snippets are the ones with
    // a deadline, so those lines say how long. Not for a guest: their demo is
    // gone long before 30 days, and the banner above already says when.
    const kept = isGuest
      ? ""
      : ` Deleted snippets are kept for ${TRASH_DAYS} days.`;
    if (archivedCount > 0 && deletedCount > 0) {
      return empty(
        "Everything's archived or deleted.",
        `Open Archive or Recently deleted in the sidebar to bring a snippet back.${kept}`,
        canCreate,
      );
    }
    if (archivedCount > 0) {
      return empty(
        "Everything's archived.",
        "Open Archive in the sidebar to bring a snippet back.",
        canCreate,
      );
    }
    if (deletedCount > 0) {
      return empty(
        "Everything's deleted.",
        `Open Recently deleted in the sidebar to bring a snippet back.${kept}`,
        canCreate,
      );
    }
    return empty(
      "Your library is empty.",
      "Start with the code you keep rewriting.",
      canCreate,
    );
  }

  if (aiMode && aiSearched) {
    return empty(
      "Nothing in your library matches that.",
      "Try describing what it does, not what it's called.",
    );
  }

  if (search.trim()) {
    const hint = aiMode
      ? view === "all"
        ? "Press Enter to ask Claude instead."
        : view === "archive"
          ? "Press Enter to ask Claude, who looks in every folder but not the archive."
          : view === "trash"
            ? "Press Enter to ask Claude, who looks in every folder but not Recently deleted."
            : "Press Enter to ask Claude, who looks in every folder."
      : view === "all"
        ? "Search looks at titles, tags, and languages."
        : view === "archive"
          ? "Search only looks in the archive."
          : view === "trash"
            ? "Search only looks in Recently deleted."
            : "Search only looks in the folder that's open.";
    return empty("No snippets match your search.", hint);
  }

  if (view === "folder") {
    return canCreate
      ? empty(
          "This folder is empty.",
          "Drag a snippet here, or make one while the folder is open.",
          true,
        )
      : empty("This folder is empty.", "Drag a snippet here.");
  }

  // With snippets in the library, "all" always has something to show, and the
  // dashboard leaves "unorganized", "archive", and "trash" as soon as they're
  // empty.
  return empty("No snippets here yet.");
}
