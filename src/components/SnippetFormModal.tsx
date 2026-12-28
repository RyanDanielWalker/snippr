"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LANGUAGES, SNIPPET_LIMITS } from "@/lib/field-limits";
import { callApi } from "@/lib/api-client";
import type { Folder, Snippet } from "@/lib/library-types";
import {
  bodyWording,
  hasRequired,
  initialFields,
  isDirty,
  requestBody,
} from "@/lib/snippet-form";
import { useDeleteSnippet } from "@/components/useDeleteSnippet";
import { useDialogFocus } from "@/components/useDialogFocus";
import { useMarkTried } from "@/components/ThingsToTry";
import { TOAST_ROOM_EDGE } from "@/lib/toasts";
import { unavailableButton } from "@/lib/unavailable-button";
import { formatCode, showsFormat, unavailableReason } from "@/lib/format-code";
import { isImeKey } from "@/lib/ime";

/**
 * The form for a new snippet and for editing one. Pass `snippet` to edit it;
 * leave it out to create one in `defaultFolderId`.
 */
export default function SnippetFormModal({
  snippet,
  folders,
  defaultFolderId = null,
  onClose,
}: {
  snippet?: Snippet;
  folders: Folder[];
  defaultFolderId?: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const editing = snippet !== undefined;
  const [saving, startSaving] = useTransition();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [describeError, setDescribeError] = useState<string | null>(null);
  // The Format button (docs/adr/0080). `beforeFormat` is the code as it was
  // before the last format, kept so Undo can put it back: setting a
  // textarea's value from code wipes the browser's own undo history, so
  // Ctrl+Z can't. Any edit to the code clears it, since Undo would then throw
  // that edit away.
  const [formatting, setFormatting] = useState(false);
  const [formatNote, setFormatNote] = useState<{
    kind: "error" | "info";
    text: string;
  } | null>(null);
  const [beforeFormat, setBeforeFormat] = useState<string | null>(null);
  // Never pressed for a new snippet, but hooks can't be skipped.
  const del = useDeleteSnippet(snippet?.id, onClose);
  const [initial] = useState(() => initialFields(snippet, defaultFolderId));
  const [form, setForm] = useState(initial);

  const dirty = isDirty(form, initial);
  // Two reasons Save can't be pressed. Nothing to save is `disabled`. Busy
  // is only `aria-disabled`, so the button keeps focus while it saves
  // (docs/adr/0082); handleSubmit checks canSave, so a press does nothing.
  // Generate counts as busy because saving closes the form, which would drop
  // the description you asked for.
  const nothingToSave = !hasRequired(form) || !dirty;
  const busy = saving || del.deleting || formatting || generating;
  const canSave = !nothingToSave && !busy;
  const formatOff = unavailableReason(form.language);
  const heading = editing ? "Edit snippet" : "New snippet";
  const id = useId();
  const titleRef = useDialogFocus<HTMLInputElement>();
  const tried = useMarkTried();

  // Escape closes it like a click outside does: only until anything changes.
  // After that only Cancel and ✕ do, so a stray key can't lose a pasted
  // snippet.
  useEffect(() => {
    function handleEsc(e: KeyboardEvent) {
      // Escape also cancels an IME composition; that one isn't for us.
      if (e.key === "Escape" && !isImeKey(e) && !dirty) onClose();
    }
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [dirty, onClose]);

  function handleSubmit() {
    if (!canSave) return;
    setError(null);

    startSaving(async () => {
      const result = editing
        ? await callApi("/api/snippets", "PATCH", {
            id: snippet.id,
            ...requestBody(form),
          })
        : await callApi("/api/snippets", "POST", requestBody(form));

      // Stay open on any failure, so nothing typed is lost.
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // The phone's way to move a snippet, since a card can't be dragged
      // there, so it ticks the same line as a drag does.
      if (editing && form.folderId && form.folderId !== initial.folderId)
        tried("drag");

      // Close in the same render as the refreshed list, so "Saving..." lasts
      // until the snippet is on screen.
      // Second startTransition: see "The second startTransition" in
      // docs/ARCHITECTURE.md.
      startSaving(() => {
        onClose();
        router.refresh();
      });
    });
  }

  // The description box is read-only until the answer is in, like the code
  // box during Format, so the answer can't replace something you typed while
  // you waited.
  async function handleGenerateDescription() {
    if (!form.code || generating) return;
    // Ticked when it's asked, like AI search in DashboardClient.
    tried("describe");
    setGenerating(true);
    setDescribeError(null);
    const result = await callApi<{ description: string }>(
      "/api/snippets/describe",
      "POST",
      { code: form.code, language: form.language },
    );
    setGenerating(false);
    if (!result.ok) {
      setDescribeError(result.error);
      return;
    }
    setForm((f) => ({ ...f, description: result.data.description }));
  }

  // The first press for a language downloads its formatter, which can take a
  // moment. The code box is read-only until it's done, so nothing typed in
  // the meantime gets overwritten by the result.
  async function handleFormat() {
    if (formatting) return;
    const code = form.code;
    setFormatting(true);
    setFormatNote(null);
    const result = await formatCode(code, form.language);
    setFormatting(false);
    if (!result.ok) {
      setFormatNote({ kind: "error", text: result.error });
      return;
    }
    if (!result.changed) {
      setFormatNote({ kind: "info", text: "Already formatted." });
      return;
    }
    setBeforeFormat(code);
    setForm((f) => ({ ...f, code: result.code }));
  }

  function handleUndoFormat() {
    if (beforeFormat === null) return;
    setForm((f) => ({ ...f, code: beforeFormat }));
    setBeforeFormat(null);
  }

  // Three layers (docs/adr/0074, docs/adr/0077):
  // - The overlay dims the page and closes the form on a tap, unless edited.
  // - The scroll area scrolls a form taller than the screen (a phone, or a
  //   phone with its keyboard up, or a short laptop window). It ends 6rem
  //   up on a phone and 5rem up on anything wider, so toasts land below it
  //   (TOAST_ROOM_EDGE, docs/adr/0085). It has no bottom padding on
  //   purpose: Chromium sticks a sticky box above a scroller's padding, and
  //   the button bar must stick at the very edge, or fields would show
  //   through the gap below it.
  //   scroll-pb keeps a field you tab to from stopping behind the bar.
  // - The frame centers the form with m-auto, so a tall one scrolls instead
  //   of losing its top, and its py-4 is the gap around it.
  return (
    <div
      className="fixed inset-0 bg-overlay z-50"
      onClick={() => {
        if (!dirty) onClose();
      }}
    >
      <div
        className={`absolute inset-x-0 top-0 ${TOAST_ROOM_EDGE} flex overflow-y-auto px-4 scroll-pb-20`}
      >
        <div className="m-auto w-full max-w-3xl py-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={heading}
            className="bg-surface rounded-panel p-4 pb-1 sm:p-6 sm:pb-3 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-fg font-semibold text-lg">{heading}</h2>
              <button
                onClick={onClose}
                aria-label="Close"
                className="text-fg-subtle hover:text-fg"
              >
                ✕
              </button>
            </div>

            <div>
              <Label htmlFor={`${id}-title`}>Title</Label>
              <input
                ref={titleRef}
                id={`${id}-title`}
                type="text"
                placeholder="Debounce a function"
                maxLength={SNIPPET_LIMITS.title}
                value={form.title}
                onChange={(e) =>
                  setForm((f) => ({ ...f, title: e.target.value }))
                }
                className="w-full bg-surface-raised text-fg rounded-box px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-focus"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor={`${id}-language`}>Language</Label>
                <Select
                  id={`${id}-language`}
                  value={form.language}
                  onChange={(language) => {
                    setForm((f) => ({ ...f, language }));
                    // A note about the old language would be about the
                    // wrong one now.
                    setFormatNote(null);
                  }}
                >
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <Label htmlFor={`${id}-folder`}>Folder</Label>
                <Select
                  id={`${id}-folder`}
                  value={form.folderId}
                  onChange={(folderId) => setForm((f) => ({ ...f, folderId }))}
                >
                  <option value="">No folder</option>
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div>
              <div className="flex items-end justify-between gap-3">
                <Label htmlFor={`${id}-code`}>
                  {bodyWording(form.language).label}
                </Label>
                {/* Format becomes Undo format until the code is edited again
                (docs/adr/0080). Off for a language it doesn't cover, with
                the reason under the code box. */}
                {beforeFormat !== null ? (
                  <button
                    onClick={handleUndoFormat}
                    className="mb-1 text-xs text-accent-text hover:text-fg px-2 py-0.5"
                  >
                    ↶ Undo format
                  </button>
                ) : (
                  showsFormat(form.language) && (
                    // While it downloads it's aria-disabled, not disabled:
                    // Chrome moves focus off a button that becomes disabled,
                    // so a keyboard user who pressed it would land on the
                    // page behind the form. The same button turns into Undo
                    // format, and keeps focus through that too.
                    <button
                      // eslint-disable-next-line no-restricted-syntax -- Format is off with no code or a language it can't do. Both change while you're in the code box or the language list, never while Format has focus.
                      disabled={formatOff !== null || !form.code.trim()}
                      onClick={handleFormat}
                      {...unavailableButton(formatting)}
                      aria-describedby={
                        formatOff ? `${id}-format-off` : undefined
                      }
                      className="mb-1 text-xs text-accent-text hover:text-fg px-2 py-0.5 disabled:opacity-40 disabled:hover:text-accent-text aria-disabled:opacity-40"
                    >
                      {formatting ? "Formatting..." : "{ } Format"}
                    </button>
                  )
                )}
              </div>
              <textarea
                id={`${id}-code`}
                placeholder={bodyWording(form.language).placeholder}
                value={form.code}
                readOnly={formatting}
                onChange={(e) => {
                  setForm((f) => ({ ...f, code: e.target.value }));
                  setBeforeFormat(null);
                  setFormatNote(null);
                }}
                rows={8}
                className="w-full bg-surface-raised text-fg rounded-box px-4 py-2.5 text-sm font-mono outline-none focus:ring-1 focus:ring-focus resize-none"
              />
              {formatNote?.kind === "error" ? (
                <p role="alert" className="mt-2 text-xs text-danger-text">
                  {formatNote.text}
                </p>
              ) : formatNote?.kind === "info" ? (
                <p role="status" className="mt-2 text-xs text-fg-subtle">
                  {formatNote.text}
                </p>
              ) : (
                formatOff &&
                showsFormat(form.language) &&
                beforeFormat === null && (
                  <p
                    id={`${id}-format-off`}
                    className="mt-2 text-xs text-fg-subtle"
                  >
                    {formatOff}
                  </p>
                )
              )}
            </div>

            <div>
              <Label htmlFor={`${id}-description`}>
                Description (optional)
              </Label>
              <div className="relative">
                <input
                  id={`${id}-description`}
                  type="text"
                  placeholder="Or let Claude write one"
                  maxLength={SNIPPET_LIMITS.description}
                  value={form.description}
                  readOnly={generating}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, description: e.target.value }))
                  }
                  className="w-full bg-surface-raised text-fg rounded-box px-4 py-2.5 pr-28 text-sm outline-none focus:ring-1 focus:ring-focus"
                />
                {/* aria-disabled while it writes, not disabled, for the same
                reason as Format: Chrome moves focus off a button that
                becomes disabled (docs/adr/0081). */}
                <button
                  // eslint-disable-next-line no-restricted-syntax -- Generate is off with no code, which changes while you're in the code box, never while Generate has focus.
                  disabled={!form.code}
                  onClick={handleGenerateDescription}
                  {...unavailableButton(generating)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-accent-text hover:text-fg px-2 py-1 disabled:opacity-40 aria-disabled:opacity-40"
                >
                  {generating ? "Writing..." : "✦ Generate"}
                </button>
              </div>
              {describeError && (
                <p role="alert" className="mt-2 text-xs text-danger-text">
                  {describeError}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor={`${id}-tags`}>Tags, separated by commas</Label>
              <input
                id={`${id}-tags`}
                type="text"
                placeholder="react, hooks, auth"
                value={form.tags}
                onChange={(e) =>
                  setForm((f) => ({ ...f, tags: e.target.value }))
                }
                className="w-full bg-surface-raised text-fg rounded-box px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-focus"
              />
            </div>

            {/* The bar sticks to the bottom of the scroll area while the form
            scrolls under it, so Save and Delete are always in reach
            (docs/adr/0077). The negative margins take its background and
            its line to the form's edges. A failed save or delete shows its
            error in the bar, above the buttons: you can press them without
            scrolling, so an error at the end of the form would be out of
            sight, behind the bar. */}
            <div className="sticky bottom-0 -mx-4 px-4 sm:-mx-6 sm:px-6 py-3 bg-surface border-t border-line space-y-3">
              {(error ?? del.error) && (
                <p
                  role="alert"
                  className="text-sm text-danger-text bg-danger-soft/60 border border-danger-line rounded-box px-4 py-3"
                >
                  {error ?? del.error}
                </p>
              )}

              {/* Deleting throws away unsaved edits too, which is what you'd want. */}
              <div className="flex items-center justify-end gap-3">
                {editing && (
                  <button
                    onClick={del.press}
                    {...unavailableButton(del.deleting || saving)}
                    className={`mr-auto px-2 py-2 text-sm transition ${
                      del.armed
                        ? "text-danger-text"
                        : "text-fg-subtle hover:text-danger-text"
                    }`}
                  >
                    {del.label}
                  </button>
                )}
                <button
                  onClick={onClose}
                  className="px-4 py-2 text-sm text-fg-subtle hover:text-fg transition"
                >
                  Cancel
                </button>
                <button
                  // eslint-disable-next-line no-restricted-syntax -- Nothing to save changes while you're in a field, never while Save has focus.
                  disabled={nothingToSave}
                  onClick={handleSubmit}
                  {...unavailableButton(busy)}
                  className="px-4 py-2 text-sm case-control bg-accent text-accent-fg shadow-press rounded-box hover:bg-accent-hover transition disabled:opacity-50 disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:cursor-not-allowed"
                >
                  {saving
                    ? "Saving..."
                    : editing
                      ? "Save changes"
                      : "Save snippet"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Label({
  htmlFor,
  children,
}: {
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="block text-xs text-fg-subtle mb-1.5">
      {children}
    </label>
  );
}

function Select({
  id,
  value,
  onChange,
  children,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-surface-raised text-fg rounded-box px-4 py-2.5 pr-10 text-sm outline-none focus:ring-1 focus:ring-focus appearance-none"
      >
        {children}
      </select>
      <svg
        aria-hidden="true"
        className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-fg-subtle pointer-events-none"
        viewBox="0 0 20 20"
        fill="currentColor"
      >
        <path
          fillRule="evenodd"
          d="M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 111.08 1.04l-4.25 4.4a.75.75 0 01-1.08 0l-4.25-4.4a.75.75 0 01.02-1.06z"
          clipRule="evenodd"
        />
      </svg>
    </div>
  );
}
