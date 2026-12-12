import { describe, expect, it } from "vitest";
import { reactive } from "../reactive";

describe("reactive", () => {
  it("returns a proxy that reads through to the target", () => {
    const raw = { count: 1 };
    const state = reactive(raw);
    expect(state).not.toBe(raw);
    expect(state.count).toBe(1);
  });

  it("writes through to the target in both directions", () => {
    const raw = { count: 1 };
    const state = reactive(raw);
    state.count = 2;
    expect(raw.count).toBe(2);
    raw.count = 3;
    expect(state.count).toBe(3);
  });

  it("adds new properties to the target", () => {
    const raw: Record<string, number> = {};
    const state = reactive(raw);
    state.later = 1;
    expect(raw.later).toBe(1);
  });

  it("keeps a failed write failing", () => {
    const raw = {} as { fixed: number };
    Object.defineProperty(raw, "fixed", { value: 1, writable: false });
    const state = reactive(raw);
    expect(() => {
      state.fixed = 2;
    }).toThrow(TypeError);
    expect(raw.fixed).toBe(1);
  });

  it("keeps an array an array", () => {
    const state = reactive([1, 2]);
    expect(Array.isArray(state)).toBe(true);
    expect(state.length).toBe(2);
  });
});
