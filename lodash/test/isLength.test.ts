import { describe, expect, it } from "vitest";
import { isLength } from "../src/index";

describe("isLength", () => {
  it("accepts integers from 0 to MAX_SAFE_INTEGER", () => {
    expect(isLength(0)).toBe(true);
    expect(isLength(3)).toBe(true);
    expect(isLength(Number.MAX_SAFE_INTEGER)).toBe(true);
  });

  it("rejects fractions, negatives, infinities and unsafe integers", () => {
    expect(isLength(Number.MIN_VALUE)).toBe(false);
    expect(isLength(-1)).toBe(false);
    expect(isLength(Infinity)).toBe(false);
    expect(isLength(2 ** 53)).toBe(false);
  });

  it("doesn't convert: a numeric string isn't a length", () => {
    expect(isLength("3")).toBe(false);
  });
});
