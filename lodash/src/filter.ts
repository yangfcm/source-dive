import { baseEach } from "./.internal/baseEach";
import { castFunction } from "./.internal/castFunction";
import type {
  EachIteratee,
  ListIterator,
  ObjectIterator,
} from "./.internal/types";

export function filter<T>(
  collection: ArrayLike<T> | null | undefined,
  predicate?: ListIterator<T, unknown>,
): T[];
export function filter<T extends object>(
  collection: T | null | undefined,
  predicate?: ObjectIterator<T, unknown>,
): T[keyof T][];
export function filter(collection: unknown, predicate?: unknown): unknown[] {
  const fn = castFunction<EachIteratee>(predicate);
  const result: unknown[] = [];

  baseEach(collection, (value, key, iterable) => {
    if (fn(value, key, iterable)) {
      result.push(value);
    }
  });
  return result;
}
