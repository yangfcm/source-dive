import { describe, expect, it } from "vitest";
import { chunk, identity, map } from "../src/index";

describe("map", () => {
  it("maps arrays and objects to a new array", () => {
    expect(map([1, 2, 3], (n) => n * 3)).toEqual([3, 6, 9]);
    expect(map({ a: 4, b: 8 }, (n) => n * 3)).toEqual([12, 24]);
    expect(map({ a: 4, b: 8 }, (_n, key) => key)).toEqual(["a", "b"]);
  });

  it("walks array-likes by index", () => {
    expect(map("ab", (char) => char.toUpperCase())).toEqual(["A", "B"]);
    expect(map({ 0: "x", length: 1 }, (value) => value)).toEqual(["x"]);
  });

  it("visits the holes of a sparse array", () => {
    let calls = 0;
    const result = map([1, , 3], (value) => {
      calls++;
      return value;
    });
    expect(calls).toBe(3);
    expect(result).toEqual([1, undefined, 3]);
    expect(1 in result).toBe(true);
  });

  it("uses identity when no iteratee is given", () => {
    expect(identity(1)).toBe(1);
    expect(map([1, 2])).toEqual([1, 2]);
    expect(map({ a: 1 })).toEqual([1]);
  });

  it("keeps chunk's guard working as an iteratee", () => {
    expect(map([[1, 2, 3], [4, 5]], chunk)).toEqual([
      [[1], [2], [3]],
      [[4], [5]],
    ]);
  });

  it("returns an empty array for null and undefined", () => {
    expect(map(null, (n) => n)).toEqual([]);
    expect(map(undefined)).toEqual([]);
  });
});
