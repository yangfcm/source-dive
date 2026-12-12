import { describe, expect, it } from "vitest";
import { isArguments } from "../src/index";

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("isArguments", () => {
  it("accepts an arguments object", () => {
    expect(isArguments(toArgs(1, 2))).toBe(true);
  });

  it("rejects arrays and other array-likes", () => {
    expect(isArguments([1, 2, 3])).toBe(false);
    expect(isArguments({ length: 0 })).toBe(false);
  });

  it("can't be fooled by Symbol.toStringTag", () => {
    const fake = { length: 0, [Symbol.toStringTag]: "Arguments" };
    expect(isArguments(fake)).toBe(false);
  });
});
