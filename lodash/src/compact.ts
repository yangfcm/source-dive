type Falsey = null | undefined | false | "" | 0 | 0n;

export function compact<T>(
  array: ArrayLike<T | Falsey> | null | undefined,
): T[] {
  if (array == null) {
    return [];
  }

  const length = array.length;
  const result: T[] = [];

  let index = -1;
  let resIndex = 0;

  while (++index < length) {
    const value = array[index];
    if (value) {
      result[resIndex++] = value;
    }
  }

  return result;
}
