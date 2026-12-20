import { identity } from "../identity";

export function castFunction<F extends (...args: never[]) => unknown>(
  value: unknown,
): F {
  return (typeof value == "function" ? value : identity) as F;
}
