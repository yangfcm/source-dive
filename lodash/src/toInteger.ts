import { toFinite } from "./toFinite";

export function toInteger(value: unknown): number {
  const result = toFinite(value);
  const remainder = result % 1;

  return result === result ? (remainder ? result - remainder : result) : 0;
}
