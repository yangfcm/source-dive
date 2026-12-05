import { baseSlice } from "./.internal/baseSlice";
import { isIterateeCall } from "./.internal/isIterateeCall";
import { toInteger } from "./toInteger";

export function slice<T>(
  array: ArrayLike<T> | null | undefined,
  start?: number,
  end?: number,
): T[] {
  if (array == null || !array.length) {
    return [];
  }

  const length = array.length;
  if (end && typeof end != "number" && isIterateeCall(array, start, end)) {
    start = 0;
    end = length;
  } else {
    start = start == null ? 0 : toInteger(start);
    end = end === undefined ? length : toInteger(end);
  }

  return baseSlice(array, start, end);
}
