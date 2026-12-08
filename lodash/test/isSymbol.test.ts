import { describe, expect, it } from "vitest";
import { isSymbol } from "../src/index";

describe("isSymbol", () => {
  it("accepts symbol primitives and boxed symbols", () => {
    expect(isSymbol(Symbol("s"))).toBe(true);
    expect(isSymbol(Symbol.iterator)).toBe(true);
    expect(isSymbol(Object(Symbol("s")))).toBe(true);
  });

  it("rejects everything else", () => {
    expect(isSymbol("abc")).toBe(false);
    expect(isSymbol(null)).toBe(false);
    expect(isSymbol({})).toBe(false);
  });

  it("can't be fooled by Symbol.toStringTag", () => {
    expect(isSymbol({ [Symbol.toStringTag]: "Symbol" })).toBe(false);
  });
});
