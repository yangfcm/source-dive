import { describe, expect, it } from "vitest";
import { getTag } from "../src/.internal/getTag";

const objectToString = Object.prototype.toString;

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("getTag", () => {
  it("tags null and undefined", () => {
    expect(getTag(null)).toBe("[object Null]");
    expect(getTag(undefined)).toBe("[object Undefined]");
  });

  it("returns the built-in tag of each type", () => {
    expect(getTag([])).toBe("[object Array]");
    expect(getTag({})).toBe("[object Object]");
    expect(getTag("a")).toBe("[object String]");
    expect(getTag(1)).toBe("[object Number]");
    expect(getTag(new Date())).toBe("[object Date]");
    expect(getTag(() => {})).toBe("[object Function]");
    expect(getTag(function* () {})).toBe("[object GeneratorFunction]");
    expect(getTag(async () => {})).toBe("[object AsyncFunction]");
    expect(getTag(new Map())).toBe("[object Map]");
    expect(getTag(Symbol("s"))).toBe("[object Symbol]");
    expect(getTag(new Uint8Array(1))).toBe("[object Uint8Array]");
    expect(getTag(toArgs())).toBe("[object Arguments]");
  });

  it("ignores an own Symbol.toStringTag and puts it back", () => {
    const fake = { [Symbol.toStringTag]: "Array" };
    expect(objectToString.call(fake)).toBe("[object Array]");
    expect(getTag(fake)).toBe("[object Object]");
    expect(Object.hasOwn(fake, Symbol.toStringTag)).toBe(true);
    expect(fake[Symbol.toStringTag]).toBe("Array");
  });

  it("ignores an inherited Symbol.toStringTag and leaves no own property", () => {
    const fake = Object.create({ [Symbol.toStringTag]: "Array" });
    expect(getTag(fake)).toBe("[object Object]");
    expect(Object.hasOwn(fake, Symbol.toStringTag)).toBe(false);
  });

  it("keeps a tag it can't overwrite", () => {
    const frozen = Object.freeze({ [Symbol.toStringTag]: "Array" });
    expect(getTag(frozen)).toBe("[object Array]");
  });
});
