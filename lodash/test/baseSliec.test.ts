import { describe, expect, it } from "vitest";
import { baseSlice } from "../src/.internal/baseSlice";

describe("baseSlice", () => {
  it("slices with integer positions", () => {
    expect(baseSlice([1, 2, 3, 4], 1, 3)).toEqual([2, 3]);
  });

  it("resolves negative positions and clamps out-of-range ones", () => {
    expect(baseSlice([1, 2, 3, 4], -2, 4)).toEqual([3, 4]);
    expect(baseSlice([1, 2, 3], 0, 10)).toEqual([1, 2, 3]);
    expect(baseSlice([1, 2, 3], 2, 1)).toEqual([]);
  });
});
