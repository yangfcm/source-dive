import { describe, expect, it } from "vitest";
import { toInteger } from "../src/index";

describe("toInteger", () => {
  it("truncates toward zero", () => {
    expect(toInteger(3.2)).toBe(3);
    expect(toInteger(-3.7)).toBe(-3);
    expect(toInteger("3.2")).toBe(3);
  });

  it("handles the edges of the number line", () => {
    expect(toInteger(Number.MIN_VALUE)).toBe(0);
    expect(toInteger(Infinity)).toBe(1.7976931348623157e308);
    expect(toInteger(NaN)).toBe(0);
  });
});
