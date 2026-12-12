import { isLength } from "./isLength";

export function isArrayLike(value: unknown): value is ArrayLike<unknown> {
  return (
    value != null &&
    typeof value != "function" &&
    isLength((value as ArrayLike<unknown>).length)
  );
}
