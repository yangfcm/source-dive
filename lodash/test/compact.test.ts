import { describe, expect, it } from "vitest";
import { compact } from "../src/index";

describe("compact", () => {
  it("removes falsey values", () => {
    expect(compact([0, 1, false, 2, "", 3])).toEqual([1, 2, 3]);
  });

  it("removes every kind of falsey value", () => {
    expect(compact([null, undefined, NaN, -0, 0n, "a"])).toEqual(["a"]);
  });

  it("returns a new array and leaves the input alone", () => {
    const input = [0, 1];
    const result = compact(input);
    expect(result).not.toBe(input);
    expect(input).toEqual([0, 1]);
  });

  it("accepts array-likes", () => {
    expect(compact({ length: 3, 0: "a", 1: 0, 2: "b" })).toEqual(["a", "b"]);
  });

  it("returns [] for null and undefined", () => {
    expect(compact(null)).toEqual([]);
    expect(compact(undefined)).toEqual([]);
  });
});
