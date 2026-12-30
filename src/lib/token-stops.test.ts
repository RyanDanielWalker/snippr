import { describe, expect, it } from "vitest";
import { UNUSED_DAYS, tokenHasStopped, tokenStopsAt } from "./token-stops";

const made = new Date("2026-10-21T12:00:00.000Z");
const used = new Date("2027-03-01T09:30:00.000Z");

describe("tokenStopsAt", () => {
  // docs/adr/0104, decision 2. Changing this ends or revives real tokens.
  it("gives a token 90 days", () => {
    expect(UNUSED_DAYS).toBe(90);
  });

  it("counts from the day it was made if it's never been used", () => {
    expect(tokenStopsAt({ createdAt: made, lastUsedAt: null })).toEqual(
      new Date("2027-01-19T12:00:00.000Z"),
    );
  });

  it("counts from the last use, however long ago it was made", () => {
    expect(tokenStopsAt({ createdAt: made, lastUsedAt: used })).toEqual(
      new Date("2027-05-30T09:30:00.000Z"),
    );
  });
});

describe("tokenHasStopped", () => {
  const token = { createdAt: made, lastUsedAt: used };
  const stops = tokenStopsAt(token).getTime();

  it("is false until a moment before, and true from the moment itself", () => {
    expect(tokenHasStopped(token, new Date(stops - 1))).toBe(false);
    expect(tokenHasStopped(token, new Date(stops))).toBe(true);
    expect(tokenHasStopped(token, new Date(stops + 1))).toBe(true);
  });
});
