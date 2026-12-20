import { describe, expect, it } from "vitest";
import { forEach } from "../src/index";

describe("forEach", () => {
  it("walks an array by index and returns the array itself", () => {
    const array = [1, 2];
    const calls: unknown[][] = [];
    const result = forEach(array, (value, index, collection) => {
      calls.push([value, index, collection]);
    });
    expect(calls).toEqual([
      [1, 0, array],
      [2, 1, array],
    ]);
    expect(result).toBe(array);
  });

  it("walks an object by its own enumerable keys", () => {
    const object = { a: 1, b: 2 };
    const calls: unknown[][] = [];
    forEach(object, (value, key, collection) => {
      calls.push([value, key, collection]);
    });
    expect(calls).toEqual([
      [1, "a", object],
      [2, "b", object],
    ]);
  });

  it("returns null and undefined without calling the iteratee", () => {
    let called = false;
    expect(forEach(null, () => (called = true))).toBe(null);
    expect(forEach(undefined, () => (called = true))).toBe(undefined);
    expect(called).toBe(false);
  });
});
