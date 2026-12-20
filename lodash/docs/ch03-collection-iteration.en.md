# Chapter 3 Collection Iteration

This chapter builds Lodash's four core collection functions, `forEach`, `map`, `filter` and `reduce`, which walk arrays, array-likes and plain objects through one API. It starts with a simple version that fixes the behavior, then splits it into Lodash's two paths: tight loops for real arrays (`arrayEach`, `arrayMap`, ...) and a generic `baseEach` made by the `createBaseEach` and `createBaseFor` factories. Then it adds `keys` and `keysIn`, which decide which keys an object walk visits, and finally the `return false` convention that stops `forEach` early. It follows `forEach`, `map`, `filter`, `reduce`, `arrayEach`, `arrayMap`, `arrayFilter`, `arrayReduce`, `createBaseEach`, `createBaseFor`, `baseFor`, `baseForOwn`, `baseEach`, `baseMap`, `baseFilter`, `baseReduce`, `castFunction`, `identity`, `keys`, `keysIn`, `arrayLikeKeys`, `baseKeys`, `baseKeysIn`, `nativeKeysIn`, `baseTimes` and `isIndex` in `lodash.js` (4.17.21), and the per-function modules of the `lodash` npm package where they differ.

## 3.1 `forEach`, `map`, `filter`, `reduce` Over Both Arrays and Objects

### Goal and Requirements

As a Lodash user, I want `forEach`, `map`, `filter` and `reduce` to take an array, an array-like or a plain object and call my function with `(value, index|key, collection)`, so that one API walks any collection. This item fixes that behavior with one simple internal walker; the next items make it fast and complete without changing it.

Acceptance checks:

1. `forEach([1, 2], fn)` calls `fn(1, 0, array)` and `fn(2, 1, array)`, and returns `array` itself.
2. `forEach({ a: 1, b: 2 }, fn)` calls `fn(1, "a", object)` and then `fn(2, "b", object)`.
3. `map([1, 2, 3], n => n * 3)` → `[3, 6, 9]`; `map({ a: 4, b: 8 }, n => n * 3)` → `[12, 24]`.
4. Array-likes are walked by index: `map("ab", c => c.toUpperCase())` → `["A", "B"]`; `map({ 0: "x", length: 1 }, v => v)` → `["x"]`.
5. Holes in sparse arrays are visited: `map([1, , 3], v => v)` calls the iteratee 3 times and returns `[1, undefined, 3]` with no hole.
6. Without an iteratee, `identity` is used: `map([1, 2])` → `[1, 2]`; `filter([0, 1, "", "a"])` → `[1, "a"]`.
7. `map([[1, 2, 3], [4, 5]], chunk)` → `[[[1], [2], [3]], [[4], [5]]]`: Chapter 1's guard works with our own `map`.
8. `filter([1, 2, 3, 4], n => n % 2 == 0)` → `[2, 4]`; `filter({ a: 1, b: 2 }, n => n > 1)` → `[2]`.
9. `reduce([1, 2, 3], (sum, n) => sum + n, 0)` → `6`. Without an accumulator the result is still `6`, and the iteratee runs twice. With an explicit `undefined` accumulator it runs on every element.
10. `reduce({ a: 1, b: 2, c: 1 }, groupByValue, {})` → `{ 1: ["a", "c"], 2: ["b"] }`.
11. `forEach(null, fn)` → `null` and `fn` is never called; `map(undefined)`, `filter(null)` → `[]`; `reduce([], add)` → `undefined`; `reduce(null, add, 5)` → `5`.

### Analysis

**What this means to a user.** Lodash files these functions under "Collection", and a collection is "an array or an object":

```js
_.map([1, 2, 3], n => n * 3);        // [3, 6, 9]
_.map({ a: 4, b: 8 }, n => n * 3);   // [12, 24]
_.filter({ a: 1, b: 2 }, n => n > 1); // [2]
_.reduce({ a: 1, b: 2, c: 1 }, (groups, value, key) => {
  (groups[value] ||= []).push(key);
  return groups;
}, {});                               // { 1: ['a', 'c'], 2: ['b'] }
```

The iteratee always gets three arguments, `(value, index|key, collection)`; `reduce`'s gets the accumulator first. `map` and `filter` always return an array, even for an object. `forEach` returns the collection it was given, so it can sit in a chain.

The `forEach` docs add the rule that decides everything else: "As with other "Collections" methods, objects with a "length" property are iterated like arrays. To avoid this behavior use `_.forIn` or `_.forOwn` for object iteration." The switch is Chapter 2's `isArrayLike`: a valid `length` means "walk by index", anything else means "walk by keys".

**Concepts.**

- **Iteratee arity.** JavaScript ignores extra arguments, so an iteratee that declares only `value` works the same as one that declares all three. That's also why Chapter 1 needed the `guard` parameter: `map` passes the index and the collection to functions that never expected them.

  ```js
  _.map([[1, 2, 3]], _.chunk);   // chunk(array, 0, collection): the guard turns 0 into size 1
  ```

- **Holes.** `[1, , 3]` has length 3 but no property `"1"`. Native `forEach` and `map` skip holes, and native `map` keeps them in the result:

  ```js
  [1, , 3].map(x => x);          // [1, <1 empty item>, 3]
  _.map([1, , 3], x => x);       // [1, undefined, 3]
  ```

  Lodash walks indexes from `0` to `length - 1` and reads each one, so a hole is just an `undefined` value. Lodash treats sparse arrays as dense everywhere; 3.3 shows `keys` doing the same.

- **"Was the argument passed?"** `reduce`'s accumulator may legitimately be `undefined`, so "missing" can't be tested with `accumulator === undefined`. `arguments.length` counts what the caller actually passed:

  ```js
  function f(a, b, c) { return arguments.length; }
  f(1, 2);             // 2
  f(1, 2, undefined);  // 3
  ```

  Native `Array.prototype.reduce` makes the same distinction, but throws a `TypeError` for an empty array with no initial value. Lodash returns `undefined` instead.

- **Boxing.** `Object(value)` returns objects unchanged and wraps primitives: `Object("ab")` is a `String` object with own keys `"0"` and `"1"`. Lodash boxes the collection before walking it, so strings work, and so do numbers and booleans, which simply have no keys.

- **Key order.** `Object.keys` lists integer-like keys in ascending order, then string keys in insertion order. Lodash's examples still say "iteration order is not guaranteed": ES5 didn't specify it, and the order of `for...in` and `Object.keys` was only fully pinned down in ES2020.

**How the original implements it.** The public functions in `lodash.js`:

```js
function forEach(collection, iteratee) {
  var func = isArray(collection) ? arrayEach : baseEach;
  return func(collection, getIteratee(iteratee, 3));
}

function map(collection, iteratee) {
  var func = isArray(collection) ? arrayMap : baseMap;
  return func(collection, getIteratee(iteratee, 3));
}

function filter(collection, predicate) {
  var func = isArray(collection) ? arrayFilter : baseFilter;
  return func(collection, getIteratee(predicate, 3));
}

function reduce(collection, iteratee, accumulator) {
  var func = isArray(collection) ? arrayReduce : baseReduce,
      initAccum = arguments.length < 3;

  return func(collection, getIteratee(iteratee, 4), accumulator, initAccum, baseEach);
}
```

Each one does two things: it normalizes the iteratee with `getIteratee`, and it picks one of two implementations. The second part is 3.2's subject. `getIteratee` turns `undefined` into `identity` and also expands shorthands (`_.map(users, 'name')`), which is Chapter 7. The per-function npm modules show the minimal version: `lodash/forEach.js` uses `castFunction` instead, which is all `forEach` needs:

```js
function castFunction(value) {
  return typeof value == 'function' ? value : identity;
}
```

`initAccum = arguments.length < 3` is the "was it passed?" test from above. The walkers never see `arguments`; they get a boolean.

**Edge cases.**

- `null` and `undefined` are empty collections: `forEach` returns them as they are, `map` and `filter` return `[]`, and `reduce` returns the accumulator.
- `{ length: 0, a: 1 }` is array-like, so `_.map` returns `[]` and never sees `a`.
- Functions have a `length`, but `isArrayLike` rejects functions, so a function is walked by its own enumerable keys (usually none).
- `Map` and `Set` have `size`, not `length`, and no own enumerable keys. Lodash 4 doesn't use the iteration protocol, so `_.map(new Set([1, 2]))` is `[]`.
- The length, or the list of keys, is read once before the loop. Elements pushed onto an array during `forEach` aren't visited, and neither are keys added to an object.

**Out of scope.** Shorthands such as `_.map(users, 'name')` are Chapter 7. The fast array path is 3.2. Proper `keys`, which skips a prototype's `constructor` and lists a sparse array's holes, is 3.3; until then, objects are walked with `Object.keys`. Stopping early is 3.4. `forEachRight`, `reduceRight` and the `each` alias aren't on the roadmap.

**Relation to the current code.** The array-or-object switch is `isArrayLike` from 2.3. The `guard` that `chunk` and `slice` have carried since 1.4 can finally be tested with Lodash's own `map`. `identity` is new; it's public in Lodash.

### Design and Implementation

**Decisions.**

- **One internal walker for now, `src/.internal/baseEach.ts`.** It boxes the collection, walks array-likes by index and other objects by `Object.keys`, and returns the collection. `map`, `filter` and `reduce` pass it a closure that collects the result. This version only fixes the behavior: 3.2 replaces its body and keeps its name and signature.
- **`castFunction` is the iteratee placeholder.** All four functions call `castFunction` for now. Chapter 7 switches `map`, `filter` and `reduce` to `baseIteratee` for shorthands; `forEach` keeps `castFunction`, as `lodash/forEach.js` does.
- **Overloads for users, loose types inside.** The public overloads give the iteratee precise parameter types: `(value: T, index: number, collection: ArrayLike<T>)` for array-likes, and `(value: T[keyof T], key: string, collection: T)` for objects. The internal functions pass `EachIteratee`, whose parameters are `unknown`. One file, `src/.internal/types.ts`, holds both kinds of type.
- **`reduce` keeps `arguments.length < 3`.** It's the only test that tells `reduce(arr, f)` apart from `reduce(arr, f, undefined)`.

**Alternatives.**

- **Delegate to native methods** (`Array.prototype.map.call(collection, f)`). This works for array-likes, but it skips holes, throws on an empty `reduce` without an initial value, and does nothing for plain objects. Lodash defines its own semantics and implements them itself.
- **Use the iteration protocol** (`for...of`). It covers `Map`, `Set` and generators, but plain objects aren't iterable, and Lodash 4 supported engines without `Symbol.iterator`. Lodash 4 never adopted it for collections, which is why `Map` and `Set` come out empty.
- **Rest parameters for `reduce`** (`(collection, iteratee, ...rest)`, then `rest.length`). This works too, but it allocates an array on every call just to count arguments.

**Where we depart from the original.**

- `castFunction` instead of `getIteratee` (see above).
- TypeScript overloads. The implementation signature takes `unknown`, and the overloads are the only signatures users see.
- 3.1's `baseEach` is a stand-in; the real one, built by `createBaseEach`, comes in 3.2.

