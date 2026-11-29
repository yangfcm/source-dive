import { baseSlice } from "./.internal/baseSlice";

export function slice<T>(
  array: ArrayLike<T> | null | undefined,
  start?: number,
  end?: number,
): T[] {
  if (array == null || !array.length) {
    return [];
  }

  const length = array.length;
  start = start == null ? 0 : Math.trunc(start) || 0;
  end = end === undefined ? length : Math.trunc(end) || 0;

  return baseSlice(array, start, end);
}
