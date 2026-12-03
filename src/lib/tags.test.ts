import { describe, expect, it } from "vitest";
import { uniqueTags } from "./tags";

describe("uniqueTags", () => {
  it("drops a repeat and keeps the first one where it was", () => {
    expect(uniqueTags(["react", "hooks", "react"])).toEqual(["react", "hooks"]);
  });

  it("leaves a list with no repeats as it is", () => {
    expect(uniqueTags(["sql", "postgres"])).toEqual(["sql", "postgres"]);
    expect(uniqueTags([])).toEqual([]);
  });

  it("treats a different case as a different tag", () => {
    expect(uniqueTags(["React", "react"])).toEqual(["React", "react"]);
  });
});