**Things to watch out for**

- **`reduce(arr, f)` isn't `reduce(arr, f, undefined)`.** The first starts from the first element; the second calls `f(undefined, arr[0], 0, arr)` first.
- **An object with a `length` field is iterated by index.** `_.forEach({ length: 2, name: "x" }, f)` calls `f` with indexes `0` and `1` and never sees `name`. Use `forOwn` (or `Object.entries`) for records that may contain `length`.
- **`Map` and `Set` look empty.** Convert them first: `_.map([...set], f)`.
- **The third argument isn't always what was passed.** For a string, the iteratee receives `Object(string)`, a `String` object.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/identity.ts</code> (new)</summary>

```ts
export function identity<T>(value: T): T {
  return value;
}
```

`identity` is public in Lodash, and it's the default iteratee of nearly every function that takes one.

</details>

<details>
<summary><code>lodash/src/.internal/types.ts</code> (new)</summary>

```ts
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
  collection: object,
) => unknown;
```

The first four types describe what users write; `T[keyof T]` is "the type of any property value of `T`". The last two are what the internal functions pass around. They take `unknown` because a function such as `baseEach` doesn't know the collection's element type. Under `strictFunctionTypes`, a callback typed `(value: number) => R` isn't assignable to `(value: unknown) => R`, so the public functions cast at the boundary (`castFunction` below) instead of typing every internal function generically.

</details>

<details>
<summary><code>lodash/src/.internal/castFunction.ts</code> (new)</summary>

```ts
import { identity } from "../identity";

export function castFunction<F extends (...args: never[]) => unknown>(
  value: unknown,
): F {
  return (typeof value == "function" ? value : identity) as F;
}
```

The type parameter `F` lets each caller say which callback shape it expects (`EachIteratee` or `ReduceIteratee`). The single `as F` is the one place where TypeScript takes our word that a user's function has that shape.

</details>

<details>
<summary><code>lodash/src/.internal/baseEach.ts</code> (new)</summary>

```ts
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
```

This is the minimal walker: it boxes the collection once, chooses index or keys with `isArrayLike`, and passes the boxed `iterable` as the third argument. For an array, `Object(array)` is the array itself. The type parameter `C` makes the return type match the argument, so `forEach` can return what it was given.

</details>

<details>
<summary><code>lodash/src/forEach.ts</code> (new)</summary>

```ts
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
```

The overloads are tried in order. `T[]` comes first, so an array keeps its type in the return value; strings, `arguments` and `{ 0: "x", length: 1 }` match `ArrayLike<T>`; other objects match `T extends object`; and the last overload lets `forEach(null, fn)` compile.

</details>

<details>
<summary><code>lodash/src/map.ts</code> (new)</summary>

```ts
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
```

The two overloads without an iteratee describe `identity`: mapping an object with no iteratee returns its values, typed `T[keyof T][]`.

</details>

<details>
<summary><code>lodash/src/filter.ts</code> (new)</summary>

```ts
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
```

The predicate's result is only tested for truthiness, so its return type is `unknown`, and `filter([0, 1, "", "a"])` with `identity` keeps the truthy values.

</details>

<details>
<summary><code>lodash/src/reduce.ts</code> (new)</summary>

```ts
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
```

`arguments.length` is allowed here because `reduce` is a `function`, not an arrow function. The overloads with an `accumulator` come first, and the ones without it return `T | undefined`, because an empty collection returns `undefined`. The closure has a block body and returns nothing; 3.4 explains why that matters.

</details>

<details>
<summary><code>lodash/src/index.ts</code> (changed)</summary>

```diff
@@ -16,3 +16,8 @@
  16  export { isTypedArray } from "./isTypedArray";
  17  export { isEmpty } from "./isEmpty";
  18  export { isNil } from "./isNil";
+ 19  export { identity } from "./identity";
+ 20  export { forEach } from "./forEach";
+ 21  export { map } from "./map";
+ 22  export { filter } from "./filter";
+ 23  export { reduce } from "./reduce";
```

</details>

<details>
<summary><code>lodash/test/forEach.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { forEach } from "../src/index";

describe("forEach", () => {
  it("walks an array by index and returns the array itself", () => {
    const array = [1, 2];
    const calls: unknown[][] = [];
    const result = forEach(array, (value, index, collection) => {
      calls.push([value, index, collection]);
    });
    expect(calls).toEqual([
      [1, 0, array],
      [2, 1, array],
    ]);
    expect(result).toBe(array);
  });

  it("walks an object by its own enumerable keys", () => {
    const object = { a: 1, b: 2 };
    const calls: unknown[][] = [];
    forEach(object, (value, key, collection) => {
      calls.push([value, key, collection]);
    });
    expect(calls).toEqual([
      [1, "a", object],
      [2, "b", object],
    ]);
  });

  it("returns null and undefined without calling the iteratee", () => {
    let called = false;
    expect(forEach(null, () => (called = true))).toBe(null);
    expect(forEach(undefined, () => (called = true))).toBe(undefined);
    expect(called).toBe(false);
  });
});
```

The first test checks the exact arguments, including that the third one is the array itself.

</details>

<details>
<summary><code>lodash/test/map.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { chunk, identity, map } from "../src/index";

describe("map", () => {
  it("maps arrays and objects to a new array", () => {
    expect(map([1, 2, 3], (n) => n * 3)).toEqual([3, 6, 9]);
    expect(map({ a: 4, b: 8 }, (n) => n * 3)).toEqual([12, 24]);
    expect(map({ a: 4, b: 8 }, (_n, key) => key)).toEqual(["a", "b"]);
  });

  it("walks array-likes by index", () => {
    expect(map("ab", (char) => char.toUpperCase())).toEqual(["A", "B"]);
    expect(map({ 0: "x", length: 1 }, (value) => value)).toEqual(["x"]);
  });

  it("visits the holes of a sparse array", () => {
    let calls = 0;
    const result = map([1, , 3], (value) => {
      calls++;
      return value;
    });
    expect(calls).toBe(3);
    expect(result).toEqual([1, undefined, 3]);
    expect(1 in result).toBe(true);
  });

  it("uses identity when no iteratee is given", () => {
    expect(identity(1)).toBe(1);
    expect(map([1, 2])).toEqual([1, 2]);
    expect(map({ a: 1 })).toEqual([1]);
  });

  it("keeps chunk's guard working as an iteratee", () => {
    expect(map([[1, 2, 3], [4, 5]], chunk)).toEqual([
      [[1], [2], [3]],
      [[4], [5]],
    ]);
  });

  it("returns an empty array for null and undefined", () => {
    expect(map(null, (n) => n)).toEqual([]);
    expect(map(undefined)).toEqual([]);
  });
});
```

`1 in result` checks that the hole became a real `undefined` element, not a hole. The `chunk` test is acceptance check 7: `map` calls `chunk([1, 2, 3], 0, collection)`, and the guard recognizes the call.

</details>

<details>
<summary><code>lodash/test/filter.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { filter } from "../src/index";

describe("filter", () => {
  it("keeps the values the predicate accepts", () => {
    expect(filter([1, 2, 3, 4], (n) => n % 2 == 0)).toEqual([2, 4]);
    expect(filter({ a: 1, b: 2 }, (n) => n > 1)).toEqual([2]);
  });

  it("keeps truthy values when no predicate is given", () => {
    expect(filter([0, 1, "", "a"])).toEqual([1, "a"]);
  });

  it("returns an empty array for null and undefined", () => {
    expect(filter(null)).toEqual([]);
    expect(filter(undefined, () => true)).toEqual([]);
  });
});
```

</details>

<details>
<summary><code>lodash/test/reduce.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { reduce } from "../src/index";

describe("reduce", () => {
  it("folds an array from an initial value", () => {
    expect(reduce([1, 2, 3], (sum, n) => sum + n, 0)).toBe(6);
  });

  it("starts from the first value when no accumulator is given", () => {
    let calls = 0;
    const sum = reduce([1, 2, 3], (total, n) => {
      calls++;
      return total + n;
    });
    expect(sum).toBe(6);
    expect(calls).toBe(2);
  });

  it("treats an explicit undefined as the initial value", () => {
    let calls = 0;
    const sum = reduce(
      [1, 2],
      (total: number | undefined, n) => {
        calls++;
        return (total ?? 0) + n;
      },
      undefined,
    );
    expect(sum).toBe(3);
    expect(calls).toBe(2);
  });

  it("folds an object with its keys", () => {
    const result = reduce(
      { a: 1, b: 2, c: 1 },
      (groups, value, key) => {
        (groups[value] ||= []).push(key);
        return groups;
      },
      {} as Record<number, string[]>,
    );
    expect(result).toEqual({ 1: ["a", "c"], 2: ["b"] });
  });

  it("returns the accumulator for empty and missing collections", () => {
    const add = (a: number, b: number) => a + b;
    expect(reduce([] as number[], add)).toBe(undefined);
    expect(reduce(null, add, 5)).toBe(5);
  });
});
```

