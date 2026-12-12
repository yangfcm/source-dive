import { getTag } from "./.internal/getTag";
import { isPrototype } from "./.internal/isPrototype";
import { isArguments } from "./isArguments";
import { isArrayLike } from "./isArrayLike";
import { isTypedArray } from "./isTypedArray";

const mapTag = "[object Map]";
const setTag = "[object Set]";
const hasOwnProperty = Object.prototype.hasOwnProperty;

export function isEmpty(value: unknown): boolean {
  if (value == null) {
    return true;
  }
  if (
    isArrayLike(value) &&
    (Array.isArray(value) ||
      typeof value == "string" ||
      typeof (value as { splice?: unknown }).splice == "function" ||
      isTypedArray(value) ||
      isArguments(value))
  ) {
    return !value.length;
  }
  const tag = getTag(value);
  if (tag == mapTag || tag == setTag) {
    return !(value as Map<unknown, unknown> | Set<unknown>).size;
  }
  if (isPrototype(value)) {
    return !Object.keys(value).some((key) => key != "constructor");
  }
  for (const key in value as object) {
    if (hasOwnProperty.call(value, key)) {
      return false;
    }
  }
  return true;
}
