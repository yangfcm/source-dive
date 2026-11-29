const objectToString = Object.prototype.toString;

export function isSymbol(value: unknown): value is symbol | Symbol {
  return (
    typeof value == "symbol" ||
    (typeof value == "object" &&
      value != null &&
      objectToString.call(value) == "[object Symbol]")
  );
}