The explicit-`undefined` test annotates `total` as `number | undefined`, so the first overload infers `A` from it. `[] as number[]` gives the empty array an element type; a bare `[]` would make `T` `never`.

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  23 passed (23)` and `Tests  93 passed (93)`; typecheck exits with code 0. Every public test here gives the same result with Lodash 4.17.21.

### What Learnt

- Lodash's collection functions take arrays, array-likes and plain objects. `isArrayLike` is the switch: a valid `length` means "walk by index", anything else means "walk by own enumerable keys", so an object with a `length` field is walked by index.
- The iteratee always receives `(value, index|key, collection)`, and JavaScript ignores the arguments it doesn't declare. That's why functions with optional parameters, such as `chunk`, need a `guard` to be used as iteratees.
- Lodash treats sparse arrays as dense: it reads every index from `0` to `length - 1`, so holes become `undefined` values, unlike native `forEach` and `map`, which skip them.
- `arguments.length < 3` is how `reduce` tells "no accumulator" from "an accumulator of `undefined`". Lodash returns `undefined` for an empty collection where native `reduce` throws.
- Lodash 4 doesn't use the iteration protocol: `Map` and `Set` have no `length` and no own enumerable keys, so the collection functions treat them as empty.
- The length or the key list is read once before the loop, so changes to the collection during iteration aren't visited.

## 3.2 Two Paths: Arrays Use Fast Versions Such As `arrayMap`, and Objects Use `baseEach` (Generated By `createBaseEach`)

### Goal and Requirements

As a Lodash maintainer, I want real arrays to go through tight, specialized loops, and everything else through one shared walker built from small factories, so that the common case is as fast as a hand-written loop and the general case is written only once. Users see no change: every 3.1 test still passes.

Acceptance checks:

1. All 3.1 tests pass unchanged.
2. `arrayEach(array, fn)` calls `fn` per index and returns `array`; `arrayMap([1, 2], n => n * 2)` → `[2, 4]`; `arrayMap(null, fn)` → `[]`.
3. `arrayFilter([1, 2, 3], n => n != 2)` → `[1, 3]`.
4. `arrayReduce([1, 2, 3], add, undefined, true)` → `6`; `arrayReduce([1, 2, 3], add, 10, false)` → `16`; `arrayReduce([], add, undefined, true)` → `undefined`.
5. `baseFor({ a: 1, b: 2 }, fn, Object.keys)` visits `"a"` then `"b"` and returns the object; the function made by `createBaseFor(true)` visits `"b"` then `"a"`.
6. `baseForOwn(null, fn)` → `null`.
7. `baseEach` walks `{ length: 2, 0: "a", 1: "b" }` by index and `{ x: 1 }` by key, and passes a boxed `String` as the collection for `"a"`.
8. The function made by `createBaseEach(baseForOwn, true)` walks `[1, 2, 3]` as `3, 2, 1`.
9. `baseMap({ a: 1, b: 2 }, double)` → `[2, 4]`; `baseFilter({ a: 1, b: 2 }, v => v == 2)` → `[2]`; `baseReduce({ a: "x", b: "y" }, concat, undefined, true, baseEach)` → `"xy"`.

### Analysis

**What this means to a user.** Nothing visible changes. This item is about speed and about how Lodash shares code. Lodash began in 2012 as a fork of Underscore.js aimed at consistency and performance, and `forEach`, `map`, `filter` and `reduce` run in nearly every program that uses it. Their array case is worth a dedicated loop.

**Concepts.**

- **The cost of a generic walker.** 3.1's `map` calls `baseEach`, which calls a closure, which calls the user's function: two calls per element, plus a closure allocated on every `map` call. A dedicated `arrayMap` calls only the user's function.
- **Call sites that see one shape.** Engines such as V8 optimize a call site, and a property read, for the kinds of values it has seen. A loop that only ever reads `array[index]` from real arrays stays fast; a loop that sees arrays, strings, `arguments` objects and plain objects becomes generic. My reading is that keeping real arrays on their own path is partly about this, but I haven't found a Lodash benchmark that isolates it.
- **Functions that make functions.** A factory takes options and returns a function with those options closed over. Lodash uses this to generate loops that differ only in direction or in how they get keys:

  ```js
  function makeStepper(step) {
    let count = 0;
    return () => (count += step);
  }
  const byTwo = makeStepper(2);
  byTwo();   // 2
  byTwo();   // 4
  ```

- **Passing a strategy as a parameter.** `baseFor(object, iteratee, keysFunc)` doesn't know which keys to walk: the caller passes `keys` for own keys, or `keysIn` for inherited ones too. The loop is written once.

**How the original implements it.** The array versions in `lodash.js` are plain loops:

```js
function arrayEach(array, iteratee) {
  var index = -1,
      length = array == null ? 0 : array.length;

  while (++index < length) {
    if (iteratee(array[index], index, array) === false) {
      break;
    }
  }
  return array;
}

function arrayMap(array, iteratee) {
  var index = -1,
      length = array == null ? 0 : array.length,
      result = Array(length);

  while (++index < length) {
    result[index] = iteratee(array[index], index, array);
  }
  return result;
}

function arrayReduce(array, iteratee, accumulator, initAccum) {
  var index = -1,
      length = array == null ? 0 : array.length;

  if (initAccum && length) {
    accumulator = array[++index];
  }
  while (++index < length) {
    accumulator = iteratee(accumulator, array[index], index, array);
  }
  return accumulator;
}
```

(`arrayFilter` is the same loop with a `resIndex` into a new array. The `=== false` check in `arrayEach` is 3.4's subject; this item leaves it out.)

The generic path is built from two factories:

```js
function createBaseFor(fromRight) {
  return function(object, iteratee, keysFunc) {
    var index = -1,
        iterable = Object(object),
        props = keysFunc(object),
        length = props.length;

    while (length--) {
      var key = props[fromRight ? length : ++index];
      if (iteratee(iterable[key], key, iterable) === false) {
        break;
      }
    }
    return object;
  };
}

var baseFor = createBaseFor();
var baseForRight = createBaseFor(true);

function baseForOwn(object, iteratee) {
  return object && baseFor(object, iteratee, keys);
}

function createBaseEach(eachFunc, fromRight) {
  return function(collection, iteratee) {
    if (collection == null) {
      return collection;
    }
    if (!isArrayLike(collection)) {
      return eachFunc(collection, iteratee);
    }
    var length = collection.length,
        index = fromRight ? length : -1,
        iterable = Object(collection);

    while ((fromRight ? index-- : ++index < length)) {
      if (iteratee(iterable[index], index, iterable) === false) {
        break;
      }
    }
    return collection;
  };
}

var baseEach = createBaseEach(baseForOwn);
var baseEachRight = createBaseEach(baseForOwnRight, true);
```

And the `base*` functions wrap the user's iteratee in a closure and hand it to `baseEach`:

```js
function baseMap(collection, iteratee) {
  var index = -1,
      result = isArrayLike(collection) ? Array(collection.length) : [];

  baseEach(collection, function(value, key, collection) {
    result[++index] = iteratee(value, key, collection);
  });
  return result;
}

function baseReduce(collection, iteratee, accumulator, initAccum, eachFunc) {
  eachFunc(collection, function(value, index, collection) {
    accumulator = initAccum
      ? (initAccum = false, value)
      : iteratee(accumulator, value, index, collection);
  });
  return accumulator;
}
```

Walk through it:

- **Two layers, two jobs.** `createBaseEach` decides *how to walk a collection*: `null` returns at once, array-likes go by index, and everything else is handed to `eachFunc`. `createBaseFor` decides *how to walk an object's keys*: it asks `keysFunc` for the key list and walks it. `baseEach = createBaseEach(baseForOwn)` plugs the second into the first.
- **Why factories.** Each factory is called twice in `lodash.js`: forwards and backwards. `baseEachRight` (used by `forEachRight`) and `baseForRight` (used by `forOwnRight`) are the same loops with `fromRight = true`. Without the factories there'd be four near-identical loops; with them there are two. The `fromRight` checks inside the loop cost a little on every step, a price Lodash accepted for less code (inference).
- **The reversed loop.** `while (fromRight ? index-- : ++index < length)`: going forward, the pre-increment runs from `0` to `length - 1`. Going backward, `index` starts at `length` and the post-decrement tests the old value: `length` is truthy, so the body runs with `length - 1`, and so on, until the test sees `0` (falsey) and stops, leaving `index` at `-1`. `createBaseFor`'s `while (length--)` counts down the same way, and reads `props[length]` from the right or `props[++index]` from the left.
- **`eachFunc` is injected into `baseReduce` too.** `reduce` passes `baseEach`, and `reduceRight` passes `baseEachRight`. One accumulator loop serves both directions.
- **`baseMap` preallocates when it can.** For array-likes the result length is known, so it creates `Array(length)` and writes by index. For objects it starts with `[]`.
- **`initAccum ? (initAccum = false, value) : ...`.** The comma operator evaluates both sides and returns the right one: it clears the flag and uses the first element as the accumulator, in one expression.
- **The dispatch uses `isArray`, not `isArrayLike`.** Only real arrays get the fast path. Strings, `arguments` and typed arrays are array-like too, but they go through `createBaseEach`, which still walks them by index, only with the extra closure.

**Edge cases.**

- `baseForOwn` checks `object &&`, so `baseForOwn(null)` returns `null` and `baseForOwn(0)` returns `0`. `createBaseEach` already filters out `null`; the guard is for other callers such as `forOwn`.
- The array functions accept `null` (`length` becomes `0`), because other Lodash internals call them with possibly missing arrays.
- The two paths must agree. Both visit holes, both pass `(value, index, collection)`, and the array path passes the array itself where the generic path passes `Object(collection)`, which is the same object for arrays.

**Out of scope.** `forEachRight`, `reduceRight`, `forOwn` and `forIn` aren't on the roadmap, but this item builds the `fromRight` option they use. `baseForOwn` still uses `Object.keys` until 3.3 writes `keys`. The `=== false` checks are 3.4.

**Relation to the current code.** 3.1's `baseEach` is replaced by the factory-made one; its name and behavior stay, so `forEach`, `map`, `filter` and `reduce` keep working. This is the layering from Chapter 1 again: the public functions check and convert (`castFunction`, `arguments.length`), and the `array*` and `base*` functions do the work.

### Design and Implementation

**Decisions.**

- **One file per internal function**, as in Lodash's modules: `arrayEach`, `arrayMap`, `arrayFilter`, `arrayReduce`, `createBaseFor`, `baseFor`, `baseForOwn`, `createBaseEach`, `baseEach`, `baseMap`, `baseFilter` and `baseReduce`, all in `src/.internal/`.
- **`fromRight` is built but not used yet.** No public function walks backwards, but the factories are the reason this design exists, so they keep the option and a test exercises it.
- **Internal types stay loose.** The `array*` functions are generic over the element type, because their callers know it. `arrayReduce` and `baseReduce` take `unknown` accumulators: the public overloads already say what `A` is.
- **`baseFor`'s `keysFunc` takes `{}`.** In TypeScript, `{}` means "any value except `null` and `undefined`", primitives included, which is what `keys` will accept. `Object.keys` fits that type, which is why `baseForOwn` can pass it in this item.

**Alternatives.**

- **One generic path for everything** (3.1's design). It's less code, and modern engines inline small closures well, so the gap is smaller than it was in 2012 (inference). Lodash kept the split, and since these functions are its hottest code, the extra code is cheap compared with how often it runs.
- **Native methods for the array path** (`array.map(iteratee)`). They skip holes and handle subclasses and `Symbol.species`; Lodash wants dense, plain-array semantics, so it writes the loop.
- **Classes or objects instead of factories** (an `Iterator` class with a `reverse` flag). This works, but a closure made once at module load is lighter, and it matches the rest of Lodash's style.

**Where we depart from the original.**

- `if/else` blocks instead of the comma operator in `baseReduce`; the behavior is the same.
- **The dispatch is a ternary call, not `var func = isArray(c) ? arrayMap : baseMap; func(c, f)`.** TypeScript can't call a union of generic function types, and `Array.isArray` in a ternary also narrows `collection` to an array for `arrayMap`.
- `array!` in the `array*` loops. When `array` is `null`, `length` is `0` and the loop body never runs, but TypeScript can't connect `length` to `array`, so the non-null assertion states it.
- The inner callbacks name their third parameter `iterable` instead of shadowing `collection`.

**Things to watch out for**

- **Changing one path and not the other.** Any change to array semantics (holes, arguments, early exit) has to go into both `array*` and `createBaseEach`, or arrays and array-likes start behaving differently. The 3.1 tests cover both paths, and they're the safety net here.
- **`fromRight` loops are easy to get off by one.** Test both directions with at least three elements.
- **Preallocating with `Array(length)`.** Writing every index fills it. If a loop might skip writes, the result keeps holes; `baseMap` writes every index it visits, so it's safe.
- **`isArray` vs. `isArrayLike` decide different things.** `isArray` picks the fast loop; `isArrayLike` (inside `createBaseEach`) picks index versus keys.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/.internal/arrayEach.ts</code> (new)</summary>

```ts
import type { ListIterator } from "./types";

