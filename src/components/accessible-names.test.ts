import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import CommandPalette from "@/components/CommandPalette";
import DashboardClient from "@/components/DashboardClient";
import ShortcutsDialog from "@/components/ShortcutsDialog";
import FolderSidebar from "@/components/FolderSidebar";
import SnippetFormModal from "@/components/SnippetFormModal";
import SnippetModal from "@/components/SnippetModal";
import { ToastProvider } from "@/components/Toaster";
import {
  controlsInsideControls,
  unnamedControls,
} from "@/lib/accessible-names";
import { paletteCommands } from "@/lib/command-palette";
import type { Folder, Snippet } from "@/lib/library-types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

// Every field and button a screen reader reaches should have a name (audit
// 2026-10-20, finding 5). The folder name inputs only appear after a click,
// which a server render can't do, so nothing here checks those two.

const snippet: Snippet = {
  id: "s1",
  title: "Debounce",
  code: "const x = 1;",
  language: "typescript",
  description: "Waits for a pause.",
  tags: ["timing"],
  folderId: "f1",
  createdAt: "2026-10-19T00:00:00.000Z",
};
const folders: Folder[] = [
  { id: "f1", name: "Frontend", _count: { snippets: 1 } },
];

function render(element: ReactElement): string {
  return renderToString(createElement(ToastProvider, null, element));
}

describe("accessible names", () => {
  it("names everything in the new snippet form", () => {
    const html = render(
      createElement(SnippetFormModal, { folders, onClose: () => {} }),
    );
    expect(unnamedControls(html)).toEqual([]);
  });

  it("names everything in the edit form", () => {
    const html = render(
      createElement(SnippetFormModal, {
        snippet,
        folders,
        onClose: () => {},
      }),
    );
    expect(unnamedControls(html)).toEqual([]);
  });

  it("names everything in the preview", () => {
    const html = render(
      createElement(SnippetModal, {
        snippet,
        onClose: () => {},
        onEdit: () => {},
      }),
    );
    expect(unnamedControls(html)).toEqual([]);
  });

  it("names everything in a deleted snippet's preview", () => {
    const html = render(
      createElement(SnippetModal, {
        snippet: { ...snippet, deletedAt: "2026-11-17T00:00:00.000Z" },
        onClose: () => {},
        onEdit: () => {},
      }),
    );
    expect(unnamedControls(html)).toEqual([]);
    expect(html).toContain(">Restore</button>");
    expect(html).toContain(">Delete forever</button>");
    expect(html).not.toContain(">Edit</button>");
  });

  it("names everything on the dashboard, folder menus included", () => {
    const html = render(
      createElement(DashboardClient, {
        now: Date.UTC(2026, 10, 18),
        snippets: [snippet],
        folders,
        user: { email: "me@example.com", image: "", isGuest: false },
      }),
    );
    expect(unnamedControls(html)).toEqual([]);
  });

  it("puts no control inside another anywhere on the dashboard", () => {
    // Snippet cards were dnd-kit buttons with Edit, Copy, and Delete inside
    // (docs/adr/0072). The folder rows and their ⋯ menus are in here too.
    const html = render(
      createElement(DashboardClient, {
        now: Date.UTC(2026, 10, 18),
        snippets: [snippet],
        folders,
        user: { email: "me@example.com", image: "", isGuest: false },
      }),
    );
    expect(controlsInsideControls(html)).toEqual([]);
  });

  it("makes a card an article named by its title, opened by a title button", () => {
    const html = render(
      createElement(DashboardClient, {
        now: Date.UTC(2026, 10, 18),
        snippets: [snippet],
        folders,
        user: { email: "me@example.com", image: "", isGuest: false },
      }),
    );
    const card = html.match(/<article[^>]*>/)?.[0] ?? "";
    expect(card).toContain('aria-label="Debounce"');
    expect(card).not.toMatch(/\srole=|\stabindex=/);
    // The title button carries the instructions dnd-kit put on the card.
    expect(html).toMatch(
      /<h3[^>]*><button type="button" aria-describedby="[^"]+"[^>]*>Debounce<\/button><\/h3>/,
    );
  });

  it("names the collapsed sidebar's expand button", () => {
    const html = render(
      createElement(FolderSidebar, {
        folders,
        totalSnippets: 1,
        unorganizedCount: 0,
        archivedCount: 0,
        selectedFolderId: null,
        onSelectFolder: () => {},
        collapsed: true,
        onToggleCollapse: () => {},
      }),
    );
    expect(unnamedControls(html)).toEqual([]);
  });

  it("says whether AI search is on, and hides the avatar from screen readers", () => {
    const html = render(
      createElement(DashboardClient, {
        now: Date.UTC(2026, 10, 18),
        snippets: [snippet],
        folders,
        user: {
          email: "me@example.com",
          image: "https://example.com/me.png",
          isGuest: false,
        },
      }),
    );
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>✦ AI search/);
    expect(html).toMatch(/<img[^>]*alt=""/);
  });

  it("names the command palette's text box, and marks it as a combobox", () => {
    const html = render(
      createElement(CommandPalette, {
        commands: paletteCommands({
          snippets: [snippet],
          folders,
          unorganizedCount: 0,
          archivedCount: 0,
          deletedCount: 0,
          isGuest: false,
          theme: "default",
          libraryFull: null,
        }),
        apple: true,
        onRun: () => {},
        onClose: () => {},
      }),
    );
    expect(unnamedControls(html)).toEqual([]);
    expect(html).toMatch(/<input[^>]*role="combobox"/);
    // The first row starts highlighted, and the text box says so.
    expect(html).toMatch(/aria-activedescendant="[^"]+-0"/);
    expect(html).toMatch(/role="option"[^>]*aria-selected="true"/);
  });

  it("names everything in the shortcut list", () => {
    const html = render(
      createElement(ShortcutsDialog, { apple: false, onClose: () => {} }),
    );
    expect(unnamedControls(html)).toEqual([]);
    expect(html).toContain("Ctrl K");
  });
});
