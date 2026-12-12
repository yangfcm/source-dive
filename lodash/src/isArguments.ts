import { getTag } from "./.internal/getTag";
import { isObjectLike } from "./isObjectLike";

const argsTag = "[object Arguments]";

export function isArguments(value: unknown): value is IArguments {
  return isObjectLike(value) && getTag(value) === argsTag;
}
