import { describe, expect, it } from "vitest";
import { LAST_USED_EVERY_MS, shouldRecordUse } from "./token-last-used";

const nine = new Date("2026-12-06T09:00:00.000Z");
const later = (ms: number) => new Date(nine.getTime() + ms);

describe("shouldRecordUse", () => {
  it("writes for a token that has never been used", () => {
    expect(shouldRecordUse(null, nine)).toBe(true);
  });

  it("writes nothing within the hour", () => {
    expect(shouldRecordUse(nine, nine)).toBe(false);
    expect(shouldRecordUse(nine, later(40 * 60 * 1000))).toBe(false);
  });

  it("writes nothing at exactly an hour, only after it", () => {
    expect(shouldRecordUse(nine, later(LAST_USED_EVERY_MS))).toBe(false);
    expect(shouldRecordUse(nine, later(LAST_USED_EVERY_MS + 1))).toBe(true);
  });

  it("writes once the last use is days old", () => {
    expect(shouldRecordUse(nine, later(3 * 24 * 60 * 60 * 1000))).toBe(true);
  });

  // A server clock a little behind the one that wrote the time shouldn't
  // turn every request into a write.
  it("writes nothing when the stored time is ahead of now", () => {
    expect(shouldRecordUse(later(5 * 60 * 1000), nine)).toBe(false);
  });
});
