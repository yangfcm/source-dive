import { eq } from "./eq";
import { isArrayLike } from "../isArrayLike";
import { isIndex } from "./isIndex";
import { isObject } from "../isObject";

/**
 * Check whether the arguments look like an iteratee call, e.g. `lists.map(chunk)`,
 * where `map` passes (element, index, collection) and `object[index]` is `value`.
 * Functions with optional params (`chunk`, `slice`, ...) use it to ignore the extra arguments.
 * @param value the first argument: the element, in an iteratee call
 * @param index the second argument: the element's index or key
 * @param object the third argument: the collection
 * @returns true if the arguments are from an iteratee call, false otherwise.
 */
export function isIterateeCall(
  value: unknown,
  index: unknown,
  object: unknown,
): boolean {
  // Collections are objects; a primitive third argument is a real parameter.
  if (!isObject(object)) {
    return false;
  }

  // A number index must be a valid index into an array-like collection.
  // A string index (from iterating an object) must be one of its keys.
  if (
    typeof index == "number"
      ? isArrayLike(object) && isIndex(index, object.length)
      : typeof index == "string" && index in object
  ) {
    // TypeScript loses the narrowing after the ternary, so restate the type.
    const key = index as number | string;
    // The element at that position must be the first argument.
    // eq is SameValueZero, so a NaN element still matches.
    return eq((object as Record<number | string, unknown>)[key], value);
  }

  return false;
}
