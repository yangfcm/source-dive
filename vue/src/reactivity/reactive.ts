import { mutableHandlers } from "./baseHandlers";

export function reactive<T extends object>(target: T): T {
  return new Proxy(target, mutableHandlers) as T;
}
