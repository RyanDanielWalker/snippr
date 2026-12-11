"use client";

import { useState } from "react";
import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import SnippetFormModal from "@/components/SnippetFormModal";
import SnippetModal from "@/components/SnippetModal";
import SnippetCardView from "@/components/SnippetCardView";
import MoveMenu from "@/components/MoveMenu";
import { useCopy } from "@/components/useCopy";
import { useDeleteSnippet } from "@/components/useDeleteSnippet";
import { useArchiveSnippet } from "@/components/useArchiveSnippet";
import { useRestoreSnippet } from "@/components/useRestoreSnippet";
import { useDragHint } from "@/components/useDragHint";
import { dragHint } from "@/lib/drag-hint";
import { goneIn } from "@/lib/trash";
import { unavailableButton } from "@/lib/unavailable-button";
import type { Snippet, Folder } from "@/lib/library-types";

export default function SnippetCard({
  snippet,
  folders,
  moving = false,
  now,
  isGuest,
  onMove,
  previewOpen,
  onPreviewChange,
}: {
  snippet: Snippet;
  folders: Folder[];
  /** A drag to a folder is on its way; see DashboardClient. */
  moving?: boolean;
  /**
   * The page's time, for "Gone in 12 days" on a deleted card. Not the
   * browser's clock, so the server's HTML and the first render agree.
   */
  now: number;
  /** A demo guest's deleted cards have no countdown (`goneIn`). */
  isGuest: boolean;
  /**
   * Moves the snippet to a drop target's id, the way a drag does. Without
   * it, or with no folders, the card has no Move button.
   */
  onMove?: (targetId: string) => void;
  /**
   * Whether this card's preview is open. The dashboard keeps it, so the
   * command palette can open a snippet's preview too (docs/adr/0086).
   */
  previewOpen: boolean;
  onPreviewChange: (open: boolean) => void;
}) {
  const { copy, copied } = useCopy(snippet.code);
  const isArchived = Boolean(snippet.archivedAt);
  const isDeleted = Boolean(snippet.deletedAt);
  const countdown = snippet.deletedAt
    ? goneIn(snippet.deletedAt, now, isGuest)
    : null;
  // In Recently deleted, Delete purges it for good (docs/adr/0067).
  const del = useDeleteSnippet(snippet.id, undefined, isDeleted);
  const archive = useArchiveSnippet(snippet.id, isArchived);
  const restore = useRestoreSnippet(snippet.id, isArchived);
  // Archived and deleted cards open, but can't be dragged.
  const fixed = isArchived || isDeleted;
  // So trying to drag one says why it won't move (docs/adr/0092).
  const hint = useDragHint(dragHint(snippet));
  const [showEdit, setShowEdit] = useState(false);

  // `attributes` would make the whole card a button (role, tabIndex), which
  // put Edit, Copy, and Delete inside a button. Only its description is
  // used, on the title (docs/adr/0072).
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: snippet.id,
      // An archived card isn't dragged into a folder: it would move without
      // leaving the archive, and the folder's count wouldn't change. Unarchive
      // puts it back in the folder it kept (docs/adr/0056). A deleted card
      // can't be changed at all until it's restored (docs/adr/0067).
      disabled: moving || fixed,
    });

  const style = {
    transform: CSS.Translate.toString(transform),
    opacity: isDragging ? 0.3 : moving ? 0.5 : 1,
  };

  const folderName = folders.find((f) => f.id === snippet.folderId)?.name;

  function handleCopy(e: React.MouseEvent) {
    e.stopPropagation();
    copy();
  }

  function handleDelete(e: React.MouseEvent) {
    e.stopPropagation();
    del.press();
  }

  function handleArchive(e: React.MouseEvent) {
    e.stopPropagation();
    archive.press();
  }

  function handleRestore(e: React.MouseEvent) {
    e.stopPropagation();
    restore.press();
  }

  function handleEdit(e: React.MouseEvent) {
    e.stopPropagation();
    setShowEdit(true);
  }

  // The wrapper only marks what belongs to this card for useKeepFocus
  // (docs/adr/0082): the card and the dialogs it opens. `contents` keeps it
  // out of the layout, so the article is still the grid's item.
  return (
    <div data-focus-item={snippet.id} className="contents">
      {showEdit && (
        <SnippetFormModal
          snippet={snippet}
          folders={folders}
          onClose={() => setShowEdit(false)}
        />
      )}
      {previewOpen && (
        <SnippetModal
          snippet={snippet}
          onClose={() => onPreviewChange(false)}
          onEdit={() => {
            onPreviewChange(false);
            setShowEdit(true);
          }}
        />
      )}
      <SnippetCardView
        ref={setNodeRef}
        style={style}
        // A mouse drag starts anywhere on the card, the title included.
        // dnd-kit gives no listeners to a card it calls disabled, so on an
        // archived or deleted card the hint's handler is the only one.
        {...(listeners ?? { onPointerDown: hint.onPointerDown })}
        // A click anywhere opens the preview. So does Enter or Space on the
        // title button, whose click bubbles up to here. Edit, Copy, and the
        // rest stop theirs, so they never open it. Nor does a press that
        // tried to drag a card that can't move and got the hint.
        onClick={() =>
          !isDragging && !hint.swallowClick() && onPreviewChange(true)
        }
        titleButton={{
          // "Press Enter to open the snippet...", from DndContext.
          "aria-describedby": attributes["aria-describedby"],
        }}
        snippet={snippet}
        folderName={folderName}
        aria-busy={moving || del.deleting || archive.pending || restore.pending}
        className={`hover:border-line-strong transition ${
          fixed ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
        }`}
        footer={
          <div className="pt-1 mt-auto space-y-2">
            {/* Busy buttons stay focusable and ignore presses while they
                work (unavailableButton, docs/adr/0082). */}
            {(del.error || archive.error || restore.error) && (
              <p role="alert" className="text-xs text-danger-text">
                {del.error ?? archive.error ?? restore.error}
              </p>
            )}
            {isDeleted ? (
              <>
                {countdown && (
                  <p className="text-xs text-fg-subtle">{countdown}</p>
                )}
                {/* Delete forever sits alone on the far side, like Delete. */}
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <button
                      onClick={handleRestore}
                      {...unavailableButton(restore.pending)}
                      onPointerDown={(e) => e.stopPropagation()}
                      className="text-xs case-control text-fg-subtle hover:text-fg transition"
                    >
                      {restore.label}
                    </button>
                    <button
                      onClick={handleCopy}
                      onPointerDown={(e) => e.stopPropagation()}
                      className="text-xs case-control text-fg-subtle hover:text-fg transition"
                    >
                      {copied ? "✓ Copied" : "Copy"}
                    </button>
                  </div>
                  <button
                    onClick={handleDelete}
                    {...unavailableButton(del.deleting)}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={`text-xs case-control transition ${
                      del.armed
                        ? "text-danger-text"
                        : "text-fg-subtle hover:text-danger-text"
                    }`}
                  >
                    {del.label}
                  </button>
                </div>
              </>
            ) : (
              /* Delete sits alone on the far side, away from Edit and Copy. */
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-4">
                  <button
                    onClick={handleEdit}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="text-xs case-control text-fg-subtle hover:text-fg transition"
                  >
                    Edit
                  </button>
                  {/* Archived cards can't move, as they can't be dragged.
                      With no folders, Unorganized is the only place. */}
                  {onMove && !isArchived && folders.length > 0 && (
                    <MoveMenu
                      folders={folders}
                      folderId={snippet.folderId}
                      onMove={onMove}
                      busy={moving}
                    />
                  )}
                  <button
                    onClick={handleCopy}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="text-xs case-control text-fg-subtle hover:text-fg transition"
                  >
                    {copied ? "✓ Copied" : "Copy"}
                  </button>
                  <button
                    onClick={handleArchive}
                    {...unavailableButton(archive.pending)}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="text-xs case-control text-fg-subtle hover:text-fg transition"
                  >
                    {archive.label}
                  </button>
                </div>
                <button
                  onClick={handleDelete}
                  {...unavailableButton(del.deleting)}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`text-xs case-control transition ${
                    del.armed
                      ? "text-danger-text"
                      : "text-fg-subtle hover:text-danger-text"
                  }`}
                >
                  {del.label}
                </button>
              </div>
            )}
          </div>
        }
      />
    </div>
  );
}
