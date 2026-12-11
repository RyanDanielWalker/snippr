import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import SnippetCard from "@/components/SnippetCard";
import { ToastProvider } from "@/components/Toaster";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

// A card in Recently deleted, deleted a moment ago. The dashboard's own
// server render can't show one: it always starts on All snippets.
const deletedCard = (isGuest: boolean) =>
  renderToString(
    createElement(
      ToastProvider,
      null,
      createElement(SnippetCard, {
        snippet: {
          id: "s1",
          title: "Debounce",
          code: "const x = 1;",
          language: "typescript",
          tags: [],
          folderId: null,
          createdAt: "2026-10-19T00:00:00.000Z",
          deletedAt: "2026-11-18T00:00:00.000Z",
        },
        folders: [],
        now: Date.UTC(2026, 10, 18),
        isGuest,
        previewOpen: false,
        onPreviewChange: vi.fn(),
      }),
    ),
  );

describe("a card in Recently deleted", () => {
  it("tells a member how long is left", () => {
    expect(deletedCard(false)).toContain("Gone in 30 days");
  });

  it("gives a demo guest no countdown, and still offers Restore", () => {
    const html = deletedCard(true);
    expect(html).not.toContain("Gone");
    expect(html).toContain("Restore");
  });
});
