import { toNumber } from "./toNumber";

const INFINITY = 1 / 0;
const MAX_INTEGER = 1.7976931348623157e308;

export function toFinite(value: unknown): number {
  if (!value) {
    return value === 0 ? value : 0;
  }
  const result = toNumber(value);
  if (result === INFINITY || result === -INFINITY) {
    const sign = result < 0 ? -1 : 1;
    return sign * MAX_INTEGER;
  }
  return result === result ? result : 0;
}
