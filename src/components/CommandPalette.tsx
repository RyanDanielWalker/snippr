"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useDialogFocus } from "@/components/useDialogFocus";
import {
  filterCommands,
  PALETTE_GROUPS,
  stepIndex,
  type PaletteCommand,
} from "@/lib/command-palette";
import { SEARCH_QUERY_MAX } from "@/lib/field-limits";
import { shortcutFor } from "@/lib/shortcuts";
import { unavailableButton } from "@/lib/unavailable-button";
import { isImeKey } from "@/lib/ime";

/**
 * The command palette (docs/adr/0086): a dialog near the top of the screen
 * with a text box and the commands that match what's typed in it, under a
 * heading per group.
 *
 * The keyboard follows the ARIA *combobox* pattern: focus stays in the text
 * box the whole time, and the arrow keys move a highlight through the list
 * instead of moving focus. The text box's `aria-activedescendant` names the
 * highlighted row, which is how a screen reader knows to read it. So you can
 * type "deb", press Down twice, keep typing, and Enter runs whatever is
 * highlighted.
 *
 * - Up and Down move the highlight, wrapping at the ends.
 * - Enter runs the highlighted command. A command marked unavailable stays
 *   put and says why in its row.
 * - Escape, ⌘K again, or a click outside closes it. Focus goes back to
 *   whatever had it before, through useDialogFocus.
 *
 * It doesn't run anything itself: `onRun` gets the command, and the palette
 * closes first.
 */
export default function CommandPalette({
  commands,
  apple,
  onRun,
  onClose,
}: {
  commands: PaletteCommand[];
  apple: boolean;
  onRun: (command: PaletteCommand) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useDialogFocus<HTMLInputElement>();
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const rows = filterCommands(commands, query);
  // Typing changes the rows, and the highlight goes back to the first.
  const current = Math.min(active, Math.max(rows.length - 1, 0));
  const optionId = (index: number) => `${listId}-${index}`;

  // The highlighted row stays in sight as the arrows move past the edge.
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${current}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [current]);

  function run(command: PaletteCommand | undefined) {
    if (!command || command.unavailable) return;
    onClose();
    onRun(command);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // Enter also confirms a character being built with an input method,
    // like Japanese kana turning into kanji. That Enter isn't for us.
    if (isImeKey(e.nativeEvent)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      // The arrows would move the caret to the start or end of the text.
      e.preventDefault();
      setActive(
        stepIndex(current, e.key === "ArrowDown" ? 1 : -1, rows.length),
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(rows[current]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (
      shortcutFor(e, { typing: false, dialogOpen: false, apple }) === "palette"
    ) {
      // The same key closes it, so ⌘K toggles.
      e.preventDefault();
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 bg-overlay flex items-start justify-center z-50 p-4 pt-[12vh]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Jump to"
        className="bg-surface-raised border border-line-strong rounded-panel shadow-popover w-full max-w-xl max-h-[70vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          // Ask AI sends what's typed as a search, which has this limit.
          maxLength={SEARCH_QUERY_MAX}
          aria-label="Jump to a snippet, folder, or action"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            rows.length > 0 ? optionId(current) : undefined
          }
          placeholder="Jump to a snippet, folder, or action..."
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={handleKeyDown}
          className="w-full bg-transparent text-fg px-4 py-3.5 outline-none border-b border-line rounded-t-panel"
        />
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Results"
          className="overflow-y-auto py-2"
          // A click on a row mustn't take focus from the text box.
          onMouseDown={(e) => e.preventDefault()}
        >
          {PALETTE_GROUPS.map((group) => {
            const inGroup = rows
              .map((command, index) => ({ command, index }))
              .filter((row) => row.command.group === group);
            if (inGroup.length === 0) return null;
            const headingId = `${listId}-${group.replace(/\W/g, "")}`;
            return (
              <div key={group} role="group" aria-labelledby={headingId}>
                <div
                  id={headingId}
                  role="presentation"
                  className="px-4 pt-2 pb-1 text-xs case-control text-fg-subtle"
                >
                  {group}
                </div>
                {inGroup.map(({ command, index }) => (
                  <div
                    key={command.id}
                    id={optionId(index)}
                    data-index={index}
                    role="option"
                    aria-selected={index === current}
                    {...unavailableButton(Boolean(command.unavailable))}
                    // Moving the mouse highlights a row, but a row scrolling
                    // under a still pointer doesn't.
                    onMouseMove={() => index !== current && setActive(index)}
                    onClick={() => run(command)}
                    className={`flex items-center gap-3 px-4 py-2 text-sm cursor-pointer ${
                      index === current
                        ? "bg-surface-hover text-fg shadow-[inset_3px_0_0_var(--accent)]"
                        : "text-fg-muted"
                    } ${command.unavailable ? "opacity-60 cursor-not-allowed" : ""}`}
                  >
                    <span className="flex-1 min-w-0 truncate">
                      {command.label}
                    </span>
                    {(command.unavailable ?? command.hint) && (
                      <span className="shrink-0 text-xs text-fg-subtle">
                        {command.unavailable ?? command.hint}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <p className="hidden sm:block border-t border-line px-4 py-2 text-xs text-fg-subtle">
          ↑ ↓ to move, Enter to go, Esc to close
        </p>
      </div>
    </div>
  );
}
