export function eq(value: unknown, other: unknown): boolean {
  return value === other || (value !== value && other !== other);
}
