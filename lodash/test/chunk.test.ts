import { describe, expect, it } from "vitest";
import { chunk } from "../src/index";

describe("chunk", () => {
  it("splits an array into groups of size", () => {
    expect(chunk(["a", "b", "c", "d"], 2)).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("puts the remainder in the last chunk", () => {
    expect(chunk(["a", "b", "c", "d"], 3)).toEqual([["a", "b", "c"], ["d"]]);
  });

  it("uses a size of 1 by default", () => {
    expect(chunk([1, 2, 3])).toEqual([[1], [2], [3]]);
  });

  it("returns [] when size is less than 1", () => {
    expect(chunk([1, 2, 3], 0)).toEqual([]);
    expect(chunk([1, 2, 3], -1)).toEqual([]);
  });

  it("truncates a fractional size", () => {
    expect(chunk([1, 2, 3, 4, 5], 2.9)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("never throws on a bad size", () => {
    expect(chunk([1, 2, 3], Symbol("s") as unknown as number)).toEqual([]);
  });

  it("accepts array-likes such as strings", () => {
    expect(chunk("abcde", 2)).toEqual([["a", "b"], ["c", "d"], ["e"]]);
  });

  it("returns [] for null and undefined", () => {
    expect(chunk(null, 2)).toEqual([]);
    expect(chunk(undefined)).toEqual([]);
  });
});

describe("chunk as an iteratee", () => {
  it("ignores the index when map calls it", () => {
    expect([[1, 2], [3, 4, 5]].map(chunk)).toEqual([
      [[1], [2]],
      [[3], [4], [5]],
    ]);
  });

  it("keeps an explicit size when the third argument is not the collection", () => {
    expect(chunk([1, 2, 3], 2, {})).toEqual([[1, 2], [3]]);
  });
});
