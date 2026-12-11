import { describe, expect, it } from "vitest";
import { isObjectLike } from "../src/index";

describe("isObjectLike", () => {
  it("accepts non-null values whose typeof is 'object'", () => {
    expect(isObjectLike({})).toBe(true);
    expect(isObjectLike([1, 2, 3])).toBe(true);
  });

  it("rejects functions, null and primitives", () => {
    expect(isObjectLike(() => {})).toBe(false);
    expect(isObjectLike(null)).toBe(false);
    expect(isObjectLike("a")).toBe(false);
  });
});