export function arrayEach<T>(
  array: ArrayLike<T> | null | undefined,
  iteratee: ListIterator<T, unknown>,
): ArrayLike<T> | null | undefined {
  let index = -1;
  const length = array == null ? 0 : array.length;

  while (++index < length) {
    iteratee(array![index], index, array!);
  }
  return array;
}
```

`while (++index < length)` starting from `-1` is Lodash's loop idiom; it does the same as a `for` loop. 3.4 adds the `=== false` check to this loop.

</details>

<details>
<summary><code>lodash/src/.internal/arrayMap.ts</code> (new)</summary>

```ts
import type { ListIterator } from "./types";

export function arrayMap<T, R>(
  array: ArrayLike<T> | null | undefined,
  iteratee: ListIterator<T, R>,
): R[] {
  let index = -1;
  const length = array == null ? 0 : array.length;
  const result: R[] = Array(length);

  while (++index < length) {
    result[index] = iteratee(array![index], index, array!);
  }
  return result;
}
```

The result is preallocated with `Array(length)` and filled by index.

</details>

<details>
<summary><code>lodash/src/.internal/arrayFilter.ts</code> (new)</summary>

```ts
import type { ListIterator } from "./types";

export function arrayFilter<T>(
  array: ArrayLike<T> | null | undefined,
  predicate: ListIterator<T, unknown>,
): T[] {
  let index = -1;
  const length = array == null ? 0 : array.length;
  let resIndex = 0;
  const result: T[] = [];

  while (++index < length) {
    const value = array![index];
    if (predicate(value, index, array!)) {
      result[resIndex++] = value;
    }
  }
  return result;
}
```

The result's size isn't known in advance, so `resIndex` tracks the next free slot.

</details>

<details>
<summary><code>lodash/src/.internal/arrayReduce.ts</code> (new)</summary>

```ts
import type { ReduceIteratee } from "./types";

export function arrayReduce<T>(
  array: ArrayLike<T> | null | undefined,
  iteratee: ReduceIteratee,
  accumulator: unknown,
  initAccum: boolean,
): unknown {
  let index = -1;
  const length = array == null ? 0 : array.length;

  if (initAccum && length) {
    accumulator = array![++index];
  }
  while (++index < length) {
    accumulator = iteratee(accumulator, array![index], index, array!);
  }
  return accumulator;
}
```

`initAccum && length` means an empty array with no accumulator returns the `undefined` it was given, without calling the iteratee.

</details>

<details>
<summary><code>lodash/src/.internal/createBaseFor.ts</code> (new)</summary>

```ts
import type { EachIteratee } from "./types";

export type KeysFunc = (object: {}) => string[];

export function createBaseFor(fromRight?: boolean) {
  return function <T extends {}>(
    object: T,
    iteratee: EachIteratee,
    keysFunc: KeysFunc,
  ): T {
    let index = -1;
    const iterable = Object(object);
    const props = keysFunc(object);
    let length = props.length;

    while (length--) {
      const key = props[fromRight ? length : ++index];
      iteratee(iterable[key], key, iterable);
    }
    return object;
  };
}
```

`KeysFunc` is exported because `baseForOwn` (and later `forIn`-style callers) pass their own key function. The returned function is generic, so `baseFor(object, ...)` returns the same type it was given.

</details>

<details>
<summary><code>lodash/src/.internal/baseFor.ts</code> (new)</summary>

```ts
import { createBaseFor } from "./createBaseFor";

export const baseFor = createBaseFor();
```

The factory runs once, when the module loads.

</details>

<details>
<summary><code>lodash/src/.internal/baseForOwn.ts</code> (new)</summary>

```ts
import { baseFor } from "./baseFor";
import type { EachIteratee } from "./types";

export function baseForOwn<T>(object: T, iteratee: EachIteratee): T {
  return object && baseFor(object, iteratee, Object.keys);
}
```

`Object.keys` is a stand-in until 3.3; it already has the `KeysFunc` shape.

</details>

<details>
<summary><code>lodash/src/.internal/createBaseEach.ts</code> (new)</summary>

```ts
import { isArrayLike } from "../isArrayLike";
import type { EachIteratee } from "./types";

export type EachFunc = <C>(collection: C, iteratee: EachIteratee) => C;

export function createBaseEach(eachFunc: EachFunc, fromRight?: boolean) {
  return function <C>(collection: C, iteratee: EachIteratee): C {
    if (collection == null) {
      return collection;
    }
    if (!isArrayLike(collection)) {
      return eachFunc(collection, iteratee);
    }
    const length = collection.length;
    let index = fromRight ? length : -1;
    const iterable = Object(collection);

    while (fromRight ? index-- : ++index < length) {
      iteratee(iterable[index], index, iterable);
    }
    return collection;
  };
}
```

`EachFunc` is generic so that `eachFunc(collection, iteratee)` returns the collection's own type, and so does the made function. After the `!isArrayLike` branch returns, TypeScript knows `collection` is array-like, so `collection.length` compiles.

</details>

<details>
<summary><code>lodash/src/.internal/baseEach.ts</code> (changed)</summary>

```diff
@@ -1,21 +1,4 @@
-     import { isArrayLike } from "../isArrayLike";
-     import type { EachIteratee } from "./types";
+  1  import { baseForOwn } from "./baseForOwn";
+  2  import { createBaseEach } from "./createBaseEach";
   3
-     export function baseEach<C>(collection: C, iteratee: EachIteratee): C {
-       if (collection == null) {
-         return collection;
-       }
-       const iterable = Object(collection);
-
-       if (isArrayLike(collection)) {
-         const length = collection.length;
-         for (let index = 0; index < length; index++) {
-           iteratee(iterable[index], index, iterable);
-         }
-       } else {
-         for (const key of Object.keys(iterable)) {
-           iteratee(iterable[key], key, iterable);
-         }
-       }
-       return collection;
-     }
+  4  export const baseEach = createBaseEach(baseForOwn);
```

The hand-written walker becomes one line. Its behavior is the same: array-likes by index, other objects through `baseForOwn` and `Object.keys`.

</details>

<details>
<summary><code>lodash/src/.internal/baseMap.ts</code> (new)</summary>

```ts
import { isArrayLike } from "../isArrayLike";
import { baseEach } from "./baseEach";
import type { EachIteratee } from "./types";

export function baseMap(
  collection: unknown,
  iteratee: EachIteratee,
): unknown[] {
  let index = -1;
  const result: unknown[] = isArrayLike(collection)
    ? Array(collection.length)
    : [];

  baseEach(collection, (value, key, iterable) => {
    result[++index] = iteratee(value, key, iterable);
  });
  return result;
}
```

The block body `{ result[++index] = ... }` returns `undefined`. 3.4 shows why it must not return the assigned value.

</details>

<details>
<summary><code>lodash/src/.internal/baseFilter.ts</code> (new)</summary>

```ts
import { baseEach } from "./baseEach";
import type { EachIteratee } from "./types";

export function baseFilter(
  collection: unknown,
  predicate: EachIteratee,
): unknown[] {
  const result: unknown[] = [];

  baseEach(collection, (value, key, iterable) => {
    if (predicate(value, key, iterable)) {
      result.push(value);
    }
  });
  return result;
}
```

</details>

<details>
<summary><code>lodash/src/.internal/baseReduce.ts</code> (new)</summary>

```ts
import type { EachFunc } from "./createBaseEach";
import type { ReduceIteratee } from "./types";

export function baseReduce(
  collection: unknown,
  iteratee: ReduceIteratee,
  accumulator: unknown,
  initAccum: boolean,
  eachFunc: EachFunc,
): unknown {
  eachFunc(collection, (value, key, iterable) => {
    if (initAccum) {
      initAccum = false;
      accumulator = value;
    } else {
      accumulator = iteratee(accumulator, value, key, iterable);
    }
  });
  return accumulator;
}
```

`eachFunc` is a parameter, not an import, so a future `reduceRight` can pass a reversed walker.

</details>

<details>
<summary><code>lodash/src/forEach.ts</code> (changed)</summary>

```diff
@@ -1,3 +1,4 @@
+  1  import { arrayEach } from "./.internal/arrayEach";
   2  import { baseEach } from "./.internal/baseEach";
   3  import { castFunction } from "./.internal/castFunction";
   4  import type {
@@ -23,5 +24,8 @@
  24    iteratee?: unknown,
  25  ): T;
  26  export function forEach(collection: unknown, iteratee?: unknown): unknown {
-       return baseEach(collection, castFunction<EachIteratee>(iteratee));
+ 27    const fn = castFunction<EachIteratee>(iteratee);
+ 28    return Array.isArray(collection)
+ 29      ? arrayEach(collection, fn)
+ 30      : baseEach(collection, fn);
  31  }
```

</details>

<details>
<summary><code>lodash/src/map.ts</code> (changed)</summary>

```diff
@@ -1,4 +1,5 @@
-     import { baseEach } from "./.internal/baseEach";
+  1  import { arrayMap } from "./.internal/arrayMap";
+  2  import { baseMap } from "./.internal/baseMap";
   3  import { castFunction } from "./.internal/castFunction";
   4  import type {
   5    EachIteratee,
@@ -20,10 +21,7 @@
  21  ): T[keyof T][];
  22  export function map(collection: unknown, iteratee?: unknown): unknown[] {
  23    const fn = castFunction<EachIteratee>(iteratee);
-       const result: unknown[] = [];
-
-       baseEach(collection, (value, key, iterable) => {
-         result.push(fn(value, key, iterable));
-       });
-       return result;
+ 24    return Array.isArray(collection)
+ 25      ? arrayMap(collection, fn)
+ 26      : baseMap(collection, fn);
  27  }
```

The result-building moves into `arrayMap` and `baseMap`.

</details>

<details>
<summary><code>lodash/src/filter.ts</code> (changed)</summary>

```diff
@@ -1,4 +1,5 @@
-     import { baseEach } from "./.internal/baseEach";
+  1  import { arrayFilter } from "./.internal/arrayFilter";
+  2  import { baseFilter } from "./.internal/baseFilter";
   3  import { castFunction } from "./.internal/castFunction";
   4  import type {
   5    EachIteratee,
@@ -16,12 +17,7 @@
  17  ): T[keyof T][];
  18  export function filter(collection: unknown, predicate?: unknown): unknown[] {
  19    const fn = castFunction<EachIteratee>(predicate);
-       const result: unknown[] = [];
-
-       baseEach(collection, (value, key, iterable) => {
-         if (fn(value, key, iterable)) {
-           result.push(value);
-         }
-       });
-       return result;
+ 20    return Array.isArray(collection)
+ 21      ? arrayFilter(collection, fn)
+ 22      : baseFilter(collection, fn);
  23  }
```

</details>

<details>
<summary><code>lodash/src/reduce.ts</code> (changed)</summary>

```diff
@@ -1,4 +1,6 @@
+  1  import { arrayReduce } from "./.internal/arrayReduce";
   2  import { baseEach } from "./.internal/baseEach";
