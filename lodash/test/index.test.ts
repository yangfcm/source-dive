import { describe, expect, it } from "vitest";
import { VERSION } from "../src/index";

describe("entry", () => {
  it("exports VERSION as a semver string", () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
