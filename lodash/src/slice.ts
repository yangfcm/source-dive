import { baseSlice } from "./.internal/baseSlice";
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
  start = start == null ? 0 : toInteger(start);
  end = end === undefined ? length : toInteger(end);

  return baseSlice(array, start, end);
}