+  3  import { baseReduce } from "./.internal/baseReduce";
   4  import { castFunction } from "./.internal/castFunction";
   5  import type {
   6    MemoListIterator,
@@ -30,15 +32,9 @@
  32    accumulator?: unknown,
  33  ): unknown {
  34    const fn = castFunction<ReduceIteratee>(iteratee);
-       let initAccum = arguments.length < 3;
+ 35    const initAccum = arguments.length < 3;
  36
-       baseEach(collection, (value, key, iterable) => {
-         if (initAccum) {
-           initAccum = false;
-           accumulator = value;
-         } else {
-           accumulator = fn(accumulator, value, key, iterable);
-         }
-       });
-       return accumulator;
+ 37    return Array.isArray(collection)
+ 38      ? arrayReduce(collection, fn, accumulator, initAccum)
+ 39      : baseReduce(collection, fn, accumulator, initAccum, baseEach);
  40  }
```

`initAccum` becomes a `const`: the public function only computes it, and the walkers keep their own copy as a parameter.

</details>

<details>
<summary><code>lodash/test/arrayHelpers.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { arrayEach } from "../src/.internal/arrayEach";
import { arrayFilter } from "../src/.internal/arrayFilter";
import { arrayMap } from "../src/.internal/arrayMap";
import { arrayReduce } from "../src/.internal/arrayReduce";

const add = (a: unknown, b: unknown) => (a as number) + (b as number);

describe("array helpers", () => {
  it("arrayEach calls the iteratee per index and returns the array", () => {
    const array = [1, 2];
    const seen: number[] = [];
    expect(arrayEach(array, (value) => seen.push(value))).toBe(array);
    expect(seen).toEqual([1, 2]);
  });

  it("arrayMap fills a result array of the same length", () => {
    expect(arrayMap([1, 2], (n) => n * 2)).toEqual([2, 4]);
    expect(arrayMap(null, (n) => n)).toEqual([]);
  });

  it("arrayFilter keeps accepted values", () => {
    expect(arrayFilter([1, 2, 3], (n) => n != 2)).toEqual([1, 3]);
  });

  it("arrayReduce starts from the first element only when asked", () => {
    expect(arrayReduce([1, 2, 3], add, undefined, true)).toBe(6);
    expect(arrayReduce([1, 2, 3], add, 10, false)).toBe(16);
    expect(arrayReduce([], add, undefined, true)).toBe(undefined);
  });
});
```

The four array functions are internal, so they share one test file imported from `src/.internal/`, like `baseSlice.test.ts`.

</details>

<details>
<summary><code>lodash/test/baseEach.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { baseEach } from "../src/.internal/baseEach";
import { baseFilter } from "../src/.internal/baseFilter";
import { baseFor } from "../src/.internal/baseFor";
import { baseForOwn } from "../src/.internal/baseForOwn";
import { baseMap } from "../src/.internal/baseMap";
import { baseReduce } from "../src/.internal/baseReduce";
import { createBaseEach } from "../src/.internal/createBaseEach";
import { createBaseFor } from "../src/.internal/createBaseFor";

describe("baseFor", () => {
  it("walks the keys keysFunc returns and returns the object", () => {
    const object = { a: 1, b: 2 };
    const seen: unknown[] = [];
    const result = baseFor(object, (_v, key) => seen.push(key), Object.keys);
    expect(seen).toEqual(["a", "b"]);
    expect(result).toBe(object);
  });

  it("walks the keys backwards when made with fromRight", () => {
    const seen: unknown[] = [];
    const forRight = createBaseFor(true);
    forRight({ a: 1, b: 2 }, (_v, key) => seen.push(key), Object.keys);
    expect(seen).toEqual(["b", "a"]);
  });

  it("baseForOwn skips nullish objects", () => {
    expect(baseForOwn(null, () => {})).toBe(null);
  });
});

describe("baseEach", () => {
  it("walks array-likes by index and objects with baseForOwn", () => {
    const seen: unknown[] = [];
    baseEach({ length: 2, 0: "a", 1: "b" }, (value) => seen.push(value));
    baseEach({ x: 1 }, (value, key) => seen.push([key, value]));
    expect(seen).toEqual(["a", "b", ["x", 1]]);
  });

  it("passes a boxed string as the collection", () => {
    let collection: unknown;
    baseEach("a", (_v, _k, c) => (collection = c));
    expect(typeof collection).toBe("object");
  });

  it("walks backwards when made with fromRight", () => {
    const eachRight = createBaseEach(baseForOwn, true);
    const seen: unknown[] = [];
    eachRight([1, 2, 3], (value) => seen.push(value));
    expect(seen).toEqual([3, 2, 1]);
  });
});

describe("baseMap, baseFilter and baseReduce", () => {
  it("build on baseEach", () => {
    const double = (v: unknown) => (v as number) * 2;
    expect(baseMap({ a: 1, b: 2 }, double)).toEqual([2, 4]);
    expect(baseFilter({ a: 1, b: 2 }, (v) => v == 2)).toEqual([2]);
    const concat = (acc: unknown, v: unknown) => `${acc}${v}`;
    const object = { a: "x", b: "y" };
    expect(baseReduce(object, concat, undefined, true, baseEach)).toBe("xy");
  });
});
```

The `fromRight` tests make functions that no public function uses yet; they show what the factories are for.

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  25 passed (25)` and `Tests  104 passed (104)`; typecheck exits with code 0. The 3.1 tests are unchanged and still pass.

### What Learnt

- Lodash's collection functions have two paths: `Array.isArray` sends real arrays to tight loops (`arrayEach`, `arrayMap`, `arrayFilter`, `arrayReduce`) that call the user's function directly, and everything else goes through `baseEach` plus a wrapping closure.
- `createBaseEach(eachFunc, fromRight)` answers "how do I walk a collection?" (index for array-likes, `eachFunc` otherwise), and `createBaseFor(fromRight)` answers "how do I walk an object's keys?" (whatever `keysFunc` returns). `baseEach = createBaseEach(baseForOwn)` connects them.
- Factories that close over options such as `fromRight` give forward and backward versions of the same loop (`baseEach` and `baseEachRight`, `baseFor` and `baseForRight`) without copying code.
- Passing the varying part as a parameter (`keysFunc` in `baseFor`, `eachFunc` in `baseReduce`) lets one loop serve `forOwn` and `forIn`, or `reduce` and `reduceRight`.
- `while (fromRight ? index-- : ++index < length)` walks either way with one loop: the post-decrement tests the old value, so the body sees `length - 1` down to `0`.
- When two code paths implement the same contract, tests written against the contract (here, 3.1's tests) are what keep a performance refactor safe.

## 3.3 `keys` vs. `keysIn`, and How `arrayLikeKeys` Handles Sparse Arrays and `arguments`

### Goal and Requirements

As a Lodash user, I want `keys` to list an object's own enumerable keys and `keysIn` to add inherited ones, with arrays, `arguments`, strings and typed arrays listed by index, so that the keys I see are exactly the ones `forEach` visits. This item writes them and switches `baseForOwn` and `isEmpty` over to them.

Acceptance checks:

1. `keys({ a: 1, b: 2 })` → `["a", "b"]`. For `class Foo { a = 1; b = 2 }` with `c` added to `Foo.prototype`, `keys(new Foo())` → `["a", "b"]` and `keysIn(new Foo())` → `["a", "b", "c"]`.
2. `keys([1, , 3])` → `["0", "1", "2"]` (`Object.keys` gives `["0", "2"]`); after `array.foo = "x"` → `["0", "1", "2", "foo"]`.
3. `keys` of an `arguments` object with two arguments → `["0", "1"]` (no `length`, no `callee`); `keys("hi")` → `["0", "1"]`; `keys(new Uint8Array(2))` → `["0", "1"]`.
4. `keys({ 0: "a", length: 1 })` → `["0", "length"]`.
5. With `Foo.prototype = { constructor: Foo, greet() {} }`: `keys(Foo.prototype)` → `["greet"]`, `keysIn(Object.create(Foo.prototype))` → `["greet"]`, `keysIn(Foo.prototype)` → `["greet"]`; but `keys({ constructor: 1 })` and `keysIn({ constructor: 1 })` → `["constructor"]`.
6. `keys(null)`, `keys(undefined)`, `keys(1)`, `keysIn(null)` → `[]`; `keysIn("hi")` → `["0", "1"]`; `keysIn([1, 2])` with `foo` added → `["0", "1", "foo"]`.
7. `isIndex("1", 3)` → `true`; `isIndex("01", 3)`, `isIndex("", 3)`, `isIndex(" 1", 3)`, `isIndex("1.0", 3)`, `isIndex(Symbol("1"), 3)` → `false`; `isIndex(5)` → `true`; `isIndex(2 ** 53)` → `false`.
8. `forEach(Foo.prototype, fn)` with the prototype from check 5 visits only `"greet"`.

### Analysis

**What this means to a user.**

```js
_.keys([1, , 3]);           // ['0', '1', '2']
Object.keys([1, , 3]);      // ['0', '2']

function Foo() { this.a = 1; }
Foo.prototype.c = 3;
_.keys(new Foo);            // ['a']
_.keysIn(new Foo);          // ['a', 'c']
_.keys('hi');               // ['0', '1']
```

`keys` is `Object.keys` with Lodash's rules: array-likes list every index from `0` to `length - 1`, and a prototype object hides its `constructor`. `keysIn` adds inherited enumerable keys, like `for...in`. They matter beyond their own use: `forOwn`, `assign`, `isEqual`'s object comparison, `cloneDeep` and `merge` all get their key lists from `keys` or `keysIn`.

**Concepts.**

- **Own vs. inherited, enumerable vs. not.** `Object.keys` returns own enumerable string keys. `for...in` returns own and inherited enumerable string keys. Neither returns symbol keys or non-enumerable properties. Class methods are non-enumerable; class fields and properties assigned with `=` are enumerable.

- **Array indexes are strings.** Property keys are strings (or symbols), so `array[1]` reads the property `"1"`. Only *canonical* numeric strings are indexes: `"01"`, `"1.0"` and `" 1"` are ordinary properties.

  ```js
  const a = [];
  a["01"] = "x";
  a.length;            // 0: "01" isn't an index
  ```

- **What `for...in` sees on array-likes.** On an array it lists the indexes that exist (not holes) and any extra enumerable properties. On `arguments` it lists the indexes: `length` and `callee` are non-enumerable. On a string primitive, `for...in` boxes it and lists the indexes.

- **Prototype objects and `constructor`.** A default prototype's `constructor` is non-enumerable. Replacing the prototype with a literal, `Foo.prototype = { constructor: Foo, ... }`, a common pattern, makes it enumerable. Chapter 2's `isPrototype` recognizes such objects.

**How the original implements it.** In `lodash.js`:

```js
function keys(object) {
  return isArrayLike(object) ? arrayLikeKeys(object) : baseKeys(object);
}

function keysIn(object) {
  return isArrayLike(object) ? arrayLikeKeys(object, true) : baseKeysIn(object);
}

function arrayLikeKeys(value, inherited) {
  var isArr = isArray(value),
      isArg = !isArr && isArguments(value),
      isBuff = !isArr && !isArg && isBuffer(value),
      isType = !isArr && !isArg && !isBuff && isTypedArray(value),
      skipIndexes = isArr || isArg || isBuff || isType,
      result = skipIndexes ? baseTimes(value.length, String) : [],
      length = result.length;

  for (var key in value) {
    if ((inherited || hasOwnProperty.call(value, key)) &&
        !(skipIndexes && (
           // Safari 9 has enumerable `arguments.length` in strict mode.
           key == 'length' ||
           // Node.js 0.10 has enumerable non-index properties on buffers.
           (isBuff && (key == 'offset' || key == 'parent')) ||
           // PhantomJS 2 has enumerable non-index properties on typed arrays.
           (isType && (key == 'buffer' || key == 'byteLength' || key == 'byteOffset')) ||
           // Skip index properties.
           isIndex(key, length)
        ))) {
      result.push(key);
    }
  }
  return result;
}
```

Walk through `arrayLikeKeys`:

1. **Is this a "real" list?** Arrays, `arguments`, buffers and typed arrays are lists whose indexes are known from `length`. For them `skipIndexes` is `true`.
2. **Generate the indexes.** `baseTimes(n, String)` calls `String(0)`, `String(1)`, ... and returns `["0", "1", ...]`. Every index from `0` to `length - 1` is listed, *including holes*. The comment on `baseKeys` in `lodash.js` says this is on purpose: it's "the base implementation of `_.keys` which doesn't treat sparse arrays as dense", which means `_.keys` does. So `keys(array)` matches what `forEach(array)` visits.
3. **Add the other keys.** `for...in` finds everything enumerable, and the condition drops what's already listed: index keys (`isIndex(key, length)`), and keys that buggy engines wrongly made enumerable (`length` in Safari 9, buffer and typed-array internals in Node 0.10 and PhantomJS 2). `inherited` decides whether inherited keys count.
4. **Other array-likes** (strings, `{ 0: "a", length: 1 }`) have `skipIndexes` `false`. Nothing is generated, and `for...in` lists their own keys, `length` included. A string's own keys are exactly its indexes, so `keys("hi")` is `["0", "1"]`.

`isIndex` has to accept string keys, because `for...in` produces strings:

```js
var reIsUint = /^(?:0|[1-9]\d*)$/;

function isIndex(value, length) {
  var type = typeof value;
  length = length == null ? MAX_SAFE_INTEGER : length;

  return !!length &&
    (type == 'number' ||
      (type != 'symbol' && reIsUint.test(value))) &&
        (value > -1 && value % 1 == 0 && value < length);
}
```

`reIsUint` accepts `"0"` or a digit string without a leading zero: the canonical form. Without it, `"" % 1 == 0` and `"" < length` both coerce `""` to `0`, so `""` would pass as index `0`, and `"01"` would pass as `1`. `type != 'symbol'` comes first because `RegExp.prototype.test` converts its argument to a string, which throws a `TypeError` for a symbol. The `length` default, `MAX_SAFE_INTEGER`, lets callers ask "could this be an index of something?"

The non-array-like side:

```js
function baseKeys(object) {
  if (!isPrototype(object)) {
    return nativeKeys(object);
  }
  var result = [];
  for (var key in Object(object)) {
    if (hasOwnProperty.call(object, key) && key != 'constructor') {
      result.push(key);
    }
  }
  return result;
}

function baseKeysIn(object) {
  if (!isObject(object)) {
    return nativeKeysIn(object);
  }
  var isProto = isPrototype(object),
      result = [];

  for (var key in object) {
    if (!(key == 'constructor' && (isProto || !hasOwnProperty.call(object, key)))) {
      result.push(key);
    }
  }
  return result;
}

function nativeKeysIn(object) {
  var result = [];
  if (object != null) {
    for (var key in Object(object)) {
      result.push(key);
    }
  }
  return result;
}
```

- `nativeKeys` is `overArg(Object.keys, Object)`, which is `Object.keys(Object(value))`. In ES5, `Object.keys` threw a `TypeError` on primitives; ES2015 changed it to box them. The `Object` step keeps `_.keys(1)` working on ES5 engines.
- `baseKeys` takes the slow path only for prototype objects, and there it drops `constructor`.
- `baseKeysIn` drops `constructor` when it's inherited (an instance of `Foo` would otherwise show its prototype's enumerable `constructor`) or when the object is itself a prototype. An ordinary object's own `constructor` key, as in `{ constructor: 1 }`, is kept: there it's data.
- Primitives skip all that: `nativeKeysIn` boxes them and lists everything.

