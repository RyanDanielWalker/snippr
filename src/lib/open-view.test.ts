import { describe, expect, it } from "vitest";
import { openRowIsGone, type LeavingRows } from "./open-view";

const rows: LeavingRows = {
  unorganizedCount: 2,
  archivedCount: 1,
  deletedCount: 3,
  folderIds: ["f-frontend", "f-shell"],
};

describe("openRowIsGone", () => {
  it("never moves off All snippets", () => {
    expect(
      openRowIsGone(null, {
        unorganizedCount: 0,
        archivedCount: 0,
        deletedCount: 0,
        folderIds: [],
      }),
    ).toBe(false);
  });

  it("stays on a row while it has something in it", () => {
    expect(openRowIsGone("unorganized", rows)).toBe(false);
    expect(openRowIsGone("archive", rows)).toBe(false);
    expect(openRowIsGone("trash", rows)).toBe(false);
    expect(openRowIsGone("f-shell", rows)).toBe(false);
  });

  it("leaves Unorganized, Archive, and Recently deleted at zero", () => {
    expect(openRowIsGone("unorganized", { ...rows, unorganizedCount: 0 })).toBe(
      true,
    );
    expect(openRowIsGone("archive", { ...rows, archivedCount: 0 })).toBe(true);
    expect(openRowIsGone("trash", { ...rows, deletedCount: 0 })).toBe(true);
  });

  it("leaves a folder that's no longer in the list", () => {
    expect(
      openRowIsGone("f-shell", { ...rows, folderIds: ["f-frontend"] }),
    ).toBe(true);
  });

  it("keeps an empty folder, which still has its row", () => {
    expect(
      openRowIsGone("f-shell", {
        ...rows,
        unorganizedCount: 0,
        archivedCount: 0,
      }),
    ).toBe(false);
  });
});
