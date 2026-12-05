// What the fake Claude answers, for the specs that check it
// (scripts/fake-claude.mjs, ADR 0090).
//
// A copy, not an import. Playwright loads specs as CommonJS, and the fake
// uses `import.meta` to tell whether it was started as a script, which only
// works in an ES module. playwright.config.ts copies the fake's port for the
// same reason. scripts/fake-claude.test.ts checks that the copy matches.
//
// Not a spec (the name doesn't end in .spec.ts), so Playwright doesn't run
// it as one.

/** The sentence the fake answers every describe prompt with. */
export const FAKE_DESCRIPTION = "Waits for a pause before running a function.";