**Edge cases.**

- Holes are listed by `keys` but not by `Object.keys`; extra properties on an array come after the indexes.
- A typed array's `buffer`, `byteLength` and `byteOffset` are getters on the prototype and non-enumerable, so modern engines never list them.
- An `arguments` object whose `length` was changed (`arguments.length = 5`) lists five indexes, because `baseTimes` trusts `length`.
- Symbol keys and non-enumerable properties are never listed.
- `keysIn` lists properties added to `Object.prototype` by other code (prototype pollution), because `for...in` does.

**Out of scope.** `forOwn`, `forIn` and `values` aren't on the roadmap. Chapter 4's `baseSet` uses `isIndex` with numbers and strings, and gets it from this item. Chapters 6 and 8 use `keys` and `keysIn` for object comparison and cloning.

**Relation to the current code.** Chapter 1 wrote a numbers-only `isIndex` for `isIterateeCall`, and its doc said Chapter 4 would extend it to strings. `arrayLikeKeys` needs the string form first, so the extension moves here; `isIterateeCall` passes numbers and is unaffected. `isPrototype` (2.4) and `isArguments` and `isTypedArray` (2.3) are reused. Two stand-ins are retired: `baseForOwn` switches from `Object.keys` to `keys`, and `isEmpty`'s prototype branch switches from an inline filter to `baseKeys`, as the Chapter 2 doc planned.

### Design and Implementation

**Decisions.**

- **`keys` and `keysIn` are public (`src/`); `arrayLikeKeys`, `baseKeys`, `baseKeysIn` and `baseTimes` are internal.** `nativeKeysIn` is a private function inside `baseKeysIn.ts`, its only user. `nativeKeys` becomes `Object.keys(Object(object))` inline.
- **`isIndex` takes `unknown` and an optional `length`.** That's the original's contract.
- **Keep the Safari 9 `length` check, drop the Node 0.10 and PhantomJS checks.** The `length` check costs one comparison and protects against a real engine quirk with `arguments`. The other two describe properties that modern engines don't make enumerable.
- **No `isBuffer`.** As in 2.4, a Node `Buffer` is a `Uint8Array`, so `isTypedArray` covers it.
- **`baseForOwn` imports the public `keys`.** That's what the original does; `isIterateeCall` already imports public functions the same way.

**Alternatives.**

- **`Object.keys` everywhere.** It's simpler and faster, but holes disappear (so `keys` and `forEach` disagree about sparse arrays), and a prototype's `constructor` shows up. Lodash chose consistency between its own functions over matching the native one.
- **`Reflect.ownKeys`.** It includes symbols and non-enumerable keys. That's a different question ("every own key") from the one Lodash asks ("enumerable data keys"), and it didn't exist in ES5.
- **Listing indexes with `for...in` alone.** It skips holes and offers no place to fix engine quirks. Generating indexes from `length` is also cheaper than testing each one.

**Where we depart from the original.**

- No `isBuffer` branch, and no Node 0.10 or PhantomJS keys.
- `isIndex` gets its string support in Chapter 3, not Chapter 4 as the Chapter 1 doc said.
- `value as string` and `value as number` casts in `isIndex`: the comparisons rely on JavaScript's coercion of `"3"` to `3`, which TypeScript only allows when told.

**Things to watch out for**

- **`for...in` keys are strings.** Comparing them with numbers works only through coercion, and coercion also accepts `""`, `"01"` and `" 1"`. That's what `reIsUint` is for.
- **`keys(array)` isn't `Object.keys(array)` for sparse arrays.** Code that switches between the two changes behavior on holes.
- **A plain object with `length` is listed by its own keys** (`["0", "length"]`) by `keys`, but walked by index by `forEach`. `keys` uses `skipIndexes` only for real lists; `forEach` uses `isArrayLike`.
- **`keysIn` picks up `Object.prototype` pollution.** Use `keys` when you mean "this object's data".

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/.internal/isIndex.ts</code> (changed)</summary>

```diff
@@ -1,9 +1,22 @@
+  1  const MAX_SAFE_INTEGER = 9007199254740991;
+  2  const reIsUint = /^(?:0|[1-9]\d*)$/;
+  3
   4  /**
   5   * Check whether value is a valid index into a collection of length - "length", i.e. an integer with 0 <= value < length
-      * @param value
-      * @param length
+  6   * @param value a number, or a canonical integer string such as "3" (a key from for...in)
+  7   * @param length defaults to MAX_SAFE_INTEGER
   8   * @returns true if value is a valid index, false otherwise.
   9   */
-     export function isIndex(value: number, length: number): boolean {
-       return !!length && value > -1 && value % 1 == 0 && value < length;
+ 10  export function isIndex(value: unknown, length?: number): boolean {
+ 11    const type = typeof value;
+ 12    length = length == null ? MAX_SAFE_INTEGER : length;
+ 13
+ 14    return (
+ 15      !!length &&
+ 16      (type == "number" ||
+ 17        (type != "symbol" && reIsUint.test(value as string))) &&
+ 18      (value as number) > -1 &&
+ 19      (value as number) % 1 == 0 &&
+ 20      (value as number) < length
+ 21    );
  22  }
```

`length = length == null ? ... : length` reassigns a parameter, as the original does. The comparisons after `reIsUint.test` run on a value already known to be a number or a canonical digit string.

</details>

<details>
<summary><code>lodash/src/.internal/baseTimes.ts</code> (new)</summary>

```ts
export function baseTimes<R>(n: number, iteratee: (index: number) => R): R[] {
  let index = -1;
  const result: R[] = Array(n);

  while (++index < n) {
    result[index] = iteratee(index);
  }
  return result;
}
```

Passing `String` as the iteratee turns each index into its key: `String(2)` is `"2"`.

</details>

<details>
<summary><code>lodash/src/.internal/arrayLikeKeys.ts</code> (new)</summary>

```ts
import { isArguments } from "../isArguments";
import { isTypedArray } from "../isTypedArray";
import { baseTimes } from "./baseTimes";
import { isIndex } from "./isIndex";

const hasOwnProperty = Object.prototype.hasOwnProperty;

export function arrayLikeKeys(
  value: ArrayLike<unknown>,
  inherited?: boolean,
): string[] {
  const isArr = Array.isArray(value);
  const isArg = !isArr && isArguments(value);
  const isType = !isArr && !isArg && isTypedArray(value);
  const skipIndexes = isArr || isArg || isType;
  const result: string[] = skipIndexes ? baseTimes(value.length, String) : [];
  const length = result.length;

  for (const key in value) {
    if (
      (inherited || hasOwnProperty.call(value, key)) &&
      !(
        skipIndexes &&
        // Safari 9 has an enumerable `arguments.length` in strict mode.
        (key == "length" || isIndex(key, length))
      )
    ) {
      result.push(key);
    }
  }
  return result;
}
```

