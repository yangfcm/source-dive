import { baseEach } from "./.internal/baseEach";
import { castFunction } from "./.internal/castFunction";
import type {
  EachIteratee,
  ListIterator,
  ObjectIterator,
} from "./.internal/types";

export function forEach<T>(
  collection: T[],
  iteratee?: ListIterator<T, unknown>,
): T[];
export function forEach<T>(
  collection: ArrayLike<T>,
  iteratee?: ListIterator<T, unknown>,
): ArrayLike<T>;
export function forEach<T extends object>(
  collection: T,
  iteratee?: ObjectIterator<T, unknown>,
): T;
export function forEach<T extends null | undefined>(
  collection: T,
  iteratee?: unknown,
): T;
export function forEach(collection: unknown, iteratee?: unknown): unknown {
  return baseEach(collection, castFunction<EachIteratee>(iteratee));
}
