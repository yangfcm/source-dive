import { describe, expect, it } from "vitest";
import { isNil } from "../src/index";

describe("isNil", () => {
  it("accepts null and undefined", () => {
    expect(isNil(null)).toBe(true);
    expect(isNil(undefined)).toBe(true);
  });

  it("rejects the other falsey values", () => {
    expect(isNil(NaN)).toBe(false);
    expect(isNil(0)).toBe(false);
    expect(isNil("")).toBe(false);
    expect(isNil(false)).toBe(false);
  });
});
