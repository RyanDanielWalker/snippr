/**
 * The sidebar's rows that can leave it, and so take the open view with them.
 * All snippets is always there, so it isn't here.
 */
export type LeavingRows = {
  unorganizedCount: number;
  archivedCount: number;
  deletedCount: number;
  folderIds: readonly string[];
};

/**
 * Whether the view that's open has lost its row in the sidebar, so the
 * dashboard has to fall back to All snippets. `view` is the dashboard's
 * `selectedFolderId`: null for All snippets, "unorganized", "archive",
 * "trash", or a folder's id.
 *
 * Unorganized, Archive, and Recently deleted hide at zero. A folder goes when
 * it's deleted. For example, with Shell open, deleting Shell from its menu
 * refreshes the folder list without Shell, and this says the view is gone.
 *
 * The dashboard asks on every render rather than the delete changing the
 * view itself. That used to go through the same function as a click on a
 * row, which also closes the phone drawer and clears AI results, so deleting
 * the open folder closed the drawer when deleting any other didn't
 * (2026-12-01 audit, finding 6). It also covers a folder deleted in another
 * tab.
 */
export function openRowIsGone(view: string | null, rows: LeavingRows): boolean {
  switch (view) {
    case null:
      return false;
    case "unorganized":
      return rows.unorganizedCount === 0;
    case "archive":
      return rows.archivedCount === 0;
    case "trash":
      return rows.deletedCount === 0;
    default:
      return !rows.folderIds.includes(view);
  }
}
