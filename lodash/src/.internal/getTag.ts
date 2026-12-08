const objectProto = Object.prototype;
const hasOwnProperty = objectProto.hasOwnProperty;
const objectToString = objectProto.toString;
const symToStringTag = Symbol.toStringTag;

export function getTag(value: unknown): string {
  if (value == null) {
    return value === undefined ? "[object Undefined]" : "[object Null]";
  }
  return symToStringTag in Object(value)
    ? getRawTag(value as Record<symbol, unknown>)
    : objectToString.call(value);
}

// Reads the tag with `Symbol.toStringTag` hidden, so objects can't fake a built-in tag.
function getRawTag(value: Record<symbol, unknown>): string {
  const isOwn = hasOwnProperty.call(value, symToStringTag);
  const tag = value[symToStringTag];
  let unmasked = false;

  try {
    value[symToStringTag] = undefined;
    unmasked = true;
  } catch {}

  const result = objectToString.call(value);
  if (unmasked) {
    if (isOwn) {
      value[symToStringTag] = tag;
    } else {
      delete value[symToStringTag];
    }
  }
  return result;
}
