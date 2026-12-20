import { baseEach } from "./.internal/baseEach";
import { castFunction } from "./.internal/castFunction";
import type {
  EachIteratee,
  ListIterator,
  ObjectIterator,
} from "./.internal/types";

export function map<T, R>(
  collection: ArrayLike<T> | null | undefined,
  iteratee: ListIterator<T, R>,
): R[];
export function map<T extends object, R>(
  collection: T | null | undefined,
  iteratee: ObjectIterator<T, R>,
): R[];
export function map<T>(collection: ArrayLike<T> | null | undefined): T[];
export function map<T extends object>(
  collection: T | null | undefined,
): T[keyof T][];
export function map(collection: unknown, iteratee?: unknown): unknown[] {
  const fn = castFunction<EachIteratee>(iteratee);
  const result: unknown[] = [];

  baseEach(collection, (value, key, iterable) => {
    result.push(fn(value, key, iterable));
  });
  return result;
}
