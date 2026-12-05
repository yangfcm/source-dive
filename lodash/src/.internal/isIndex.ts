/**
 * Check whether value is a valid index into a collection of length - "length", i.e. an integer with 0 <= value < length
 * @param value
 * @param length
 * @returns true if value is a valid index, false otherwise.
 */
export function isIndex(value: number, length: number): boolean {
  return !!length && value > -1 && value % 1 == 0 && value < length;
}
