import { isArrayLike } from "../isArrayLike";
import type { EachIteratee } from "./types";

export function baseEach<C>(collection: C, iteratee: EachIteratee): C {
  if (collection == null) {
    return collection;
  }
  const iterable = Object(collection);

  if (isArrayLike(collection)) {
    const length = collection.length;
    for (let index = 0; index < length; index++) {
      iteratee(iterable[index], index, iterable);
    }
  } else {
    for (const key of Object.keys(iterable)) {
      iteratee(iterable[key], key, iterable);
    }
  }

  return collection;
}
