"use client";

import { useId } from "react";
import { unavailableButton } from "@/lib/unavailable-button";
import { useConfirmPress } from "./useConfirmPress";
import { useDisclosureMenu } from "./useDisclosureMenu";

/**
 * A folder's ⋯ button in the sidebar, and the Rename and Delete it opens.
 *
 * It's a disclosure menu, like Move on a card and the theme picker, and
 * shares their keyboard behavior through useDisclosureMenu: opening puts
 * focus on Rename, the arrow keys move between the two, and Escape, a click
 * outside, or tabbing out closes it. Escape is marked handled, so in the
 * phone drawer it closes the menu and not the drawer.
 *
 * Delete takes two presses. The first arms it: the button says "Confirm
 * delete", and a note above it says what happens to the folder's snippets.
 * The note is also the button's description, so a screen reader can read it
 * with the button. The second deletes. Every press of ⋯ disarms it, so a menu
 * closed after the first press opens with a plain Delete again.
 *
 * The wrapper has no position of its own, so the button and the list are
 * placed against the folder's row in FolderSidebar.
 */
export default function FolderMenu({
  name,
  deleteNote,
  onRename,
  onDelete,
  busy = false,
  className = "",
}: {
  /** The folder's name, for the button's and the list's labels. */
  name: string;
  /**
   * What the armed Delete says will happen to the folder's snippets
   * (`folderDeleteText`). Null for an empty folder, which shows no note.
   */
  deleteNote: string | null;
  /** Opens the name field. FolderSidebar then stops showing this menu. */
  onRename: () => void;
  /** Called on the second press of Delete. */
  onDelete: () => void;
  /** The folder is being deleted: ⋯ keeps focus but ignores presses. */
  busy?: boolean;
  /** Places and shows the ⋯ button (FolderSidebar's row styles). */
  className?: string;
}) {
  const { open, close, toggle, buttonRef, listRef, listId, wrapperProps } =
    useDisclosureMenu();
  // No timer: the armed Delete shows a note to read first, and each press
  // of ⋯ disarms it (docs/adr/0089).
  const confirm = useConfirmPress(null);
  const noteId = useId();
  const note = confirm.armed ? deleteNote : null;

  function pressDelete() {
    if (!confirm.press()) return;
    // Focus goes back to ⋯ first. When the folder then leaves the list,
    // useKeepFocus in FolderSidebar moves it to the folder that takes its
    // place (docs/adr/0082).
    close();
    onDelete();
  }

  return (
    <span {...wrapperProps}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          confirm.disarm();
          toggle();
        }}
        // Not disabled: a disabled button drops focus, and focus is here
        // while the delete it just started is under way (docs/adr/0082).
        {...unavailableButton(busy)}
        aria-label={`Rename or delete ${name}`}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={className}
      >
        ⋯
      </button>
      {open && (
        <div
          ref={listRef}
          id={listId}
          role="group"
          aria-label={name}
          // Below the folder's row, lined up with its right edge.
          className="absolute right-0 top-full mt-1 bg-surface-raised border border-line-strong rounded-box shadow-popover z-10 overflow-hidden"
        >
          <button
            type="button"
            // No close() first: FolderSidebar swaps this menu for the name
            // field, which takes focus as it opens.
            onClick={onRename}
            className="block w-full text-left px-4 py-2 text-sm text-fg-muted hover:bg-surface-hover"
          >
            Rename
          </button>
          {note && (
            <p
              id={noteId}
              className="px-4 pt-2 text-xs text-fg-subtle max-w-48"
            >
              {note}
            </p>
          )}
          <button
            type="button"
            onClick={pressDelete}
            // Only while the note is on the page: an id that matches nothing
            // is a broken reference.
            aria-describedby={note ? noteId : undefined}
            className="block w-full text-left px-4 py-2 text-sm text-danger-text hover:bg-surface-hover"
          >
            {confirm.armed ? "Confirm delete" : "Delete"}
          </button>
        </div>
      )}
    </span>
  );
}
