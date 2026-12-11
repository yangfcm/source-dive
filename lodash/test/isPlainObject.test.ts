// @ts-expect-error -- the project has no @types/node; Vitest runs in Node.
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { isPlainObject } from "../src/index";

describe("isPlainObject", () => {
  it("accepts objects created by Object or with a null prototype", () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject({ x: 0, y: 0 })).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
    expect(isPlainObject(Object.create(Object.prototype))).toBe(true);
  });

  it("rejects class instances and objects with another prototype", () => {
    class Foo {
      a = 1;
    }
    expect(isPlainObject(new Foo())).toBe(false);
    expect(isPlainObject(Object.create({}))).toBe(false);
  });

  it("rejects arrays, built-ins and primitives", () => {
    expect(isPlainObject([1, 2, 3])).toBe(false);
    expect(isPlainObject(new Date())).toBe(false);
    expect(isPlainObject(Math)).toBe(false);
    expect(isPlainObject(null)).toBe(false);
    expect(isPlainObject("a")).toBe(false);
  });

  it("looks past a fake Symbol.toStringTag", () => {
    expect(isPlainObject({ [Symbol.toStringTag]: "Array" })).toBe(true);
  });

  it("accepts a plain object from another realm", () => {
    const foreign = runInNewContext("({ a: 1 })");
    expect(Object.getPrototypeOf(foreign).constructor === Object).toBe(false);
    expect(isPlainObject(foreign)).toBe(true);
  });
});
