import { getTag } from "./.internal/getTag";
import { isLength } from "./isLength";
import { isObjectLike } from "./isObjectLike";

const typedArrayTags = new Set([
  "[object BigInt64Array]",
  "[object BigUint64Array]",
  "[object Float16Array]",
  "[object Float32Array]",
  "[object Float64Array]",
  "[object Int8Array]",
  "[object Int16Array]",
  "[object Int32Array]",
  "[object Uint8Array]",
  "[object Uint8ClampedArray]",
  "[object Uint16Array]",
  "[object Uint32Array]",
]);

export function isTypedArray(value: unknown): boolean {
  return (
    isObjectLike(value) &&
    isLength((value as ArrayLike<unknown>).length) &&
    typedArrayTags.has(getTag(value))
  );
}