The `isArr`, `isArg`, `isType` chain checks each type only if the earlier ones failed, so arrays never reach `getTag`. `length` is the generated index count, so `isIndex(key, length)` drops exactly the keys already listed.

</details>

<details>
<summary><code>lodash/src/.internal/baseKeys.ts</code> (new)</summary>

```ts
import { isPrototype } from "./isPrototype";

const hasOwnProperty = Object.prototype.hasOwnProperty;

export function baseKeys(object: unknown): string[] {
  if (!isPrototype(object)) {
    return Object.keys(Object(object));
  }
  const result: string[] = [];
  for (const key in Object(object)) {
    if (hasOwnProperty.call(object, key) && key != "constructor") {
      result.push(key);
    }
  }
  return result;
}
```

`Object(object)` turns `null` and `undefined` into `{}`, so `keys(null)` is `[]` instead of a `TypeError`.

</details>

<details>
<summary><code>lodash/src/.internal/baseKeysIn.ts</code> (new)</summary>

```ts
import { isObject } from "../isObject";
import { isPrototype } from "./isPrototype";

const hasOwnProperty = Object.prototype.hasOwnProperty;

export function baseKeysIn(object: unknown): string[] {
  if (!isObject(object)) {
    return nativeKeysIn(object);
  }
  const isProto = isPrototype(object);
  const result: string[] = [];

  for (const key in object) {
    if (
      !(key == "constructor" && (isProto || !hasOwnProperty.call(object, key)))
    ) {
      result.push(key);
    }
  }
  return result;
}

function nativeKeysIn(object: unknown): string[] {
  const result: string[] = [];
  if (object != null) {
    for (const key in Object(object)) {
      result.push(key);
    }
  }
  return result;
}
```

The condition is the original's, negated as a whole: keep a key unless it's `constructor` and either the object is a prototype or the key is inherited.

</details>

<details>
<summary><code>lodash/src/keys.ts</code> (new)</summary>

```ts
import { arrayLikeKeys } from "./.internal/arrayLikeKeys";
import { baseKeys } from "./.internal/baseKeys";
import { isArrayLike } from "./isArrayLike";

export function keys(object: unknown): string[] {
  return isArrayLike(object) ? arrayLikeKeys(object) : baseKeys(object);
}
```

</details>

<details>
<summary><code>lodash/src/keysIn.ts</code> (new)</summary>

```ts
import { arrayLikeKeys } from "./.internal/arrayLikeKeys";
import { baseKeysIn } from "./.internal/baseKeysIn";
import { isArrayLike } from "./isArrayLike";

export function keysIn(object: unknown): string[] {
  return isArrayLike(object) ? arrayLikeKeys(object, true) : baseKeysIn(object);
}
```

`keys` and `keysIn` differ only in the `inherited` flag and in the non-array-like helper.

</details>

<details>
<summary><code>lodash/src/.internal/baseForOwn.ts</code> (changed)</summary>

```diff
@@ -1,6 +1,7 @@
+  1  import { keys } from "../keys";
   2  import { baseFor } from "./baseFor";
   3  import type { EachIteratee } from "./types";
   4
   5  export function baseForOwn<T>(object: T, iteratee: EachIteratee): T {
-       return object && baseFor(object, iteratee, Object.keys);
+  6    return object && baseFor(object, iteratee, keys);
   7  }
```

Now an object walk skips a prototype's `constructor`, as `keys` does.

</details>

<details>
<summary><code>lodash/src/isEmpty.ts</code> (changed)</summary>

```diff
@@ -1,3 +1,4 @@
+  1  import { baseKeys } from "./.internal/baseKeys";
   2  import { getTag } from "./.internal/getTag";
   3  import { isPrototype } from "./.internal/isPrototype";
   4  import { isArguments } from "./isArguments";
@@ -27,7 +28,7 @@
  28      return !(value as Map<unknown, unknown> | Set<unknown>).size;
  29    }
  30    if (isPrototype(value)) {
-         return !Object.keys(value).some((key) => key != "constructor");
+ 31      return !baseKeys(value).length;
  32    }
  33    for (const key in value as object) {
  34      if (hasOwnProperty.call(value, key)) {
```

This is the line the original has. The 2.4 tests cover it and pass unchanged.

</details>

<details>
<summary><code>lodash/src/index.ts</code> (changed)</summary>

```diff
@@ -21,3 +21,5 @@
  21  export { map } from "./map";
  22  export { filter } from "./filter";
  23  export { reduce } from "./reduce";
+ 24  export { keys } from "./keys";
+ 25  export { keysIn } from "./keysIn";
```

</details>

<details>
<summary><code>lodash/test/isIndex.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { isIndex } from "../src/.internal/isIndex";

