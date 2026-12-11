import { describe, expect, it } from "vitest";
import { isObject } from "../src/index";

describe("isObject", () => {
  it("accepts objects, arrays, functions and boxed primitives", () => {
    expect(isObject({})).toBe(true);
    expect(isObject([1, 2, 3])).toBe(true);
    expect(isObject(() => {})).toBe(true);
    expect(isObject(Object("a"))).toBe(true);
  });

  it("rejects null and primitives", () => {
    expect(isObject(null)).toBe(false);
    expect(isObject(undefined)).toBe(false);
    expect(isObject("a")).toBe(false);
    expect(isObject(1)).toBe(false);
  });
});
