import { baseSlice } from "./.internal/baseSlice";
import { isIterateeCall } from "./.internal/isIterateeCall";
import { toInteger } from "./toInteger";

export function chunk<T>(
  array: ArrayLike<T> | null | undefined,
  size?: number,
  guard?: unknown,
): T[][] {
  if (guard ? isIterateeCall(array, size, guard) : size === undefined) {
    size = 1;
  } else {
    size = Math.max(toInteger(size), 0);
  }

  if (array == null || !array.length || size < 1) {
    return [];
  }

  const length = array.length;
  const result: T[][] = Array(Math.ceil(length / size));
  let index = 0;
  let resIndex = 0;

  while (index < length) {
    result[resIndex++] = baseSlice(array, index, (index += size));
  }

  return result;
}