describe("isIndex", () => {
  it("accepts integers in [0, length)", () => {
    expect(isIndex(0, 3)).toBe(true);
    expect(isIndex(2, 3)).toBe(true);
    expect(isIndex(3, 3)).toBe(false);
    expect(isIndex(-1, 3)).toBe(false);
    expect(isIndex(1.5, 3)).toBe(false);
  });

  it("accepts canonical integer strings only", () => {
    expect(isIndex("1", 3)).toBe(true);
    expect(isIndex("01", 3)).toBe(false);
    expect(isIndex("", 3)).toBe(false);
    expect(isIndex(" 1", 3)).toBe(false);
    expect(isIndex("1.0", 3)).toBe(false);
    expect(isIndex(Symbol("1"), 3)).toBe(false);
  });

  it("defaults length to MAX_SAFE_INTEGER", () => {
    expect(isIndex(5)).toBe(true);
    expect(isIndex(2 ** 53)).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/keys.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { keys } from "../src/index";

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("keys", () => {
  it("returns own enumerable keys of objects", () => {
    class Foo {
      a = 1;
      b = 2;
    }
    Object.assign(Foo.prototype, { c: 3 });
    expect(keys({ a: 1, b: 2 })).toEqual(["a", "b"]);
    expect(keys(new Foo())).toEqual(["a", "b"]);
  });

  it("treats sparse arrays as dense and keeps extra keys", () => {
    const array: unknown[] = [1, , 3];
    expect(Object.keys(array)).toEqual(["0", "2"]);
    expect(keys(array)).toEqual(["0", "1", "2"]);
    (array as unknown as { foo: string }).foo = "x";
    expect(keys(array)).toEqual(["0", "1", "2", "foo"]);
  });

  it("lists indexes of arguments, strings and typed arrays", () => {
    expect(keys(toArgs(1, 2))).toEqual(["0", "1"]);
    expect(keys("hi")).toEqual(["0", "1"]);
    expect(keys(new Uint8Array(2))).toEqual(["0", "1"]);
  });

  it("reads own keys of a plain object with a length", () => {
    expect(keys({ 0: "a", length: 1 })).toEqual(["0", "length"]);
  });

  it("skips constructor on prototype objects", () => {
    function Foo() {}
    Foo.prototype = { constructor: Foo, greet() {} };
    expect(keys(Foo.prototype)).toEqual(["greet"]);
    expect(keys({ constructor: 1 })).toEqual(["constructor"]);
  });

  it("returns [] for null, undefined and numbers", () => {
    expect(keys(null)).toEqual([]);
    expect(keys(undefined)).toEqual([]);
    expect(keys(1)).toEqual([]);
  });
});
```

`Object.assign(Foo.prototype, { c: 3 })` adds an enumerable property to the class prototype without a type cast. `Foo.prototype = { ... }` on a `function` compiles in TypeScript, as in the 2.4 `isEmpty` test.

</details>

<details>
<summary><code>lodash/test/keysIn.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { keysIn } from "../src/index";

describe("keysIn", () => {
  it("adds inherited enumerable keys", () => {
    class Foo {
      a = 1;
      b = 2;
    }
    Object.assign(Foo.prototype, { c: 3 });
    expect(keysIn(new Foo())).toEqual(["a", "b", "c"]);
  });

  it("skips an inherited constructor but keeps an own one", () => {
    function Foo() {}
    Foo.prototype = { constructor: Foo, greet() {} };
    expect(keysIn(Object.create(Foo.prototype))).toEqual(["greet"]);
    expect(keysIn(Foo.prototype)).toEqual(["greet"]);
    expect(keysIn({ constructor: 1 })).toEqual(["constructor"]);
  });

  it("handles arrays and primitives", () => {
    const array: unknown[] = [1, 2];
    (array as unknown as { foo: string }).foo = "x";
    expect(keysIn(array)).toEqual(["0", "1", "foo"]);
    expect(keysIn("hi")).toEqual(["0", "1"]);
    expect(keysIn(null)).toEqual([]);
  });
});
```

`Object.create(Foo.prototype)` makes an instance without calling `Foo`, which TypeScript won't `new` because it's a plain function.

</details>

<details>
<summary><code>lodash/test/forEach.test.ts</code> (changed)</summary>

```diff
@@ -27,6 +27,16 @@
  27      ]);
  28    });
  29
+ 30    it("skips constructor when walking a prototype object", () => {
+ 31      function Foo() {}
+ 32      Foo.prototype = { constructor: Foo, greet() {} };
+ 33      const seen: string[] = [];
+ 34      forEach(Foo.prototype, (_value, key) => {
+ 35        seen.push(key);
+ 36      });
+ 37      expect(seen).toEqual(["greet"]);
+ 38    });
+ 39
  40    it("returns null and undefined without calling the iteratee", () => {
  41      let called = false;
  42      expect(forEach(null, () => (called = true))).toBe(null);
```

This test fails before `baseForOwn` switches to `keys`: `Object.keys` lists `constructor` too.

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  28 passed (28)` and `Tests  117 passed (117)`; typecheck exits with code 0. The public tests give the same result with Lodash 4.17.21.

### What Learnt

- `keys` lists own enumerable keys and `keysIn` adds inherited ones; both list arrays, `arguments` and typed arrays by generating every index from `0` to `length - 1`, then add any other enumerable keys.
- Generating indexes from `length` (`baseTimes(length, String)`) makes `keys` treat sparse arrays as dense, which keeps `keys` consistent with what `forEach` visits. `Object.keys` skips holes.
- Property keys are strings, and only canonical digit strings are array indexes. `isIndex` tests `/^(?:0|[1-9]\d*)$/` first, because coercion alone accepts `""` as `0` and `"01"` as `1`; it checks for symbols first, because converting a symbol to a string throws.
- Lodash hides `constructor` on prototype objects (`Foo.prototype = { constructor: Foo }` makes it enumerable) and, in `keysIn`, whenever it's inherited, but keeps an own `constructor` on an ordinary object, where it's data.
- `Object.keys(Object(value))` makes key listing safe for primitives and `null` on ES5 engines, where `Object.keys` threw on non-objects.
- Engine bugs such as Safari 9's enumerable `arguments.length` get one targeted check, with a comment naming the engine, so the check can be removed when the engine is gone.

## 3.4 Stopping Early With `return false`

### Goal and Requirements

As a Lodash user, I want to stop `forEach` by returning `false` from the iteratee, so that I can end a search without throwing an exception. Only an explicit `false` stops; `map`, `filter` and `reduce` always visit everything.

Acceptance checks:

1. `forEach([1, 2, 3], n => { seen.push(n); return n < 2; })` visits `1, 2`; the same works for a string (`"abc"` stopping at `"b"`) and an object (`{ x, y, z }` stopping at `"y"`).
2. Returning `0`, `""`, `null`, `undefined` or `NaN` doesn't stop: all 3 elements are visited.
3. `forEach(array, () => false)` still returns `array`.
4. The function made by `createBaseEach(baseForOwn, true)` stops too: walking `[1, 2, 3]` and returning `false` at `2` visits `3, 2`.
5. `map([1, 2, 3], () => false)` → `[false, false, false]`; `map({ a: 1, b: 2 }, () => false)` → `[false, false]`; `filter` over `{ a, b }` with a predicate returning `false` calls it twice; `reduce({ a, b, c }, () => false, true)` → `false` after 3 calls.

### Analysis

**What this means to a user.** The `forEach` docs: "Iteratee functions may exit iteration early by explicitly returning `false`."

```js
_.forEach(users, user => {
  if (user.id === targetId) {
    found = user;
    return false;            // stop here
  }
});
```

jQuery's `$.each` has the same convention ("We can break the $.each() loop at a particular iteration by making the callback function return false"), and Lodash follows it. My reading is that Lodash adopted the convention because jQuery had made it familiar; I haven't found a commit or doc that says so.

**Concepts.**

- **Native `forEach` can't stop.** `break` is only valid inside a loop statement, and a callback is a separate function. The only ways out of `Array.prototype.forEach` are throwing an exception or walking to the end. The native alternatives are `for...of` with `break`, or `some`/`every`/`find`, which stop on their own condition.
- **Why `=== false` and not "falsey".** Many callbacks return something by accident:

  ```js
  _.forEach(items, item => out.push(item));   // returns the new length, a number
  _.forEach(items, item => void log(item));   // returns undefined
  ```

  If any falsey value stopped the loop, the second callback, and every callback with a block body, would stop after the first element, because they return `undefined`. A callback that returns a count or an index could return `0`. Only `false` is almost never returned by accident, so only `false` is a signal.
- **An arrow function with an expression body returns that expression.** `x => (flags[x] = check(x))` returns the assigned value, so `forEach` stops at the first `check(x)` that's `false`. Block bodies (`x => { flags[x] = check(x); }`) return `undefined`.

**How the original implements it.** The check sits in the three innermost loops, as the 3.2 excerpts showed:

```js
// arrayEach
if (iteratee(array[index], index, array) === false) {
  break;
}
// createBaseEach (array-likes) and createBaseFor (object keys)
if (iteratee(iterable[index], index, iterable) === false) {
  break;
}
```

So `forEach` stops on arrays (`arrayEach`), on array-likes (`createBaseEach`) and on objects (`createBaseFor` through `baseForOwn`), forwards or backwards.

Why don't `map`, `filter` and `reduce` stop? On the array path, `arrayMap`, `arrayFilter` and `arrayReduce` have no check. On the generic path, they call `baseEach`, which does check, but through a closure with a block body that returns `undefined`:

```js
baseEach(collection, function(value, key, collection) {
  result[++index] = iteratee(value, key, collection);   // no return
});
```

The user's `false` goes into `result`, never back to the loop. That's why `baseReduce` writes `accumulator = ...` as a statement: a reduce whose accumulator becomes `false` would otherwise stop.

The same protocol is also an internal tool. `some` and `every` stop early by returning `false` from their closure:

```js
function baseSome(collection, predicate) {
  var result;
  baseEach(collection, function(value, index, collection) {
    result = predicate(value, index, collection);
    return !result;              // false (stop) once something matches
  });
  return !!result;
}

function baseEvery(collection, predicate) {
  var result = true;
  baseEach(collection, function(value, index, collection) {
    result = !!predicate(value, index, collection);
    return result;               // false (stop) at the first failure
  });
  return result;
}
```

`return false` is a public convention for `forEach`, `forIn`, `forOwn` and `transform`, and an internal control channel for `some`, `every` and similar functions.

**Edge cases.**

- `forEach` returns the collection whether or not it stopped, so a caller can't tell. Track that in the closure (`found = user`).
- A `false` returned for the last element changes nothing.
- `reduce` can't stop. Lodash's `transform` can: its iteratee "may exit iteration early by explicitly returning `false`".

**Out of scope.** `some`, `every`, `find`, `forOwn`, `forIn` and `transform` aren't on the roadmap; they all get early exit from the loops changed here.

**Relation to the current code.** The three loops from 3.2, `arrayEach`, `createBaseEach` and `createBaseFor`, each get one `if`. 3.2's `base*` closures already have block bodies, so `map`, `filter` and `reduce` keep visiting everything with no further change.

### Design and Implementation

**Decisions.**

- **The check lives in the lowest loops only.** The public functions don't know about it; they get it, or don't, from which walker and closure they use.
- **`=== false`**, strict, as in the original.
- **`break`, then the normal `return`.** The function still returns the collection.

**Alternatives.**

- **Throw a sentinel and catch it.** It's the usual workaround for breaking out of native `forEach`. Exceptions are slow to create, can be swallowed by the user's own `try`, and make debuggers stop on them.
- **A separate `forEachUntil` / a `some`-based loop.** Users could write `_.some(arr, x => { ...; return done; })`, and many do. A dedicated signal in `forEach` reads more clearly, and costs one comparison per element.
- **Any falsey value stops.** Rejected above: `undefined` is the most common callback result.

**Where we depart from the original.** Nowhere: the three checks are the original's.

**Things to watch out for**

- **Accidental `false` from expression-bodied arrows.** `forEach(list, x => (ok = validate(x)))` stops at the first invalid item. Use a block body when the return value isn't meant as a signal.
- **Expecting `map` to stop.** It doesn't; returning `false` just puts `false` in the result.
- **Internal closures that return a value.** Writing `baseEach(c, (v) => (result[++i] = f(v)))` inside Lodash would make `map` stop on a `false` result. Wrappers around `baseEach` must have block bodies unless they mean to signal.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/.internal/arrayEach.ts</code> (changed)</summary>

```diff
@@ -8,7 +8,9 @@
   8    const length = array == null ? 0 : array.length;
   9
  10    while (++index < length) {
-         iteratee(array![index], index, array!);
+ 11      if (iteratee(array![index], index, array!) === false) {
+ 12        break;
+ 13      }
  14    }
  15    return array;
  16  }
```

The array path of `forEach`.

</details>

<details>
<summary><code>lodash/src/.internal/createBaseEach.ts</code> (changed)</summary>

```diff
@@ -16,7 +16,9 @@
  16      const iterable = Object(collection);
  17
  18      while (fromRight ? index-- : ++index < length) {
-           iteratee(iterable[index], index, iterable);
+ 19        if (iteratee(iterable[index], index, iterable) === false) {
+ 20          break;
+ 21        }
  22      }
  23      return collection;
  24    };
```

The array-like path, in either direction.

</details>

<details>
<summary><code>lodash/src/.internal/createBaseFor.ts</code> (changed)</summary>

```diff
@@ -15,7 +15,9 @@
  15
  16      while (length--) {
  17        const key = props[fromRight ? length : ++index];
-           iteratee(iterable[key], key, iterable);
+ 18        if (iteratee(iterable[key], key, iterable) === false) {
+ 19          break;
+ 20        }
  21      }
  22      return object;
  23    };
```

The object path. `baseEach` reaches it through `baseForOwn`.

</details>

<details>
<summary><code>lodash/test/earlyExit.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { baseForOwn } from "../src/.internal/baseForOwn";
import { createBaseEach } from "../src/.internal/createBaseEach";
import { filter, forEach, map, reduce } from "../src/index";

describe("stopping forEach with return false", () => {
  it("stops arrays, array-likes and objects", () => {
    const seen: unknown[] = [];
    forEach([1, 2, 3], (n) => {
      seen.push(n);
      return n < 2;
    });
    forEach("abc", (char) => {
      seen.push(char);
      return char != "b";
    });
    forEach({ x: 1, y: 2, z: 3 }, (_value, key) => {
      seen.push(key);
      return key != "y";
    });
    expect(seen).toEqual([1, 2, "a", "b", "x", "y"]);
  });

  it("stops only on false, not on other falsey values", () => {
    for (const falsey of [0, "", null, undefined, NaN]) {
      let calls = 0;
      forEach([1, 2, 3], () => {
        calls++;
        return falsey;
      });
      expect(calls).toBe(3);
    }
  });

  it("still returns the collection", () => {
    const array = [1, 2, 3];
    expect(forEach(array, () => false)).toBe(array);
  });

  it("stops a reversed walk too", () => {
    const eachRight = createBaseEach(baseForOwn, true);
    const seen: unknown[] = [];
    eachRight([1, 2, 3], (n) => {
      seen.push(n);
      return n != 2;
    });
    expect(seen).toEqual([3, 2]);
  });
});

describe("map, filter and reduce ignore return false", () => {
  it("visits every element", () => {
    expect(map([1, 2, 3], () => false)).toEqual([false, false, false]);
    expect(map({ a: 1, b: 2 }, () => false)).toEqual([false, false]);

    let calls = 0;
    filter({ a: 1, b: 2 }, () => {
      calls++;
      return false;
    });
    expect(calls).toBe(2);

    calls = 0;
    const result = reduce(
      { a: 1, b: 2, c: 3 },
      () => {
        calls++;
        return false;
      },
      true,
    );
    expect(result).toBe(false);
    expect(calls).toBe(3);
  });
});
```

The first and fourth tests fail before this item: without the checks, every element is visited. The last test passes both before and after, and it's the one that guards the `base*` closures' block bodies.

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  29 passed (29)` and `Tests  122 passed (122)`; typecheck exits with code 0. The public tests in `earlyExit.test.ts` give the same result with Lodash 4.17.21.

### What Learnt

- Returning exactly `false` from a `forEach` iteratee stops the loop; any other value, including `undefined`, `0` and `""`, continues. A strict `=== false` check means callbacks that return something by accident never stop the loop.
- Native `Array.prototype.forEach` can't be stopped except by throwing; `for...of` with `break`, or `some`/`every`/`find`, are the native ways to stop early.
- Lodash puts the check only in its innermost loops (`arrayEach`, `createBaseEach`, `createBaseFor`), so every function built on them, including `forOwn` and backward walks, gets early exit for free.
- `map`, `filter` and `reduce` never stop, because their array loops have no check and their `baseEach` closures have block bodies that return `undefined`.
- The same `return false` channel is an internal tool: `baseSome` returns `!result` and `baseEvery` returns `result` to stop `baseEach` at the first answer.
- An arrow function with an expression body returns its value, so `x => (flag = test(x))` can stop a `forEach` by accident. Use a block body when the return value isn't meant as a signal.
