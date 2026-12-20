import { baseEach } from "./.internal/baseEach";
import { castFunction } from "./.internal/castFunction";
import type {
  MemoListIterator,
  MemoObjectIterator,
  ReduceIteratee,
} from "./.internal/types";

export function reduce<T, A>(
  collection: ArrayLike<T> | null | undefined,
  iteratee: MemoListIterator<T, A>,
  accumulator: A,
): A;
export function reduce<T>(
  collection: ArrayLike<T> | null | undefined,
  iteratee: MemoListIterator<T, T>,
): T | undefined;
export function reduce<T extends object, A>(
  collection: T | null | undefined,
  iteratee: MemoObjectIterator<T, A>,
  accumulator: A,
): A;
export function reduce<T extends object>(
  collection: T | null | undefined,
  iteratee: MemoObjectIterator<T, T[keyof T]>,
): T[keyof T] | undefined;
export function reduce(
  collection: unknown,
  iteratee: unknown,
  accumulator?: unknown,
): unknown {
  const fn = castFunction<ReduceIteratee>(iteratee);
  let initAccum = arguments.length < 3;

  baseEach(collection, (value, key, iterable) => {
    if (initAccum) {
      initAccum = false;
      accumulator = value;
    } else {
      accumulator = fn(accumulator, value, key, iterable);
    }
  });
  return accumulator;
}
