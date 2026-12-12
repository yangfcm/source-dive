import { describe, expect, it } from "vitest";
import { isArrayLike } from "../src/index";

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("isArrayLike", () => {
  it("accepts arrays, strings, arguments and objects with a valid length", () => {
    expect(isArrayLike([1, 2, 3])).toBe(true);
    expect(isArrayLike("abc")).toBe(true);
    expect(isArrayLike(toArgs())).toBe(true);
    expect(isArrayLike({ length: 0 })).toBe(true);
  });

  it("rejects functions, even though they have a length", () => {
    expect(isArrayLike((a: number, b: number) => a + b)).toBe(false);
  });

  it("rejects an invalid length and null", () => {
    expect(isArrayLike({ length: -1 })).toBe(false);
    expect(isArrayLike({ length: "3" })).toBe(false);
    expect(isArrayLike(null)).toBe(false);
  });
});
