import { describe, expect, it } from "vitest";
import { isTypedArray } from "../src/index";

describe("isTypedArray", () => {
  it("accepts every kind of typed array", () => {
    expect(isTypedArray(new Uint8Array(2))).toBe(true);
    expect(isTypedArray(new Float64Array(2))).toBe(true);
    expect(isTypedArray(new BigInt64Array(2))).toBe(true);
  });

  it("rejects arrays, buffers and views that aren't typed arrays", () => {
    expect(isTypedArray([])).toBe(false);
    expect(isTypedArray(new ArrayBuffer(8))).toBe(false);
    expect(isTypedArray(new DataView(new ArrayBuffer(8)))).toBe(false);
  });

  it("can't be fooled by Symbol.toStringTag", () => {
    const fake = { length: 0, [Symbol.toStringTag]: "Uint8Array" };
    expect(isTypedArray(fake)).toBe(false);
  });
});
