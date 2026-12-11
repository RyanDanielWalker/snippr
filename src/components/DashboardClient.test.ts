import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import DashboardClient from "@/components/DashboardClient";
import { ToastProvider } from "@/components/Toaster";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

// The server render of the dashboard, which the browser then hydrates. It used
// to be a header and nothing else (docs/adr/0007).
function serverRender(
  sidebarCollapsed?: boolean,
  folderId: string | null = null,
  guest?: { tryCookie?: string },
) {
  return renderToString(
    createElement(
      ToastProvider,
      null,
      createElement(DashboardClient, {
        now: Date.UTC(2026, 10, 18),
        snippets: [
          {
            id: "s1",
            title: "Debounce",
            code: "const x = 1;",
            language: "typescript",
            tags: [],
            folderId,
            createdAt: "2026-10-19T00:00:00.000Z",
          },
        ],
        folders: [],
        user: { email: "me@example.com", image: "", isGuest: !!guest },
        sidebarCollapsed,
        tryCookie: guest?.tryCookie,
      }),
    ),
  );
}

const describedBy = (html: string) =>
  [...html.matchAll(/aria-describedby="([^"]*)"/g)].map((m) => m[1]);

describe("DashboardClient on the server", () => {
  it("renders the snippets, not an empty page", () => {
    expect(serverRender()).toContain("Debounce");
  });

  // The page reads the sidebar cookie, so the first frame is already right
  // instead of snapping shut after the JavaScript runs.
  it("draws the sidebar the way the cookie left it", () => {
    expect(serverRender()).toContain('aria-label="Collapse sidebar"');
    const collapsed = serverRender(true);
    expect(collapsed).toContain('aria-label="Expand sidebar"');
    expect(collapsed).not.toContain('aria-label="Collapse sidebar"');
  });

  it("shows Unorganized only while something is in it", () => {
    expect(serverRender()).toContain("Unorganized");
    expect(serverRender(false, "f1")).not.toContain("Unorganized");
  });

  it("renders one folder sidebar for both the page and the phone drawer", () => {
    // A second copy for the drawer would register every folder as a dnd-kit
    // drop target twice, under the same ids.
    expect(serverRender().match(/<aside/g)).toHaveLength(1);
  });

  it("gives the cards the same accessibility ids on every request", () => {
    // dnd-kit's fallback ids come from a counter that lives as long as the
    // server process, so a second request would get different ones and stop
    // matching what the browser renders.
    const first = describedBy(serverRender());
    const second = describedBy(serverRender());
    expect(first).not.toHaveLength(0);
    expect(second).toEqual(first);
  });
});

describe("the demo's Things to try checklist", () => {
  const guestRender = (tryCookie?: string) =>
    serverRender(undefined, null, { tryCookie });

  it("is there for a guest and not for a member", () => {
    expect(guestRender()).toContain("Things to try</h2>");
    expect(serverRender()).not.toContain("Things to try");
  });

  // Drawn from the cookie on the server, so a ticked line or a closed list
  // doesn't flash back after the JavaScript runs.
  it("draws the lines the cookie says are done", () => {
    expect(guestRender()).not.toContain("Done: ");
    expect(guestRender("drag.search").match(/Done: /g)).toHaveLength(2);
  });

  it("says when everything is done", () => {
    expect(guestRender("drag.search.describe")).not.toContain(
      "That&#x27;s everything",
    );
    expect(guestRender("drag.search.describe.connect")).toContain(
      "That&#x27;s everything",
    );
  });

  it("stays closed, with a way to open it again in the demo banner", () => {
    const closed = guestRender("drag.closed");
    expect(closed).not.toContain("Things to try</h2>");
    expect(closed).toContain(">Things to try</button>");
  });
});

