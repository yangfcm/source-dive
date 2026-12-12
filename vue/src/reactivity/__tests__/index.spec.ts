import { describe, expect, it } from "vitest";
import pkg from "../../../package.json" with { type: "json" };
import { version } from "../../index";
import * as compilerCore from "../../compiler-core";
import * as reactivity from "..";
import * as runtimeCore from "../../runtime-core";
import * as runtimeDom from "../../runtime-dom";

describe("project setup", () => {
  it("replaces __DEV__ with true under test", () => {
    expect(__DEV__).toBe(true);
  });

  it("exports version from the entry, defined in runtime-core", () => {
    expect(version).toBe(pkg.version);
    expect(runtimeDom.version).toBe(runtimeCore.version);
  });

  it("has one loadable folder per official package", () => {
    for (const mod of [reactivity, runtimeCore, runtimeDom, compilerCore]) {
      expect(mod).toBeTypeOf("object");
    }
  });
});
