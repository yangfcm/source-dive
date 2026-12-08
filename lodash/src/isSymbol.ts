import { getTag } from "./.internal/getTag";

const symbolTag = "[object Symbol]";

export function isSymbol(value: unknown): value is symbol | Symbol {
  return (
    typeof value == "symbol" ||
    (typeof value === "object" && value != null && getTag(value) == symbolTag)
  );
}
