import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import SnippetCardView from "@/components/SnippetCardView";
import SnippetModal from "@/components/SnippetModal";
import { ToastProvider } from "@/components/Toaster";
import type { Snippet } from "@/lib/library-types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

// The schema drops repeated tags now, but a snippet saved before it did can
// still hold one. Each tag is a React key, so the card and the preview draw
// each tag once (src/lib/tags.ts, 2026-12-01 audit, finding 5).
//
// This counts the chips rather than watching for React's duplicate key
// warning, because only the browser's render gives that warning. A server
// render like this one says nothing.

const savedBefore: Snippet = {
  id: "s1",
  title: "Debounce",
  code: "const x = 1;",
  language: "typescript",
  description: null,
  tags: ["react", "hooks", "react"],
  folderId: null,
  createdAt: "2026-10-19T00:00:00.000Z",
};

function render(element: ReactElement): string {
  return renderToString(createElement(ToastProvider, null, element));
}

/** How many tag chips say `tag`. */
function chips(html: string, tag: string): number {
  return html.split(`>${tag}</span>`).length - 1;
}

describe("a snippet saved with a repeated tag", () => {
  it.each([
    ["card", () => createElement(SnippetCardView, { snippet: savedBefore })],
    [
      "preview",
      () =>
        createElement(SnippetModal, {
          snippet: savedBefore,
          onClose: () => {},
          onEdit: () => {},
        }),
    ],
  ])("shows it once on the %s", (_, element) => {
    const html = render(element());
    expect(chips(html, "react")).toBe(1);
    expect(chips(html, "hooks")).toBe(1);
  });
});
