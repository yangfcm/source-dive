import { describe, expect, it } from "vitest";
import { toFinite } from "../src/index";

describe("toFinite", () => {
  it("keeps finite numbers", () => {
    expect(toFinite(3.2)).toBe(3.2);
    expect(toFinite(Number.MIN_VALUE)).toBe(5e-324);
    expect(toFinite("3.2")).toBe(3.2);
  });

  it("turns infinities into the largest finite numbers", () => {
    expect(toFinite(Infinity)).toBe(1.7976931348623157e308);
    expect(toFinite(-Infinity)).toBe(-1.7976931348623157e308);
  });

  it("turns NaN into 0 and keeps -0", () => {
    expect(toFinite(NaN)).toBe(0);
    expect(toFinite(-0)).toBe(-0);
  });
});