describe("an archived snippet", () => {
  // One snippet in the library and one archived (docs/adr/0056).
  const html = renderToString(
    createElement(
      ToastProvider,
      null,
      createElement(DashboardClient, {
        now: Date.UTC(2026, 10, 18),
        snippets: [
          {
            id: "s1",
            title: "Debounce",
            code: "const x = 1;",
            language: "typescript",
            tags: [],
            folderId: null,
            createdAt: "2026-10-19T00:00:00.000Z",
          },
          {
            id: "s2",
            title: "Old session prompt",
            code: "Continue the ticket.",
            language: "prompt",
            tags: [],
            folderId: null,
            archivedAt: "2026-11-12T00:00:00.000Z",
            createdAt: "2026-10-18T00:00:00.000Z",
          },
        ],
        folders: [],
        user: { email: "me@example.com", image: "", isGuest: false },
      }),
    ),
  );

  it("stays out of All snippets, and out of its count", () => {
    expect(html).toContain("Debounce");
    expect(html).not.toContain("Old session prompt");
    expect(html).toMatch(
      /<span[^>]*>All snippets<\/span><\/span><span[^>]*>1<\/span>/,
    );
  });

  it("shows up as the Archive row's count", () => {
    expect(html).toMatch(
      /<span[^>]*>Archive<\/span><\/span><span[^>]*>1<\/span>/,
    );
  });
});

describe("a deleted snippet", () => {
  // One snippet in the library, one archived, and one in Recently deleted
  // (docs/adr/0067).
  const html = renderToString(
    createElement(
      ToastProvider,
      null,
      createElement(DashboardClient, {
        now: Date.UTC(2026, 10, 18),
        snippets: [
          {
            id: "s1",
            title: "Debounce",
            code: "const x = 1;",
            language: "typescript",
            tags: [],
            folderId: null,
            createdAt: "2026-10-19T00:00:00.000Z",
          },
          {
            id: "s2",
            title: "Deleted prompt",
            code: "Continue the ticket.",
            language: "prompt",
            tags: [],
            folderId: null,
            deletedAt: "2026-11-17T00:00:00.000Z",
            createdAt: "2026-10-18T00:00:00.000Z",
          },
          {
            id: "s3",
            title: "Deleted from the archive",
            code: "x",
            language: "prompt",
            tags: [],
            folderId: null,
            archivedAt: "2026-11-12T00:00:00.000Z",
            deletedAt: "2026-11-16T00:00:00.000Z",
            createdAt: "2026-10-17T00:00:00.000Z",
          },
        ],
        folders: [],
        user: { email: "me@example.com", image: "", isGuest: false },
      }),
    ),
  );

  it("stays out of All snippets, its count, Unorganized, and Archive", () => {
    expect(html).toContain("Debounce");
    expect(html).not.toContain("Deleted prompt");
    expect(html).toMatch(
      /<span[^>]*>All snippets<\/span><\/span><span[^>]*>1<\/span>/,
    );
    // One unfiled snippet in the library, so Unorganized shows 1, not 3.
    expect(html).toMatch(
      /<span[^>]*>Unorganized<\/span><\/span><span[^>]*>1<\/span>/,
    );
    // Archived and then deleted: it's in Recently deleted, not the archive.
    expect(html).not.toMatch(/>Archive<\/span>/);
  });

  it("shows up as the Recently deleted row's count", () => {
    expect(html).toMatch(
      /<span[^>]*>Recently deleted<\/span><\/span><span[^>]*>2<\/span>/,
    );
  });
});

describe("a library with every snippet deleted", () => {
  const render = (isGuest: boolean) =>
    renderToString(
      createElement(
        ToastProvider,
        null,
        createElement(DashboardClient, {
          now: Date.UTC(2026, 10, 18),
          snippets: [
            {
              id: "s1",
              title: "Deleted prompt",
              code: "Continue the ticket.",
              language: "prompt",
              tags: [],
              folderId: null,
              deletedAt: "2026-11-17T00:00:00.000Z",
              createdAt: "2026-10-18T00:00:00.000Z",
            },
          ],
          folders: [],
          user: { email: "me@example.com", image: "", isGuest },
        }),
      ),
    );

  it("points at Recently deleted instead of calling itself empty", () => {
    const html = render(false);
    expect(html).toContain("Everything&#x27;s deleted.");
    expect(html).toContain("kept for 30 days");
    expect(html).not.toContain("Your library is empty.");
  });

  it("doesn't promise 30 days under a banner that says 24 hours", () => {
    const html = render(true);
    expect(html).toContain("deleted 24 hours after you started");
    expect(html).toContain("Everything&#x27;s deleted.");
    expect(html).not.toContain("30 days");
  });
});
