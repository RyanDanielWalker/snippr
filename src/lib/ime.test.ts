import { describe, expect, it } from "vitest";
import { isImeKey } from "./ime";

describe("isImeKey", () => {
  it("is true for a key pressed during a composition", () => {
    expect(isImeKey({ isComposing: true, keyCode: 13 })).toBe(true);
  });

  it("is true for Safari's confirming Enter, which only has keyCode 229", () => {
    expect(isImeKey({ isComposing: false, keyCode: 229 })).toBe(true);
  });

  it("is false for an ordinary Enter or Escape", () => {
    expect(isImeKey({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeKey({ isComposing: false, keyCode: 27 })).toBe(false);
    expect(isImeKey({})).toBe(false);
  });
});
