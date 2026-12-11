import { getTag } from "./.internal/getTag";
import { isObjectLike } from "./isObjectLike";

const objectTag = "[object Object]";
const funcToString = Function.prototype.toString;
const hasOwnProperty = Object.prototype.hasOwnProperty;
const objectCtorString = funcToString.call(Object);

export function isPlainObject(value: unknown): boolean {
  if (!isObjectLike(value) || getTag(value) != objectTag) {
    return false;
  }

  const proto = Object.getPrototypeOf(value);
  if (proto === null) {
    return true;
  }

  const Ctor = hasOwnProperty.call(proto, "constructor") && proto.constructor;

  return (
    typeof Ctor == "function" &&
    Ctor instanceof Ctor &&
    funcToString.call(Ctor) == objectCtorString
  );
}
