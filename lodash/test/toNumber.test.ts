import { describe, expect, it } from "vitest";
import { toNumber } from "../src/index";

describe("toNumber", () => {
  it("returns numbers unchanged", () => {
    expect(toNumber(3.2)).toBe(3.2);
    expect(toNumber(Number.MIN_VALUE)).toBe(5e-324);
    expect(toNumber(Infinity)).toBe(Infinity);
  });

  it("parses numeric strings, trimming whitespace", () => {
    expect(toNumber("3.2")).toBe(3.2);
    expect(toNumber(" 12\n")).toBe(12);
  });

  it("parses binary and octal strings, rejects signed hex", () => {
    expect(toNumber("0b101")).toBe(5);
    expect(toNumber("0o17")).toBe(15);
    expect(toNumber("-0x1f")).toBeNaN();
  });

  it("returns NaN for symbols instead of throwing", () => {
    expect(toNumber(Symbol("s"))).toBeNaN();
    expect(toNumber(Object(Symbol("s")))).toBeNaN();
  });

  it("unwraps objects through valueOf", () => {
    expect(toNumber({ valueOf: () => 42 })).toBe(42);
    expect(toNumber([])).toBe(0);
    expect(toNumber(null)).toBe(0);
    expect(toNumber(undefined)).toBeNaN();
  });

  it("throws on BigInt, like the original", () => {
    expect(() => toNumber(10n)).toThrow(TypeError);
  });
});
