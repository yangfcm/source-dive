import { describe, expect, it } from "vitest";
import { filter } from "../src/index";

describe("filter", () => {
  it("keeps the values the predicate accepts", () => {
    expect(filter([1, 2, 3, 4], (n) => n % 2 == 0)).toEqual([2, 4]);
    expect(filter({ a: 1, b: 2 }, (n) => n > 1)).toEqual([2]);
  });

  it("keeps truthy values when no predicate is given", () => {
    expect(filter([0, 1, "", "a"])).toEqual([1, "a"]);
  });

  it("returns an empty array for null and undefined", () => {
    expect(filter(null)).toEqual([]);
    expect(filter(undefined, () => true)).toEqual([]);
  });
});
