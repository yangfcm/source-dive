import { describe, expect, it } from "vitest";
import { isEmpty } from "../src/index";

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("isEmpty", () => {
  it("treats null, undefined and other primitives as empty", () => {
    expect(isEmpty(null)).toBe(true);
    expect(isEmpty(undefined)).toBe(true);
    expect(isEmpty(true)).toBe(true);
    expect(isEmpty(1)).toBe(true);
    expect(isEmpty(NaN)).toBe(true);
  });

  it("checks the length of strings, arrays, typed arrays and arguments", () => {
    expect(isEmpty("")).toBe(true);
    expect(isEmpty("a")).toBe(false);
    expect(isEmpty([])).toBe(true);
    expect(isEmpty([1])).toBe(false);
    expect(isEmpty(new Uint8Array(0))).toBe(true);
    expect(isEmpty(toArgs())).toBe(true);
    expect(isEmpty(toArgs(1))).toBe(false);
  });

  it("checks the length of jQuery-like collections", () => {
    expect(isEmpty({ length: 0, splice: Array.prototype.splice })).toBe(true);
  });

  it("checks the own enumerable keys of other objects", () => {
    expect(isEmpty({})).toBe(true);
    expect(isEmpty({ a: 1 })).toBe(false);
    expect(isEmpty(Object.create({ a: 1 }))).toBe(true);
    expect(isEmpty({ length: 0 })).toBe(false);
  });

  it("checks the size of maps and sets", () => {
    expect(isEmpty(new Map())).toBe(true);
    expect(isEmpty(new Map([["a", 1]]))).toBe(false);
    expect(isEmpty(new Set())).toBe(true);
    expect(isEmpty(new Set([1]))).toBe(false);
  });

  it("ignores constructor on a prototype object", () => {
    function Foo() {}
    Foo.prototype = { constructor: Foo };
    expect(isEmpty(Foo.prototype)).toBe(true);
    Foo.prototype.greet = () => "hi";
    expect(isEmpty(Foo.prototype)).toBe(false);
  });
});
