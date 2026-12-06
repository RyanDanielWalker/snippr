/**
 * The hint on a card that can't be dragged (docs/adr/0092).
 *
 * Archived cards stay put (docs/adr/0056), and so do cards in Recently
 * deleted (docs/adr/0067). A visitor who tries to drag one sees a toast that
 * says why and names the button that frees it. These functions decide when a
 * press counts as a drag attempt and what the toast says. The pointer
 * handling lives in `src/components/useDragHint.ts`.
 */

/**
 * How far, in pixels, a mouse has to move with the button held before a
 * press becomes a drag.
 *
 * dnd-kit's sensor uses it as its activation constraint, the rule that
 * decides when a press turns into a drag (`src/components/DashboardClient.tsx`).
 * The hint uses it too, so a card that can't move answers at exactly the
 * point a card that can move would have started to follow the pointer. A
 * click that wobbles 2 pixels stays a click in both.
 */
export const DRAG_DISTANCE = 8;

export type Point = { x: number; y: number };

/**
 * Whether the pointer has gone more than `distance` pixels from where it was
 * pressed, in a straight line. The same test dnd-kit runs for a number
 * `distance`, so the hint and a real drag start at the same spot: 8 pixels
 * across is a press, 9 is a drag, and so is 6 across and 6 down (8.5 pixels).
 */
export function movedPast(
  start: Point,
  now: Point,
  distance = DRAG_DISTANCE,
): boolean {
  return Math.hypot(now.x - start.x, now.y - start.y) > distance;
}

/**
 * Whether a press can start a hint. Only the main button of a mouse or a pen.
 *
 * Touch is left out: on a touch screen a finger moving across a card
 * scrolls the page, and no card drags by touch (docs/adr/0007). A hint there
 * would pop up on every scroll that began on an archived card. A right-click
 * or a middle-click isn't a drag either.
 */
export function startsHint(press: {
  pointerType: string;
  button: number;
  isPrimary: boolean;
}): boolean {
  return press.pointerType !== "touch" && press.button === 0 && press.isPrimary;
}

export const ARCHIVED_HINT =
  "Archived snippets stay put. Unarchive this one to move it.";
export const DELETED_HINT =
  "Deleted snippets can't move. Restore this one first.";

/**
 * What the toast says for this card, or `null` for a card that drags.
 *
 * A snippet can be archived and then deleted. It shows in Recently deleted
 * with a Restore button and no Unarchive, so deleted wins.
 */
export function dragHint(snippet: {
  archivedAt?: string | null;
  deletedAt?: string | null;
}): string | null {
  if (snippet.deletedAt) return DELETED_HINT;
  if (snippet.archivedAt) return ARCHIVED_HINT;
  return null;
}
