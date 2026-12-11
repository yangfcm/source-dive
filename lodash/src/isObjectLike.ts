export function isObjectLike(value: unknown): boolean {
  return value != null && typeof value == "object";
}
