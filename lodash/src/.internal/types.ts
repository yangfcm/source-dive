// Callback shapes the public overloads show to users.
export type ListIterator<T, R> = (
  value: T,
  index: number,
  collection: ArrayLike<T>,
) => R;

export type ObjectIterator<T, R> = (
  value: T[keyof T],
  key: string,
  collection: T,
) => R;

export type MemoListIterator<T, A> = (
  accumulator: A,
  value: T,
  index: number,
  collection: ArrayLike<T>,
) => A;

export type MemoObjectIterator<T, A> = (
  accumulator: A,
  value: T[keyof T],
  key: string,
  collection: T,
) => A;

// Untyped shapes the internal functions pass around.
export type EachIteratee = (
  value: unknown,
  key: number | string,
  collection: object,
) => unknown;

export type ReduceIteratee = (
  accumulator: unknown,
  value: unknown,
  key: number | string,
  collecton: object,
) => unknown;
