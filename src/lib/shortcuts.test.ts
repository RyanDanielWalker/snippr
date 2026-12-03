import { describe, expect, it } from "vitest";
import {
  isApplePlatform,
  isTypingTarget,
  shortcutFor,
  type KeyPress,
  type ShortcutContext,
} from "./shortcuts";

function press(key: string, extra: Partial<KeyPress> = {}): KeyPress {
  return {
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...extra,
  };
}

const mac: ShortcutContext = { typing: false, dialogOpen: false, apple: true };
const windows: ShortcutContext = { ...mac, apple: false };

describe("shortcutFor", () => {
  it("opens the palette with ⌘K on a Mac and Ctrl+K elsewhere", () => {
    expect(shortcutFor(press("k", { metaKey: true }), mac)).toBe("palette");
    expect(shortcutFor(press("k", { ctrlKey: true }), windows)).toBe("palette");
    // Caps Lock on.
    expect(shortcutFor(press("K", { metaKey: true }), mac)).toBe("palette");
  });

  it("leaves Ctrl+K alone on a Mac and ⌘K elsewhere", () => {
    // Ctrl+K on a Mac deletes to the end of the line in a text box.
    expect(shortcutFor(press("k", { ctrlKey: true }), mac)).toBeNull();
    expect(shortcutFor(press("k", { metaKey: true }), windows)).toBeNull();
    expect(
      shortcutFor(press("k", { metaKey: true, shiftKey: true }), mac),
    ).toBeNull();
    expect(
      shortcutFor(press("k", { metaKey: true, altKey: true }), mac),
    ).toBeNull();
  });

  it("opens the palette from a text box, but no single key does", () => {
    const typing = { ...mac, typing: true };
    expect(shortcutFor(press("k", { metaKey: true }), typing)).toBe("palette");
    expect(shortcutFor(press("n"), typing)).toBeNull();
    expect(shortcutFor(press("/"), typing)).toBeNull();
    expect(shortcutFor(press("?", { shiftKey: true }), typing)).toBeNull();
  });

  it("knows /, N, and ?", () => {
    expect(shortcutFor(press("/"), mac)).toBe("search");
    expect(shortcutFor(press("n"), mac)).toBe("new");
    expect(shortcutFor(press("N"), mac)).toBe("new");
    expect(shortcutFor(press("?", { shiftKey: true }), mac)).toBe("shortcuts");
    // "/" is Shift+7 on a German keyboard.
    expect(shortcutFor(press("/", { shiftKey: true }), mac)).toBe("search");
  });

  it("leaves single keys with a modifier alone", () => {
    expect(shortcutFor(press("N", { shiftKey: true }), mac)).toBeNull();
    expect(shortcutFor(press("n", { metaKey: true }), mac)).toBeNull();
    expect(shortcutFor(press("n", { ctrlKey: true }), windows)).toBeNull();
    expect(shortcutFor(press("/", { altKey: true }), mac)).toBeNull();
  });

  it("does nothing while a dialog is open", () => {
    const dialog = { ...mac, dialogOpen: true };
    expect(shortcutFor(press("k", { metaKey: true }), dialog)).toBeNull();
    expect(shortcutFor(press("n"), dialog)).toBeNull();
  });

  it("ignores held keys, half-typed characters, and handled presses", () => {
    expect(shortcutFor(press("n", { repeat: true }), mac)).toBeNull();
    expect(shortcutFor(press("n", { isComposing: true }), mac)).toBeNull();
    expect(shortcutFor(press("n", { keyCode: 229 }), mac)).toBeNull();
    expect(shortcutFor(press("/", { defaultPrevented: true }), mac)).toBeNull();
  });

  it("ignores every other key", () => {
    expect(shortcutFor(press("j"), mac)).toBeNull();
    expect(shortcutFor(press("Enter"), mac)).toBeNull();
    expect(shortcutFor(press("Escape"), mac)).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it("counts text boxes, lists, and editable text", () => {
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "textarea" })).toBe(true);
    expect(isTypingTarget({ tagName: "SELECT" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(
      true,
    );
  });

  it("doesn't count buttons, the page, or nothing", () => {
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget({ tagName: "BODY", isContentEditable: false })).toBe(
      false,
    );
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("isApplePlatform", () => {
  it("tells a Mac, iPhone, or iPad from Windows, Linux, and Android", () => {
    expect(
      isApplePlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
      ),
    ).toBe(true);
    expect(
      isApplePlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"),
    ).toBe(true);
    expect(
      isApplePlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131"),
    ).toBe(false);
    expect(isApplePlatform("Mozilla/5.0 (X11; Linux x86_64)")).toBe(false);
    expect(
      isApplePlatform("Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/131"),
    ).toBe(false);
  });
});
