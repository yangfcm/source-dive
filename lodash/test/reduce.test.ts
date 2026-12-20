import { describe, expect, it } from "vitest";
import { reduce } from "../src/index";

describe("reduce", () => {
  it("folds an array from an initial value", () => {
    expect(reduce([1, 2, 3], (sum, n) => sum + n, 0)).toBe(6);
  });

  it("starts from the first value when no accumulator is given", () => {
    let calls = 0;
    const sum = reduce([1, 2, 3], (total, n) => {
      calls++;
      return total + n;
    });
    expect(sum).toBe(6);
    expect(calls).toBe(2);
  });

  it("treats an explicit undefined as the initial value", () => {
    let calls = 0;
    const sum = reduce(
      [1, 2],
      (total: number | undefined, n) => {
        calls++;
        return (total ?? 0) + n;
      },
      undefined,
    );
    expect(sum).toBe(3);
    expect(calls).toBe(2);
  });

  it("folds an object with its keys", () => {
    const result = reduce(
      { a: 1, b: 2, c: 1 },
      (groups, value, key) => {
        (groups[value] ||= []).push(key);
        return groups;
      },
      {} as Record<number, string[]>,
    );
    expect(result).toEqual({ 1: ["a", "c"], 2: ["b"] });
  });

  it("returns the accumulator for empty and missing collections", () => {
    const add = (a: number, b: number) => a + b;
    expect(reduce([] as number[], add)).toBe(undefined);
    expect(reduce(null, add, 5)).toBe(5);
  });
});
