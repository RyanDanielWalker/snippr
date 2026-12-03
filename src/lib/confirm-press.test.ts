import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIRM_MS, confirmPress } from "./confirm-press";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(disarmAfterMs: number | null = CONFIRM_MS) {
  const changes: boolean[] = [];
  const confirm = confirmPress(disarmAfterMs, (armed) => changes.push(armed));
  return { confirm, changes };
}

describe("confirmPress", () => {
  it("arms on the first press and confirms on the second", () => {
    const { confirm, changes } = setup();
    expect(confirm.press()).toBe(false);
    expect(changes).toEqual([true]);
    expect(confirm.press()).toBe(true);
    // Still armed while the work runs.
    expect(changes).toEqual([true]);
  });

  it("disarms after 3 seconds without a second press", () => {
    const { confirm, changes } = setup();
    confirm.press();
    vi.advanceTimersByTime(CONFIRM_MS - 1);
    expect(changes).toEqual([true]);
    vi.advanceTimersByTime(1);
    expect(changes).toEqual([true, false]);
    // So the next press arms again rather than confirming.
    expect(confirm.press()).toBe(false);
  });

  it("doesn't disarm after a confirming press", () => {
    const { confirm, changes } = setup();
    confirm.press();
    confirm.press();
    vi.advanceTimersByTime(CONFIRM_MS * 2);
    expect(changes).toEqual([true]);
  });

  it("waits for disarm() when it has no timer, like a folder's Delete", () => {
    const { confirm, changes } = setup(null);
    confirm.press();
    vi.advanceTimersByTime(60_000);
    expect(changes).toEqual([true]);
    confirm.disarm();
    expect(changes).toEqual([true, false]);
    expect(confirm.press()).toBe(false);
  });

  it("disarms on request, and its timer doesn't fire later", () => {
    const { confirm, changes } = setup();
    confirm.press();
    confirm.disarm();
    confirm.press();
    vi.advanceTimersByTime(CONFIRM_MS - 1);
    // The first arm's timer was stopped, so this is still the second arm.
    expect(changes).toEqual([true, false, true]);
  });

  it("does nothing when disarmed while not armed", () => {
    const { confirm, changes } = setup();
    confirm.disarm();
    expect(changes).toEqual([]);
  });

  it("stops its timer when disposed", () => {
    const { confirm, changes } = setup();
    confirm.press();
    confirm.dispose();
    vi.advanceTimersByTime(CONFIRM_MS);
    expect(changes).toEqual([true]);
  });
});
