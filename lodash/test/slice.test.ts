import { describe, expect, it } from "vitest";
import { slice } from "../src/index";

describe("slice", () => {
  it("slices from start up to, not including, end", () => {
    expect(slice([1, 2, 3, 4], 1, 3)).toEqual([2, 3]);
  });

  it("copies the whole array by default", () => {
    const input = [1, 2, 3];
    const result = slice(input);
    expect(result).toEqual([1, 2, 3]);
    expect(result).not.toBe(input);
  });

  it("counts negative positions from the end", () => {
    expect(slice([1, 2, 3, 4], -2)).toEqual([3, 4]);
    expect(slice([1, 2, 3, 4], 0, -1)).toEqual([1, 2, 3]);
  });

  it("clamps positions that fall outside the array", () => {
    expect(slice([1, 2, 3], -10)).toEqual([1, 2, 3]);
    expect(slice([1, 2, 3], 1, 10)).toEqual([2, 3]);
    expect(slice([1, 2, 3], 2, 1)).toEqual([]);
  });

  it("truncates fractional positions", () => {
    expect(slice([1, 2, 3, 4], 1.5)).toEqual([2, 3, 4]);
  });

  it("returns a dense array, unlike Array.prototype.slice", () => {
    const sparse = [1, , 3];
    expect(1 in slice(sparse)).toBe(true);
    expect(1 in sparse.slice()).toBe(false);
  });

  it("never throws on a bad position", () => {
    expect(slice([1, 2, 3], Symbol("s") as unknown as number)).toEqual([1, 2, 3]);
  });

  it("accepts array-likes such as strings", () => {
    expect(slice("abcd", 1, 3)).toEqual(["b", "c"]);
  });

  it("returns [] for null and undefined", () => {
    expect(slice(null)).toEqual([]);
    expect(slice(undefined)).toEqual([]);
  });
});

describe("slice as an iteratee", () => {
  const sliceIteratee = slice as unknown as (
    value: number[],
    index: number,
    array: number[][],
  ) => number[];

  it("copies each element when map calls it", () => {
    expect([[1, 2], [3, 4]].map(sliceIteratee)).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });
});
