import { describe, expect, it } from "vitest";
import { emptyState, type EmptyStateInput } from "./empty-state";

const input = (over: Partial<EmptyStateInput> = {}): EmptyStateInput => ({
  librarySize: 5,
  view: "all",
  search: "",
  aiMode: false,
  aiSearched: false,
  aiError: null,
  canCreate: true,
  ...over,
});

describe("emptyState", () => {
  it("welcomes a new library and offers the first snippet", () => {
    const state = emptyState(input({ librarySize: 0 }));
    expect(state.title).toBe("Your library is empty.");
    expect(state.offerNewSnippet).toBe(true);
  });

  it("calls the library empty even while searching it", () => {
    expect(
      emptyState(input({ librarySize: 0, search: "debounce" })).title,
    ).toBe("Your library is empty.");
  });

  it("shows Claude's error as an error, not as an empty library", () => {
    const state = emptyState(
      input({
        aiMode: true,
        aiSearched: true,
        aiError: "Claude didn't answer.",
      }),
    );
    expect(state).toEqual({
      title: "Claude didn't answer.",
      tone: "error",
      offerNewSnippet: false,
    });
  });

  it("says when an AI search found nothing", () => {
    const state = emptyState(
      input({ aiMode: true, aiSearched: true, search: "retry" }),
    );
    expect(state.title).toBe("Nothing in your library matches that.");
    expect(state.offerNewSnippet).toBe(false);
  });

  it("points at Enter while AI mode is still filtering as you type", () => {
    expect(emptyState(input({ aiMode: true, search: "retry" })).hint).toBe(
      "Press Enter to ask Claude instead.",
    );
  });

  it("says AI search looks past the open folder", () => {
    for (const view of ["folder", "unorganized"] as const) {
      expect(
        emptyState(input({ aiMode: true, view, search: "retry" })).hint,
      ).toBe("Press Enter to ask Claude, who looks in every folder.");
    }
  });

  it("says what plain search looks at", () => {
    const state = emptyState(input({ search: "zzz" }));
    expect(state.title).toBe("No snippets match your search.");
    expect(state.hint).toBe("Search looks at titles, tags, and languages.");
  });

  it("says a search inside a folder stays in that folder", () => {
    expect(emptyState(input({ view: "folder", search: "zzz" })).hint).toBe(
      "Search only looks in the folder that's open.",
    );
  });

  it("offers a snippet in an empty folder, unless the library is full", () => {
    expect(emptyState(input({ view: "folder" })).offerNewSnippet).toBe(true);
    const full = emptyState(input({ view: "folder", canCreate: false }));
    expect(full.offerNewSnippet).toBe(false);
    expect(full.hint).toBe("Drag a snippet here.");
  });

  // Below 768px the sidebar is behind a button called Folders, and by touch
  // a card can't be dragged. ScreenWords shows `otherwise` there.
  it("has words for a phone wherever it names the sidebar or a drag", () => {
    const otherwise = (over: Partial<EmptyStateInput>) =>
      emptyState(input(over)).swap;
    expect(otherwise({ librarySize: 0, archivedCount: 1 })).toEqual({
      needs: "sidebar",
      otherwise: "Open Folders, then Archive, to bring a snippet back.",
    });
    expect(otherwise({ librarySize: 0, deletedCount: 1 })).toEqual({
      needs: "sidebar",
      otherwise:
        "Open Folders, then Recently deleted, to bring a snippet back. Deleted snippets are kept for 30 days.",
    });
    expect(
      otherwise({
        librarySize: 0,
        archivedCount: 1,
        deletedCount: 1,
        isGuest: true,
      }),
    ).toEqual({
      needs: "sidebar",
      otherwise:
        "Open Folders, then Archive or Recently deleted, to bring a snippet back.",
    });
    expect(otherwise({ view: "folder" })).toEqual({
      needs: "drag",
      otherwise:
        "Press Move on a snippet's card to put it here, or make one while the folder is open.",
    });
    expect(otherwise({ view: "folder", canCreate: false })).toEqual({
      needs: "drag",
      otherwise: "Press Move on a snippet's card to put it here.",
    });
  });

  it("has no second wording where the first is true on every screen", () => {
    expect(emptyState(input({ librarySize: 0 })).swap).toBeUndefined();
    expect(emptyState(input({ search: "zzz" })).swap).toBeUndefined();
  });

  it("says everything is archived instead of calling the library empty", () => {
    const state = emptyState(input({ librarySize: 0, archivedCount: 3 }));
    expect(state.title).toBe("Everything's archived.");
    expect(state.hint).toMatch(/Archive in the sidebar/);
    // Nothing is in Recently deleted, so that row isn't there to point at.
    expect(state.hint).not.toMatch(/Recently deleted/);
    expect(state.offerNewSnippet).toBe(true);
  });

  it("says everything is deleted, and where it is for 30 days", () => {
    const state = emptyState(input({ librarySize: 0, deletedCount: 3 }));
    expect(state.title).toBe("Everything's deleted.");
    expect(state.hint).toBe(
      "Open Recently deleted in the sidebar to bring a snippet back. Deleted snippets are kept for 30 days.",
    );
    expect(state.offerNewSnippet).toBe(true);
  });

  it("names both places when some are archived and the rest deleted", () => {
    const state = emptyState(
      input({ librarySize: 0, archivedCount: 1, deletedCount: 2 }),
    );
    expect(state.title).toBe("Everything's archived or deleted.");
    expect(state.hint).toBe(
      "Open Archive or Recently deleted in the sidebar to bring a snippet back. Deleted snippets are kept for 30 days.",
    );
    expect(state.offerNewSnippet).toBe(true);
  });

  // A demo is deleted after 24 hours, and the banner says so.
  it("doesn't promise a demo guest 30 days", () => {
    for (const archivedCount of [0, 1]) {
      const state = emptyState(
        input({
          librarySize: 0,
          archivedCount,
          deletedCount: 2,
          isGuest: true,
        }),
      );
      expect(state.hint).toMatch(
        /Recently deleted in the sidebar to bring a snippet back\.$/,
      );
    }
  });

  // Archived snippets count toward the cap, so an archive can fill it.
  it("doesn't offer a new snippet when the archive fills the library", () => {
    for (const deletedCount of [0, 2]) {
      const state = emptyState(
        input({
          librarySize: 0,
          archivedCount: 50,
          deletedCount,
          canCreate: false,
        }),
      );
      expect(state.offerNewSnippet).toBe(false);
    }
  });

  it("leaves deleted snippets out of it while the library has any", () => {
    const state = emptyState(input({ view: "folder", deletedCount: 3 }));
    expect(state.title).toBe("This folder is empty.");
  });

  it("says where search looks while the archive is open", () => {
    const view = "archive" as const;
    expect(emptyState(input({ view, search: "x" })).hint).toBe(
      "Search only looks in the archive.",
    );
    expect(emptyState(input({ view, search: "x", aiMode: true })).hint).toBe(
      "Press Enter to ask Claude, who looks in every folder but not the archive.",
    );
  });

  it("doesn't call the library empty from the archive", () => {
    expect(
      emptyState(
        input({
          librarySize: 0,
          archivedCount: 2,
          view: "archive",
          search: "x",
        }),
      ).title,
    ).toBe("No snippets match your search.");
  });

  it("says where search looks while Recently deleted is open", () => {
    const view = "trash" as const;
    expect(emptyState(input({ view, search: "x" })).hint).toBe(
      "Search only looks in Recently deleted.",
    );
    expect(emptyState(input({ view, search: "x", aiMode: true })).hint).toBe(
      "Press Enter to ask Claude, who looks in every folder but not Recently deleted.",
    );
  });

  it("doesn't say everything is deleted from Recently deleted itself", () => {
    expect(
      emptyState(
        input({
          librarySize: 0,
          deletedCount: 2,
          view: "trash",
          search: "x",
        }),
      ).title,
    ).toBe("No snippets match your search.");
  });
});
