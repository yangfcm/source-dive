import { isObject } from "./.internal/isObject";
import { isSymbol } from "./.internal/isSymbol";

const NAN = 0 / 0;
const reIsBadHex = /^[-+]0x[0-9a-f]+$/i;
const reIsBinary = /^0b[01]+$/i;
const reIsOctal = /^0o[0-7]+$/i;

export function toNumber(value: unknown): number {
  if (typeof value == "number") {
    return value;
  }
  if (isSymbol(value)) {
    return NAN;
  }
  if (isObject(value)) {
    const other = typeof value.valueOf == "function" ? value.valueOf() : value;
    value = isObject(other) ? other + "" : other;
  }
  if (typeof value != "string") {
    return value === 0 ? value : +(value as number);
  }

  const string = value.trim();
  const isBinary = reIsBinary.test(string);
  return isBinary || reIsOctal.test(string)
    ? parseInt(string.slice(2), isBinary ? 2 : 8)
    : reIsBadHex.test(string)
      ? NAN
      : +string;
}
