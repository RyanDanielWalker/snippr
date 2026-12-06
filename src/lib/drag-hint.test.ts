import { describe, expect, it } from "vitest";
import {
  ARCHIVED_HINT,
  DELETED_HINT,
  DRAG_DISTANCE,
  dragHint,
  movedPast,
  startsHint,
} from "./drag-hint";

describe("movedPast", () => {
  const start = { x: 100, y: 100 };

  it("is false for a press that hasn't moved", () => {
    expect(movedPast(start, start)).toBe(false);
  });

  // dnd-kit starts a drag only past the distance, not on it, so a press
  // that lands exactly 8 pixels away is still a press.
  it("is false at exactly the distance, and true one pixel past it", () => {
    expect(movedPast(start, { x: 108, y: 100 })).toBe(false);
    expect(movedPast(start, { x: 109, y: 100 })).toBe(true);
  });

  it("counts any direction, left and up included", () => {
    expect(movedPast(start, { x: 91, y: 100 })).toBe(true);
    expect(movedPast(start, { x: 100, y: 91 })).toBe(true);
  });

  // Measured in a straight line: 6 across and 6 down is about 8.5 pixels,
  // though neither direction alone passes 8.
  it("measures diagonals as a straight line", () => {
    expect(movedPast(start, { x: 106, y: 106 })).toBe(true);
    expect(movedPast(start, { x: 105, y: 105 })).toBe(false);
  });

  it("takes another distance when given one", () => {
    expect(movedPast(start, { x: 103, y: 100 }, 2)).toBe(true);
  });

  it("defaults to the sensor's distance", () => {
    expect(DRAG_DISTANCE).toBe(8);
  });
});

describe("startsHint", () => {
  const mouse = { pointerType: "mouse", button: 0, isPrimary: true };

  it("starts on the main button of a mouse or a pen", () => {
    expect(startsHint(mouse)).toBe(true);
    expect(startsHint({ ...mouse, pointerType: "pen" })).toBe(true);
  });

  // A finger moving across a card is a scroll (docs/adr/0007).
  it("never starts on touch", () => {
    expect(startsHint({ ...mouse, pointerType: "touch" })).toBe(false);
  });

  it("ignores the right and middle buttons", () => {
    expect(startsHint({ ...mouse, button: 2 })).toBe(false);
    expect(startsHint({ ...mouse, button: 1 })).toBe(false);
  });

  it("ignores a second pointer", () => {
    expect(startsHint({ ...mouse, isPrimary: false })).toBe(false);
  });
});

describe("dragHint", () => {
  it("says nothing for a card that drags", () => {
    expect(dragHint({ archivedAt: null, deletedAt: null })).toBeNull();
    expect(dragHint({})).toBeNull();
  });

  it("names Unarchive on an archived card", () => {
    expect(dragHint({ archivedAt: "2026-12-01T00:00:00.000Z" })).toBe(
      ARCHIVED_HINT,
    );
    expect(ARCHIVED_HINT).toMatch(/Unarchive/);
  });

  it("names Restore on a deleted card", () => {
    expect(dragHint({ deletedAt: "2026-12-01T00:00:00.000Z" })).toBe(
      DELETED_HINT,
    );
    expect(DELETED_HINT).toMatch(/Restore/);
  });

  // Its card shows Restore and no Unarchive, so the hint names Restore.
  it("treats an archived snippet that was then deleted as deleted", () => {
    expect(
      dragHint({
        archivedAt: "2026-12-01T00:00:00.000Z",
        deletedAt: "2026-12-02T00:00:00.000Z",
      }),
    ).toBe(DELETED_HINT);
  });

  it("has no em dashes in its copy", () => {
    expect(ARCHIVED_HINT + DELETED_HINT).not.toMatch(/—/);
  });
});
