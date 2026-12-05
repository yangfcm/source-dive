# Chapter 1 First Functions and The Layered Design

This chapter writes the first three Lodash functions, `chunk`, `compact` and `slice`, and then reshapes them, one item at a time, into the structure every later Lodash function follows: a public function that checks and converts its arguments, an internal `base*` function that does the work, the `toInteger` family that does the converting, and a `guard` parameter that lets the function be passed straight to `map`. It follows `chunk`, `compact`, `slice`, `baseSlice`, `toNumber`, `toFinite`, `toInteger` and `isIterateeCall` in `lodash.js` (4.17.21). Each item ends in a version that runs and passes its tests, and each one builds on the previous one.

## 1.1 `chunk`, `compact`, `slice`

### Goal and Requirements

As a Lodash user, I want `chunk` to split a list into groups, `compact` to drop falsey values and `slice` to copy part of a list, so that everyday list handling takes one call. All three should accept any array-like value, and return `[]` for `null` or `undefined` instead of throwing.

Acceptance checks:

1. `chunk(['a', 'b', 'c', 'd'], 2)` → `[['a', 'b'], ['c', 'd']]`; `chunk(['a', 'b', 'c', 'd'], 3)` → `[['a', 'b', 'c'], ['d']]`.
2. `chunk([1, 2, 3])` → `[[1], [2], [3]]` (size defaults to 1); a size of `0` or `-1` → `[]`; a size of `2.9` acts like `2`.
3. `compact([0, 1, false, 2, '', 3])` → `[1, 2, 3]`; `null`, `undefined`, `NaN`, `-0` and `0n` are removed too.
4. `slice([1, 2, 3, 4], 1, 3)` → `[2, 3]`; `slice([1, 2, 3, 4], -2)` → `[3, 4]`; positions outside the array are clamped.
5. `slice([1, , 3])` returns an array whose index `1` exists (a dense array), unlike `[1, , 3].slice()`.
6. Strings and `{ length, 0: …, 1: … }` objects work as input: `chunk('abcde', 2)` → `[['a', 'b'], ['c', 'd'], ['e']]`.
7. `null` and `undefined` input → `[]` for all three.

### Analysis

**What these functions mean to a user.**

The examples below show how these functions are used in practice:

```js
chunk(users, 10);            // pages of 10 for a table
compact([a, b && c, d]);     // drop the parts that weren't set
slice(arguments, 1);         // the rest of the arguments, as a real array
```

The last line is the original reason these functions mattered. Before ES2015 there was no rest parameter and no `Array.from`, and `arguments` was not an array. `Array.prototype.slice.call(arguments, 1)` was the idiom, and Lodash's `slice` gave it a name.

**Array-like values.** All three take an *array-like* value: anything with a numeric `length` and elements at indices `0` to `length - 1`. A string is array-like, and so are `arguments`, a DOM `NodeList` and a typed array:

```js
const arrayLike = { length: 2, 0: "a", 1: "b" };
arrayLike[1];        // "b"
"abc"[1];            // "b": a string is array-like too
```

Reading `array.length` and `array[i]` is all these functions do with their input. That's why they accept every array-like for free: they never call array methods such as `push` or `slice` on it.

**Truthy and falsey.** `compact` keeps a value when `if (value)` is true. JavaScript has exactly eight falsey values: `false`, `0`, `-0`, `0n`, `""`, `null`, `undefined` and `NaN`. Everything else is truthy, including `"0"`, `[]` and `{}`:

```js
compact(["0", [], {}, 0]);   // ["0", [], {}]
```

**Dense and sparse arrays.** An array can have holes: `[1, , 3]` has a `length` of 3 but no element at index 1. `1 in arr` is `false`, which is different from an element that holds `undefined`. Native `Array.prototype.slice` keeps the holes. Lodash's `slice` does not: it reads `array[1]` (which gives `undefined`) and writes that into the result, so the result is dense. The Lodash docs say this outright: "This method is used instead of `Array#slice` to ensure dense arrays are returned." Holes are skipped by `forEach` and `map` but not by `for` loops, so a dense array behaves the same however later code walks it.

**How the original implements them.** `compact` in `lodash.js`:

```js
function compact(array) {
  var index = -1,
      length = array == null ? 0 : array.length,
      resIndex = 0,
      result = [];

  while (++index < length) {
    var value = array[index];
    if (value) {
      result[resIndex++] = value;
    }
  }
  return result;
}
```

- `array == null` is `true` for both `null` and `undefined` (and nothing else), so one comparison handles both. The length becomes `0`, the loop never runs, and the result is `[]`. Lodash never throws on missing input.
- The loop is `index = -1` with `while (++index < length)`. You'll see this shape in almost every Lodash function. My reading is that it comes from the days when this was measurably faster than `for` in some engines; the source doesn't say why.
- `result[resIndex++] = value` instead of `result.push(value)`: a plain store, with a counter Lodash keeps itself.

`chunk` (simplified here to the parts this item covers; the full version is in 1.4):

```js
var index = 0,
    resIndex = 0,
    result = Array(nativeCeil(length / size));

while (index < length) {
  result[resIndex++] = baseSlice(array, index, (index += size));
}
```

`chunk` knows the number of chunks in advance, `Math.ceil(length / size)`, so it allocates the result at full size with `Array(n)` and fills it, instead of growing it. `compact` can't know its result size in advance, so it starts from `[]`.

**Edge cases.**

- A size that isn't a whole number: `chunk([1, 2, 3, 4, 5], 2.9)` uses size `2`. Lodash truncates toward zero.
- A size below 1, including after truncation (`0.5`): there's no sensible chunking, so the result is `[]`.
- `slice` positions: a negative position counts from the end (`-1` is the last element). A start before the beginning clamps to `0`, an end past the end clamps to `length`, and a start after the end gives `[]`.
- `slice` with no `end` means "to the end", but an explicit `end` of `undefined` means the same thing; `null` as `end` is converted to `0`. Lodash checks `end === undefined`, not `end == null`, for this reason. `start` uses `start == null`, so `null` and `undefined` both mean `0`.

**Out of scope.** For now, sizes and positions are converted with a simple `Math.trunc(x) || 0`. Item 1.3 replaces this with `toInteger`. Using `chunk` as a `map` callback is item 1.4. In this item, `chunk` calls the public `slice`; item 1.2 is about why the original calls `baseSlice` instead.

**Relation to the current code.** `src/index.ts` exports only `VERSION`. This item adds three files and exports them.

### Design and Implementation

**Decisions.**

- **Accept `ArrayLike<T> | null | undefined`.** TypeScript's built-in `ArrayLike<T>` is exactly "a `length` and numeric indices". Adding `null | undefined` to the parameter type documents the "never throw on missing input" rule in the signature.
- **Return a new array, always.** Even `slice(array)` with no positions returns a copy. Callers can modify the result without touching the input.
- **`compact` types its input as `ArrayLike<T | Falsey>` and returns `T[]`.** `Falsey` lists the falsey types TypeScript can name (`null`, `undefined`, `false`, `""`, `0`, `0n`; there is no type for `NaN`). When TypeScript checks `if (value)`, it removes those types from `value` in the true branch, so `compact([1, null, 2])` is typed `number[]` without any cast.
- **`chunk` calls `slice` for each chunk.** That's the obvious way to write it, and it's correct. It also does more work than it needs to; item 1.2 shows what and why.

**Alternatives.**

- **Wrap the native methods.** `slice` could be `Array.prototype.slice.call(array, start, end)`, and `compact` could be `Array.prototype.filter.call(array, Boolean)`. Both are shorter. But native `slice` keeps holes, and the point of Lodash's version is to return dense arrays. `filter` skips holes too, which happens to be fine for `compact`. Lodash writes its own loops anyway. My reading is that this is for control and consistency: every function reads `length` once and walks indices the same way, whatever the input is.
- **`for...of` or `Array.from`.** Both go through the iterator protocol, which a plain `{ length: 2, 0: 'a', 1: 'b' }` object doesn't have. Index loops work on every array-like.

**Where we depart from the original.**

- `if (array == null) return []` at the top, instead of `length = array == null ? 0 : array.length`. The behavior is identical, but TypeScript can't tell that `length` being `0` means `array` is never read. The early return lets it narrow `array` to non-null.
- `Math.trunc(x) || 0` instead of `toInteger`, for now. `|| 0` turns `NaN` into `0`.

**Things to watch out for**

- **`index += size` inside the call.** `baseSlice(array, index, (index += size))` (and `slice(...)` in this item) relies on JavaScript evaluating arguments left to right: the second argument is the old `index`, and the third both computes the new end and moves `index` forward. It's compact and correct, but easy to break by reordering.
- **`"0"` and `[]` are truthy.** `compact` keeps them. If you expect `compact` to remove "empty" values, it doesn't; it removes falsey ones.
- **Checking `end == null` instead of `end === undefined` in `slice`.** That would make `slice(arr, 0, null)` return the whole array, while the original returns `[]`.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/compact.ts</code> (new)</summary>

```ts
type Falsey = null | undefined | false | "" | 0 | 0n;

export function compact<T>(
  array: ArrayLike<T | Falsey> | null | undefined,
): T[] {
  if (array == null) {
    return [];
  }
  const length = array.length;
  const result: T[] = [];
  let index = -1;
  let resIndex = 0;

  while (++index < length) {
    const value = array[index];
    if (value) {
      result[resIndex++] = value;
    }
  }
  return result;
}
```

</details>

<details>
<summary><code>lodash/src/slice.ts</code> (new)</summary>

```ts
export function slice<T>(
  array: ArrayLike<T> | null | undefined,
  start?: number,
  end?: number,
): T[] {
  if (array == null || !array.length) {
    return [];
  }
  let length = array.length;
  start = start == null ? 0 : Math.trunc(start) || 0;
  end = end === undefined ? length : Math.trunc(end) || 0;

  if (start < 0) {
    start = -start > length ? 0 : length + start;
  }
  end = end > length ? length : end;
  if (end < 0) {
    end += length;
  }
  length = start > end ? 0 : (end - start) >>> 0;
  start >>>= 0;

  const result: T[] = Array(length);
  let index = -1;
  while (++index < length) {
    result[index] = array[index + start];
  }
  return result;
}
```

The middle block resolves the positions. A negative `start` counts from the end, and if it reaches past the beginning (`-start > length`) it clamps to `0`. `end` clamps to `length`, and a negative `end` counts from the end. Then `length` is reused as the result's length, and `start > end` gives `0`.

`>>> 0` is the unsigned right shift by zero bits. It converts a number to an unsigned 32-bit integer, the same range as an array index, and turns anything odd (`NaN`, negative values) into a valid number. After the clamping above, the values are already valid; the shift is a cheap guarantee that `Array(length)` gets a legal length and the loop gets a whole-number offset.

</details>

<details>
<summary><code>lodash/src/chunk.ts</code> (new)</summary>

```ts
import { slice } from "./slice";

export function chunk<T>(
  array: ArrayLike<T> | null | undefined,
  size?: number,
): T[][] {
  if (size === undefined) {
    size = 1;
  } else {
    size = Math.max(Math.trunc(size) || 0, 0);
  }
  if (array == null || !array.length || size < 1) {
    return [];
  }
  const length = array.length;
  const result: T[][] = Array(Math.ceil(length / size));
  let index = 0;
  let resIndex = 0;

  while (index < length) {
    result[resIndex++] = slice(array, index, (index += size));
  }
  return result;
}
```

The `if`/`else` on `size` looks verbose for now; item 1.4 changes only its condition. `Math.max(…, 0)` turns negative sizes into `0`, and the `size < 1` check then returns `[]`.

</details>

<details>
<summary><code>lodash/src/index.ts</code> (changed)</summary>

```diff
@@ -1 +1,5 @@
   1  export const VERSION = "0.0.1";
+  2
+  3  export { chunk } from "./chunk";
+  4  export { compact } from "./compact";
+  5  export { slice } from "./slice";
```

</details>

<details>
<summary><code>lodash/test/compact.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { compact } from "../src/index";

describe("compact", () => {
  it("removes falsey values", () => {
    expect(compact([0, 1, false, 2, "", 3])).toEqual([1, 2, 3]);
  });

  it("removes every kind of falsey value", () => {
    expect(compact([null, undefined, NaN, -0, 0n, "a"])).toEqual(["a"]);
  });

  it("returns a new array and leaves the input alone", () => {
    const input = [0, 1];
    const result = compact(input);
    expect(result).not.toBe(input);
    expect(input).toEqual([0, 1]);
  });

  it("accepts array-likes", () => {
    expect(compact({ length: 3, 0: "a", 1: 0, 2: "b" })).toEqual(["a", "b"]);
  });

  it("returns [] for null and undefined", () => {
    expect(compact(null)).toEqual([]);
    expect(compact(undefined)).toEqual([]);
  });
});
```

</details>

<details>
<summary><code>lodash/test/slice.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { slice } from "../src/index";

describe("slice", () => {
  it("slices from start up to, not including, end", () => {
    expect(slice([1, 2, 3, 4], 1, 3)).toEqual([2, 3]);
  });

  it("copies the whole array by default", () => {
    const input = [1, 2, 3];
    const result = slice(input);
    expect(result).toEqual([1, 2, 3]);
    expect(result).not.toBe(input);
  });

  it("counts negative positions from the end", () => {
    expect(slice([1, 2, 3, 4], -2)).toEqual([3, 4]);
    expect(slice([1, 2, 3, 4], 0, -1)).toEqual([1, 2, 3]);
  });

  it("clamps positions that fall outside the array", () => {
    expect(slice([1, 2, 3], -10)).toEqual([1, 2, 3]);
    expect(slice([1, 2, 3], 1, 10)).toEqual([2, 3]);
    expect(slice([1, 2, 3], 2, 1)).toEqual([]);
  });

  it("truncates fractional positions", () => {
    expect(slice([1, 2, 3, 4], 1.5)).toEqual([2, 3, 4]);
  });

  it("returns a dense array, unlike Array.prototype.slice", () => {
    const sparse = [1, , 3];
    expect(1 in slice(sparse)).toBe(true);
    expect(1 in sparse.slice()).toBe(false);
  });

  it("accepts array-likes such as strings", () => {
    expect(slice("abcd", 1, 3)).toEqual(["b", "c"]);
  });

  it("returns [] for null and undefined", () => {
    expect(slice(null)).toEqual([]);
    expect(slice(undefined)).toEqual([]);
  });
});
```

The dense-array test checks both sides: our `slice` fills index 1, and the native one leaves the hole. If the second assertion ever failed, the test would be testing nothing.

</details>

<details>
<summary><code>lodash/test/chunk.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { chunk } from "../src/index";

describe("chunk", () => {
  it("splits an array into groups of size", () => {
    expect(chunk(["a", "b", "c", "d"], 2)).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("puts the remainder in the last chunk", () => {
    expect(chunk(["a", "b", "c", "d"], 3)).toEqual([["a", "b", "c"], ["d"]]);
  });

  it("uses a size of 1 by default", () => {
    expect(chunk([1, 2, 3])).toEqual([[1], [2], [3]]);
  });

  it("returns [] when size is less than 1", () => {
    expect(chunk([1, 2, 3], 0)).toEqual([]);
    expect(chunk([1, 2, 3], -1)).toEqual([]);
  });

  it("truncates a fractional size", () => {
    expect(chunk([1, 2, 3, 4, 5], 2.9)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("accepts array-likes such as strings", () => {
    expect(chunk("abcde", 2)).toEqual([["a", "b"], ["c", "d"], ["e"]]);
  });

  it("returns [] for null and undefined", () => {
    expect(chunk(null, 2)).toEqual([]);
    expect(chunk(undefined)).toEqual([]);
  });
});
```

</details>

Run it:

```sh
cd lodash
npm test
npm run typecheck
```

Expected: `Test Files  4 passed (4)` and `Tests  21 passed (21)`; typecheck prints nothing and exits with code 0.

## 1.2 Lodash's Layering: Public Functions Check and Convert Arguments, and Internal `base*` Functions Do The Real Algorithm

### Goal and Requirements

As a Lodash maintainer, I want the slicing algorithm in an internal `baseSlice` that trusts its arguments, with the public `slice` only checking and converting them, so that other functions can reuse the algorithm without paying for checks they don't need.

Acceptance checks:

1. Every test from 1.1 still passes, unchanged. This item is a refactor: no behavior a user can see changes.
2. `baseSlice([1, 2, 3, 4], 1, 3)` → `[2, 3]`.
3. `baseSlice` still resolves negative positions and clamps out-of-range ones: `baseSlice([1, 2, 3, 4], -2, 4)` → `[3, 4]`, `baseSlice([1, 2, 3], 0, 10)` → `[1, 2, 3]`, `baseSlice([1, 2, 3], 2, 1)` → `[]`.
4. `chunk` calls `baseSlice`, not the public `slice`.

### Analysis

**The layering has no effect on how users call the functions.** A user calls `slice` and `chunk` exactly as before. The layering is for the people writing Lodash. Look at what `chunk` from 1.1 does for each chunk it builds: it calls the public `slice`, which checks for `null` again, reads `length` again and converts `start` and `end` again. `chunk` already did all of that once, up front. With 1,000 chunks, that's 999 rounds of checks that can't fail.

**Two kinds of function.** The pattern in `lodash.js` is consistent across hundreds of functions:

- A **public function** (`slice`, `chunk`, `map`, …) is what Lodash exposes for outside code to call. Its arguments can be anything: `null`, a string, `NaN`, the index that `map` passes. Its job is to check them, fill in defaults and convert them into the exact form the algorithm wants.
- An **internal `base*` function** (`baseSlice`, `baseMap`, `baseIteratee`, …) is not exported. It assumes its inputs are already in that exact form, and does only the algorithm.

This is the same idea as validating input at the edge of a system and trusting it inside. In typed languages, the type system often draws that line; in 2012-era JavaScript, the naming convention drew it.

**The original's `slice` and `baseSlice`.** The public `slice` in `lodash.js`:

```js
function slice(array, start, end) {
  var length = array == null ? 0 : array.length;
  if (!length) {
    return [];
  }
  if (end && typeof end != 'number' && isIterateeCall(array, start, end)) {
    start = 0;
    end = length;
  }
  else {
    start = start == null ? 0 : toInteger(start);
    end = end === undefined ? length : toInteger(end);
  }
  return baseSlice(array, start, end);
}
```

Ignore the `isIterateeCall` branch for now (that's item 1.4). Everything else is checking and converting: `null` input, the defaults for `start` and `end`, and `toInteger` (item 1.3). Then it hands over to `baseSlice`:

```js
function baseSlice(array, start, end) {
  var index = -1,
      length = array.length;

  if (start < 0) {
    start = -start > length ? 0 : (length + start);
  }
  end = end > length ? length : end;
  if (end < 0) {
    end += length;
  }
  length = start > end ? 0 : ((end - start) >>> 0);
  start >>>= 0;

  var result = Array(length);
  while (++index < length) {
    result[index] = array[index + start];
  }
  return result;
}
```

`baseSlice` doesn't check `array == null`, doesn't convert anything and has no defaults. It assumes `array` is a real array-like and `start` and `end` are integers. It still resolves negative positions and clamps, because that's part of what "slicing" means, not part of argument checking. And `chunk` in the original calls `baseSlice`, not `slice`.

**Where the line between the two goes.** A useful test: would this code be wrong if the caller were another Lodash function that already did its homework? Checking for `null` would be redundant, so it belongs in the public function. Turning `-2` into `length - 2` is still needed, so it belongs in `baseSlice`.

**Edge cases.** Because `baseSlice` trusts its inputs, calling it wrongly is the caller's bug: `baseSlice(null, 0, 1)` throws a `TypeError`. That's acceptable only because `baseSlice` is never exported. Any Lodash function that calls it must convert first.

**Out of scope.** `slice` and `chunk` still convert with `Math.trunc(x) || 0`; item 1.3 replaces that. Other `base*` functions appear when their public functions do: `baseEach` in Chapter 3, `baseIsEqual` in Chapter 6, `baseClone` in Chapter 8.

**Relation to the current code.** After 1.1, `slice` holds the whole algorithm and `chunk` calls `slice`. This item moves the algorithm into `src/.internal/baseSlice.ts` and points both functions at it.

### Design and Implementation

**Decisions.**

- **`src/.internal/` holds internal functions.** Files there are imported by `src/` files but never re-exported from `src/index.ts`, so they're not part of the public API. The leading dot follows the Lodash main branch, where internals live in `.internal/`.
- **`baseSlice` takes non-null `ArrayLike<T>` and `number`s.** The type signature says what it trusts: no `null`, no optional arguments. TypeScript now enforces part of the contract that the original kept by convention: calling `baseSlice(maybeNull, …)` with a possibly-null value is a type error.
- **Test `baseSlice` directly as well.** It's internal, but it's where the algorithm lives, so it gets its own test file. Public behavior stays covered by the 1.1 tests.

**Alternatives.**

- **Keep one function with a "skip checks" flag**, such as `slice(array, start, end, trusted)`. That puts two contracts in one signature, and every public caller sees a parameter it must never use. Lodash's split keeps each contract in its own function.
- **Inline the algorithm into `chunk`.** That duplicates the clamping logic, and the two copies would drift apart. The `base*` function is the one copy.

**Where we depart from the original.** Only in typing, as described above.

**Things to watch out for**

- **Putting checks in the `base*` function "to be safe".** Redundant checks there cost every internal caller, which defeats the point. If a `base*` function needs a guarantee, the public function establishes it.
- **Moving the clamping out of `baseSlice` because it "looks like checking".** Negative positions are part of the algorithm; callers such as `chunk` don't produce them, but other callers (the public `slice`) pass them through.
- **Exporting an internal function by accident.** Anything added to `src/index.ts` becomes public API. `.internal/` files stay out of it.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/.internal/baseSlice.ts</code> (new)</summary>

```ts
export function baseSlice<T>(
  array: ArrayLike<T>,
  start: number,
  end: number,
): T[] {
  let index = -1;
  let length = array.length;

  if (start < 0) {
    start = -start > length ? 0 : length + start;
  }
  end = end > length ? length : end;
  if (end < 0) {
    end += length;
  }
  length = start > end ? 0 : (end - start) >>> 0;
  start >>>= 0;

  const result: T[] = Array(length);
  while (++index < length) {
    result[index] = array[index + start];
  }
  return result;
}
```

This is the middle and end of 1.1's `slice`, moved as is.

</details>

<details>
<summary><code>lodash/src/slice.ts</code> (changed)</summary>

```diff
@@ -1,3 +1,5 @@
+  1  import { baseSlice } from "./.internal/baseSlice";
+  2
   3  export function slice<T>(
   4    array: ArrayLike<T> | null | undefined,
   5    start?: number,
@@ -6,24 +8,8 @@
   8    if (array == null || !array.length) {
   9      return [];
  10    }
-       let length = array.length;
+ 11    const length = array.length;
  12    start = start == null ? 0 : Math.trunc(start) || 0;
  13    end = end === undefined ? length : Math.trunc(end) || 0;
-
-       if (start < 0) {
-         start = -start > length ? 0 : length + start;
-       }
-       end = end > length ? length : end;
-       if (end < 0) {
-         end += length;
-       }
-       length = start > end ? 0 : (end - start) >>> 0;
-       start >>>= 0;
-
-       const result: T[] = Array(length);
-       let index = -1;
-       while (++index < length) {
-         result[index] = array[index + start];
-       }
-       return result;
+ 14    return baseSlice(array, start, end);
  15  }
```

What's left in `slice` is exactly the public function's job: the `null` check, the defaults and the conversion. `length` becomes `const`, since `slice` no longer reuses it.

</details>

<details>
<summary><code>lodash/src/chunk.ts</code> (changed)</summary>

```diff
@@ -1,4 +1,4 @@
-     import { slice } from "./slice";
+  1  import { baseSlice } from "./.internal/baseSlice";
   2
   3  export function chunk<T>(
   4    array: ArrayLike<T> | null | undefined,
@@ -18,7 +18,7 @@
  18    let resIndex = 0;
  19
  20    while (index < length) {
-         result[resIndex++] = slice(array, index, (index += size));
+ 21      result[resIndex++] = baseSlice(array, index, (index += size));
  22    }
  23    return result;
  24  }
```

`chunk` has already checked `array` and `size`, and `index` and `index + size` are always non-negative integers, so `baseSlice`'s contract is met. That's acceptance check 4.

</details>

<details>
<summary><code>lodash/test/baseSlice.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { baseSlice } from "../src/.internal/baseSlice";

describe("baseSlice", () => {
  it("slices with integer positions", () => {
    expect(baseSlice([1, 2, 3, 4], 1, 3)).toEqual([2, 3]);
  });

  it("resolves negative positions and clamps out-of-range ones", () => {
    expect(baseSlice([1, 2, 3, 4], -2, 4)).toEqual([3, 4]);
    expect(baseSlice([1, 2, 3], 0, 10)).toEqual([1, 2, 3]);
    expect(baseSlice([1, 2, 3], 2, 1)).toEqual([]);
  });
});
```

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  5 passed (5)` and `Tests  23 passed (23)`: the 21 tests from 1.1, unchanged, plus 2 new ones. Typecheck exits with code 0.

## 1.3 Type Conversion: `toInteger` / `toFinite` / `toNumber`

### Goal and Requirements

As a Lodash user calling from plain JavaScript, I want any value I pass as a size or position to be turned into a sensible integer, so that a stray string, symbol or `Infinity` gives a predictable result instead of an exception.

Acceptance checks:

1. `toNumber(3.2)` → `3.2`; `toNumber('3.2')` → `3.2`; `toNumber(' 12\n')` → `12`; `toNumber('0b101')` → `5`; `toNumber('0o17')` → `15`; `toNumber('-0x1f')` → `NaN`.
2. `toNumber(Symbol())` and `toNumber(Object(Symbol()))` → `NaN`, without throwing.
3. `toNumber({ valueOf: () => 42 })` → `42`; `toNumber([])` → `0`; `toNumber(null)` → `0`; `toNumber(undefined)` → `NaN`.
4. `toFinite(Infinity)` → `1.7976931348623157e308`; `toFinite(-Infinity)` → `-1.7976931348623157e308`; `toFinite(NaN)` → `0`; `toFinite(-0)` → `-0`.
5. `toInteger(3.2)` → `3`; `toInteger(-3.7)` → `-3`; `toInteger('3.2')` → `3`; `toInteger(Number.MIN_VALUE)` → `0`; `toInteger(NaN)` → `0`.
6. `slice([1, 2, 3], Symbol())` → `[1, 2, 3]` and `chunk([1, 2, 3], Symbol())` → `[]`. With 1.2's `Math.trunc`, both throw `TypeError: Cannot convert a Symbol value to a number`.
7. `toNumber(10n)` throws `TypeError`, like the original. This documents a known gap.

### Analysis

**What this means to a user.** TypeScript callers can only pass numbers to `slice` and `chunk`. But Lodash is mostly called from JavaScript, where the second argument can be anything: a string read from a URL, `undefined` from a missing option, a symbol by mistake. Lodash's contract is that public functions don't throw on strange input. They convert it, and the conversion is the same everywhere:

```js
_.chunk([1, 2, 3, 4], "2");      // [[1, 2], [3, 4]]
_.slice([1, 2, 3], Symbol());    // [1, 2, 3]
```

**Three functions, three guarantees.** Each one builds on the previous one and narrows the result:

- `toNumber(value)` → some number, possibly `NaN` or `±Infinity`.
- `toFinite(value)` → a finite number: `NaN` becomes `0`, `±Infinity` becomes `±Number.MAX_VALUE`.
- `toInteger(value)` → a finite number with no fractional part, truncated toward zero.

A function that needs an index uses `toInteger`, and knows the result is safe to use in arithmetic.

**How JavaScript converts values to numbers.** The `+x` operator and `Number(x)` run the spec's ToNumber operation:

```js
+"3.2";            // 3.2
+" 12\n";          // 12: surrounding whitespace is ignored
+"";               // 0
+"abc";            // NaN
+null;             // 0
+undefined;        // NaN
+true;             // 1
+[];               // 0: [] → "" → 0
+{ valueOf() { return 42; } };  // 42
+Symbol();         // TypeError: Cannot convert a Symbol value to a number
+10n;              // TypeError: Cannot convert a BigInt value to a number
```

For objects, ToNumber first turns the object into a primitive, normally by calling `valueOf()`, and `toString()` if `valueOf` returns another object. Arrays use `toString`, so `[]` becomes `""` and then `0`.

**Truncation and `%`.** `x % 1` is the fractional part of `x`, with the sign of `x`: `3.2 % 1` is about `0.2`, and `-3.7 % 1` is about `-0.7`. So `x - (x % 1)` truncates toward zero: `3`, `-3`. That's what `Math.trunc` does, but `Math.trunc` only arrived in ES2015.

**The original's three functions.** `toNumber` in `lodash.js` (4.17.21):

```js
function toNumber(value) {
  if (typeof value == 'number') {
    return value;
  }
  if (isSymbol(value)) {
    return NAN;
  }
  if (isObject(value)) {
    var other = typeof value.valueOf == 'function' ? value.valueOf() : value;
    value = isObject(other) ? (other + '') : other;
  }
  if (typeof value != 'string') {
    return value === 0 ? value : +value;
  }
  value = baseTrim(value);
  var isBinary = reIsBinary.test(value);
  return (isBinary || reIsOctal.test(value))
    ? freeParseInt(value.slice(2), isBinary ? 2 : 8)
    : (reIsBadHex.test(value) ? NAN : +value);
}
```

Walk through it:

- Numbers return immediately: the fast path for the common case.
- Symbols, both `Symbol()` and the boxed `Object(Symbol())`, return `NaN`. This is the line that makes Lodash never throw where `+value` would.
- Objects are unwrapped with `valueOf()`. If that gives another object, `other + ''` turns it into a string (`[1, 2]` becomes `"1,2"`), which the string path then handles.
- Non-strings such as `null`, `undefined` and booleans go through the native `+value`.
- Strings are trimmed, then checked against three regular expressions: `reIsBinary = /^0b[01]+$/i`, `reIsOctal = /^0o[0-7]+$/i` and `reIsBadHex = /^[-+]0x[0-9a-f]+$/i`. Binary and octal strings are parsed with `parseInt`; a signed hex string such as `"-0x1f"` is `NaN`; everything else goes to `+value`. The source comment calls these "bad signed hexadecimal string values". Modern engines already return `NaN` for `+"-0x1f"` (while `+"0x1f"` is `31`); my reading is that the regex exists for older engines that parsed it as `-31`.

Why parse `"0b101"` by hand when modern `+"0b101"` already gives `5`? Because binary and octal string syntax arrived in ES2015, and Lodash 4 supports ES5 engines, where `+"0b101"` is `NaN`. The regexes make every engine agree. In today's engines, `toNumber` mostly matches `+value`, except that it never throws on symbols. That's the part that still matters.

**`baseTrim` and a security fix.** Before 4.17.21, this line was `value = value.replace(reTrim, '')`, with `reTrim = /^\s+|\s+$/g`. The `\s+$` half has a performance problem: on a long run of spaces followed by a non-space, the regex engine tries every starting position and every length, which takes time proportional to the square of the string length. A crafted string could freeze a server for seconds. This is a ReDoS (regular expression denial of service), CVE-2020-28500, and 4.17.21 fixed it by replacing the regex with `baseTrim`, which finds the end of the text with a simple loop. We use the native `String.prototype.trim`, which trims the same set of whitespace characters as `\s` and has no such problem.

`toFinite`:

```js
function toFinite(value) {
  if (!value) {
    return value === 0 ? value : 0;
  }
  value = toNumber(value);
  if (value === INFINITY || value === -INFINITY) {
    var sign = (value < 0 ? -1 : 1);
    return sign * MAX_INTEGER;
  }
  return value === value ? value : 0;
}
```

- `!value` catches every falsey value at once. `0` and `-0` are returned as they are (`-0 === 0` is `true`), so `-0` survives; `NaN`, `null`, `""` and the rest become `0`.
- `±Infinity` becomes `±MAX_INTEGER`, which is `1.7976931348623157e+308`, the same value as `Number.MAX_VALUE`. The result stays the "biggest possible" number but is finite, so later arithmetic such as `x % 1` behaves normally (`Infinity % 1` is `NaN`).
- `value === value` is `false` only for `NaN`. It's the classic NaN check from before `Number.isNaN`.

`toInteger`:

```js
function toInteger(value) {
  var result = toFinite(value),
      remainder = result % 1;

  return result === result ? (remainder ? result - remainder : result) : 0;
}
```

Truncation by subtracting the remainder. The `result === result` check can't fail after `toFinite`, which never returns `NaN`. My reading is that it's defensive: `toInteger` stays correct even if `toFinite` changes.

**Edge cases.**

- `-0` is kept by all three functions, so `toInteger(-0)` is `-0`.
- `Number.MIN_VALUE` (`5e-324`, the smallest positive number) is finite and truncates to `0`.
- **BigInt.** `toNumber(10n)` reaches `+value`, and `+10n` throws. Lodash 4 predates BigInt in practice and never handled it. We keep that behavior and document it with a test, rather than quietly "fixing" it; it's worth knowing the original has this gap.

**Out of scope.** `isObject` and `isSymbol` are written here in minimal internal versions, because `toNumber` needs them. Chapter 2 builds the real type checks, including the `Symbol.toStringTag` pitfall that our simple `isSymbol` ignores. `toLength`, `toSafeInteger` and `toString` follow the same pattern and can wait until a function needs them.

**Relation to the current code.** After 1.2, `slice` and `chunk` convert with `Math.trunc(x) || 0`. That handles numbers, numeric strings and `NaN`, but throws on symbols, keeps `Infinity` and depends on the engine for strings such as `"0b101"`. This item replaces it with `toInteger` in both.

### Design and Implementation

**Decisions.**

- **`toNumber`, `toFinite` and `toInteger` are public.** They're exported from `src/index.ts`, as in Lodash, because users call them directly too.
- **They take `unknown` and return `number`.** `unknown` is the honest input type: the whole point is that the value could be anything. TypeScript then forces every step to check the type before using it, which mirrors the `typeof` checks in the original.
- **`isObject` and `isSymbol` go in `src/.internal/` for now.** Chapter 2 makes the public versions.
- **`isSymbol` uses `Object.prototype.toString` for boxed symbols.** `Object(Symbol())` has `typeof` `"object"`, so `typeof` alone misses it; `toString.call(x)` returns `"[object Symbol]"` for it. That's a simplified `getTag` (Chapter 2).

**Alternatives.**

- **Just use `Math.trunc(Number(x))`.** In modern engines this matches `toInteger` for numbers and strings. It throws on symbols, though, and it returns `±Infinity` and `NaN`, so every caller would need its own fix-ups. One function that guarantees "a finite integer" removes those fix-ups from every caller.
- **Throw on invalid input.** Many libraries do, and in TypeScript code it's arguably better. Lodash chose to be forgiving: its docs describe what each conversion returns, and the functions never throw on odd input. We follow the original, because the goal is to learn its design.

**Where we depart from the original.**

- `value.trim()` instead of `baseTrim`, as explained above.
- `const string = value.trim()` instead of reassigning `value`. When an `unknown` variable is reassigned, TypeScript forgets what it had narrowed it to, and `reIsBinary.test(value)` stops compiling. A new `const` keeps the `string` type.
- `+(value as number)` instead of `+value`. TypeScript refuses arithmetic on `unknown`. The cast tells it "trust me", and BigInt is exactly the case where that trust is wrong: the cast doesn't change behavior, it just stops TypeScript from pointing at it.
- Constants such as `MAX_INTEGER` live in the file that uses them. In `lodash.js` they're shared at the top of the one big file.

**Things to watch out for**

- **`Number(x)` and `parseInt(x)` aren't the same.** `parseInt("12px")` is `12`, `Number("12px")` is `NaN`; `parseInt("")` is `NaN`, `Number("")` is `0`. Lodash uses `+value` (ToNumber), with `parseInt` only for the binary and octal digits after the prefix.
- **`x !== x` is the NaN check.** If it looks like a typo, that's the point of mentioning it. `x === NaN` is always `false`.
- **Forgetting that `-0` exists.** `-0 === 0` is `true`, so most code never notices. Use `Object.is(x, -0)` or `toBe(-0)` in Vitest (which uses `Object.is`) to check for it.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/.internal/isObject.ts</code> (new)</summary>

```ts
export function isObject(value: unknown): value is object {
  const type = typeof value;
  return value != null && (type == "object" || type == "function");
}
```

`typeof null` is `"object"`, hence the `value != null` check. Functions count as objects: they can have properties, and `valueOf`.

</details>

<details>
<summary><code>lodash/src/.internal/isSymbol.ts</code> (new)</summary>

```ts
const objectToString = Object.prototype.toString;

export function isSymbol(value: unknown): value is symbol | Symbol {
  return (
    typeof value == "symbol" ||
    (typeof value == "object" &&
      value != null &&
      objectToString.call(value) == "[object Symbol]")
  );
}
```

</details>

<details>
<summary><code>lodash/src/toNumber.ts</code> (new)</summary>

```ts
import { isObject } from "./.internal/isObject";
import { isSymbol } from "./.internal/isSymbol";

const NAN = 0 / 0;
const reIsBadHex = /^[-+]0x[0-9a-f]+$/i;
const reIsBinary = /^0b[01]+$/i;
const reIsOctal = /^0o[0-7]+$/i;

export function toNumber(value: unknown): number {
  if (typeof value == "number") {
    return value;
  }
  if (isSymbol(value)) {
    return NAN;
  }
  if (isObject(value)) {
    const other = typeof value.valueOf == "function" ? value.valueOf() : value;
    value = isObject(other) ? other + "" : other;
  }
  if (typeof value != "string") {
    return value === 0 ? value : +(value as number);
  }
  const string = value.trim();
  const isBinary = reIsBinary.test(string);
  return isBinary || reIsOctal.test(string)
    ? parseInt(string.slice(2), isBinary ? 2 : 8)
    : reIsBadHex.test(string)
      ? NAN
      : +string;
}
```

</details>

<details>
<summary><code>lodash/src/toFinite.ts</code> (new)</summary>

```ts
import { toNumber } from "./toNumber";

const INFINITY = 1 / 0;
const MAX_INTEGER = 1.7976931348623157e308;

export function toFinite(value: unknown): number {
  if (!value) {
    return value === 0 ? value : 0;
  }
  const result = toNumber(value);
  if (result === INFINITY || result === -INFINITY) {
    const sign = result < 0 ? -1 : 1;
    return sign * MAX_INTEGER;
  }
  return result === result ? result : 0;
}
```

</details>

<details>
<summary><code>lodash/src/toInteger.ts</code> (new)</summary>

```ts
import { toFinite } from "./toFinite";

export function toInteger(value: unknown): number {
  const result = toFinite(value);
  const remainder = result % 1;

  return result === result ? (remainder ? result - remainder : result) : 0;
}
```

</details>

<details>
<summary><code>lodash/src/slice.ts</code> (changed)</summary>

```diff
@@ -1,4 +1,5 @@
   1  import { baseSlice } from "./.internal/baseSlice";
+  2  import { toInteger } from "./toInteger";
   3
   4  export function slice<T>(
   5    array: ArrayLike<T> | null | undefined,
@@ -9,7 +10,7 @@
  10      return [];
  11    }
  12    const length = array.length;
-       start = start == null ? 0 : Math.trunc(start) || 0;
-       end = end === undefined ? length : Math.trunc(end) || 0;
+ 13    start = start == null ? 0 : toInteger(start);
+ 14    end = end === undefined ? length : toInteger(end);
  15    return baseSlice(array, start, end);
  16  }
```

</details>

<details>
<summary><code>lodash/src/chunk.ts</code> (changed)</summary>

```diff
@@ -1,4 +1,5 @@
   1  import { baseSlice } from "./.internal/baseSlice";
+  2  import { toInteger } from "./toInteger";
   3
   4  export function chunk<T>(
   5    array: ArrayLike<T> | null | undefined,
@@ -7,7 +8,7 @@
   8    if (size === undefined) {
   9      size = 1;
  10    } else {
-         size = Math.max(Math.trunc(size) || 0, 0);
+ 11      size = Math.max(toInteger(size), 0);
  12    }
  13    if (array == null || !array.length || size < 1) {
  14      return [];
```

Only the conversions change. Thanks to 1.2, `baseSlice` didn't need to change at all.

</details>

<details>
<summary><code>lodash/src/index.ts</code> (changed)</summary>

```diff
@@ -3,3 +3,6 @@
   3  export { chunk } from "./chunk";
   4  export { compact } from "./compact";
   5  export { slice } from "./slice";
+  6  export { toFinite } from "./toFinite";
+  7  export { toInteger } from "./toInteger";
+  8  export { toNumber } from "./toNumber";
```

</details>

<details>
<summary><code>lodash/test/toNumber.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { toNumber } from "../src/index";

describe("toNumber", () => {
  it("returns numbers unchanged", () => {
    expect(toNumber(3.2)).toBe(3.2);
    expect(toNumber(Number.MIN_VALUE)).toBe(5e-324);
    expect(toNumber(Infinity)).toBe(Infinity);
  });

  it("parses numeric strings, trimming whitespace", () => {
    expect(toNumber("3.2")).toBe(3.2);
    expect(toNumber(" 12\n")).toBe(12);
  });

  it("parses binary and octal strings, rejects signed hex", () => {
    expect(toNumber("0b101")).toBe(5);
    expect(toNumber("0o17")).toBe(15);
    expect(toNumber("-0x1f")).toBeNaN();
  });

  it("returns NaN for symbols instead of throwing", () => {
    expect(toNumber(Symbol("s"))).toBeNaN();
    expect(toNumber(Object(Symbol("s")))).toBeNaN();
  });

  it("unwraps objects through valueOf", () => {
    expect(toNumber({ valueOf: () => 42 })).toBe(42);
    expect(toNumber([])).toBe(0);
    expect(toNumber(null)).toBe(0);
    expect(toNumber(undefined)).toBeNaN();
  });

  it("throws on BigInt, like the original", () => {
    expect(() => toNumber(10n)).toThrow(TypeError);
  });
});
```

</details>

<details>
<summary><code>lodash/test/toFinite.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { toFinite } from "../src/index";

describe("toFinite", () => {
  it("keeps finite numbers", () => {
    expect(toFinite(3.2)).toBe(3.2);
    expect(toFinite(Number.MIN_VALUE)).toBe(5e-324);
    expect(toFinite("3.2")).toBe(3.2);
  });

  it("turns infinities into the largest finite numbers", () => {
    expect(toFinite(Infinity)).toBe(1.7976931348623157e308);
    expect(toFinite(-Infinity)).toBe(-1.7976931348623157e308);
  });

  it("turns NaN into 0 and keeps -0", () => {
    expect(toFinite(NaN)).toBe(0);
    expect(toFinite(-0)).toBe(-0);
  });
});
```

</details>

<details>
<summary><code>lodash/test/toInteger.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { toInteger } from "../src/index";

describe("toInteger", () => {
  it("truncates toward zero", () => {
    expect(toInteger(3.2)).toBe(3);
    expect(toInteger(-3.7)).toBe(-3);
    expect(toInteger("3.2")).toBe(3);
  });

  it("handles the edges of the number line", () => {
    expect(toInteger(Number.MIN_VALUE)).toBe(0);
    expect(toInteger(Infinity)).toBe(1.7976931348623157e308);
    expect(toInteger(NaN)).toBe(0);
  });
});
```

</details>

<details>
<summary><code>lodash/test/slice.test.ts</code> (changed)</summary>

```diff
@@ -34,6 +34,10 @@
  34      expect(1 in sparse.slice()).toBe(false);
  35    });
  36
+ 37    it("never throws on a bad position", () => {
+ 38      expect(slice([1, 2, 3], Symbol("s") as unknown as number)).toEqual([1, 2, 3]);
+ 39    });
+ 40
  41    it("accepts array-likes such as strings", () => {
  42      expect(slice("abcd", 1, 3)).toEqual(["b", "c"]);
  43    });
```

</details>

<details>
<summary><code>lodash/test/chunk.test.ts</code> (changed)</summary>

```diff
@@ -26,6 +26,10 @@
  26      expect(chunk([1, 2, 3, 4, 5], 2.9)).toEqual([[1, 2], [3, 4], [5]]);
  27    });
  28
+ 29    it("never throws on a bad size", () => {
+ 30      expect(chunk([1, 2, 3], Symbol("s") as unknown as number)).toEqual([]);
+ 31    });
+ 32
  33    it("accepts array-likes such as strings", () => {
  34      expect(chunk("abcde", 2)).toEqual([["a", "b"], ["c", "d"], ["e"]]);
  35    });
```

`as unknown as number` simulates a JavaScript caller: TypeScript would never let a symbol through otherwise. These two tests fail on the 1.2 code with `TypeError: Cannot convert a Symbol value to a number`, and pass on this item's code.

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  8 passed (8)` and `Tests  36 passed (36)`; typecheck exits with code 0.

## 1.4 The `guard` Parameter

### Goal and Requirements

As a Lodash user, I want to pass `chunk` or `slice` straight to `map`, so that `lists.map(chunk)` gives the same result as `lists.map(list => chunk(list))`. When `map` calls them with `(value, index, collection)`, the index must not be taken as a size or a position.

Acceptance checks:

1. `[[1, 2], [3, 4, 5]].map(chunk)` → `[[[1], [2]], [[3], [4], [5]]]`. Without the guard, the result is `[[], [[3], [4], [5]]]`.
2. `[[1, 2], [3, 4]].map(slice)` → `[[1, 2], [3, 4]]`. Without the guard, the result is `[[], []]`.
3. `chunk([1, 2, 3], 2, {})` → `[[1, 2], [3]]`: a third argument that isn't the collection being iterated doesn't switch off the explicit size.

### Analysis

**What goes wrong.** `map` calls its callback with three arguments: the element, its index and the whole collection. Passing a function directly, `lists.map(chunk)`, means each call is `chunk(list, index, lists)`. For example:

```js
[
  [1, 2],
  [3, 4, 5],
].map(chunk);
```

is the same as:

```js
chunk([1, 2], 0, lists)    //  size 0 → []
chunk([3, 4, 5], 1, lists) //  size 1 → [[3], [4], [5]]
```

Here the second arguments, `0` and `1`, are the indexes `map` passes in, but in `chunk` that position is the size, so the results are wrong.

The same trap is famous with native methods: `["1", "2", "3"].map(parseInt)` gives `[1, NaN, NaN]`, because the index becomes `parseInt`'s radix.

**The idea: recognize the call.** To tell a call from `map`, the function checks how the three arguments relate: the third is the collection, the second is a valid index into it, and the element at that index is the first argument. That is, `collection[index] === value`. If it holds, the function ignores the second argument.

This is what the original's `isIterateeCall` checks:

```js
function isIterateeCall(value, index, object) {
  if (!isObject(object)) {
    return false;
  }
  var type = typeof index;
  if (type == 'number'
        ? (isArrayLike(object) && isIndex(index, object.length))
        : (type == 'string' && index in object)
      ) {
    return eq(object[index], value);
  }
  return false;
}
```

- The third argument must be an object: collections are.
- A numeric index must be a valid index of an array-like collection. A string index (from iterating an object with `forEach`) must be a key of it.
- Finally, `eq(object[index], value)`: the element at that position must be the first argument. `eq` is SameValueZero, which is `===` except that `NaN` equals `NaN`, so a `NaN` element still matches.

**How `chunk` and `slice` use it.** The full `chunk` from `lodash.js`:

```js
function chunk(array, size, guard) {
  if ((guard ? isIterateeCall(array, size, guard) : size === undefined)) {
    size = 1;
  } else {
    size = nativeMax(toInteger(size), 0);
  }
  ...
```

Its doc comment names the parameter: `@param- {Object} [guard] Enables use as an iteratee for methods like _.map.` (the `@param-` marks it as hidden from the public docs). The condition reads: if there's a third argument, size falls back to its default only when this is an iteratee call; if there isn't, only when `size` was omitted. Either way the default is `1`.

`slice` (shown in 1.2) has no spare parameter: its third parameter, `end`, is where `map` puts the collection. So it checks `end` itself: `end && typeof end != 'number' && isIterateeCall(array, start, end)`. A real `end` is a number (or missing), so an object in that position is the tell. Then `start = 0` and `end = length`: the whole array, which is what `slice(list)` would do.

**Concepts: `eq` and SameValueZero.** JavaScript has three equality algorithms besides `==`:

```js
NaN === NaN;             // false: Strict Equality
Object.is(NaN, NaN);     // true:  SameValue
Object.is(0, -0);        // false: SameValue tells the zeros apart
[NaN].includes(NaN);     // true:  SameValueZero, NaN equal, 0 and -0 equal
```

Lodash's `eq` implements SameValueZero, the same rule `Map`, `Set` and `includes` use: `value === other || (value !== value && other !== other)`. Chapter 6 builds deep equality on top of it.

**Edge cases.**

- **False positives are possible, but unlikely.** `chunk(lists[1], 1, lists)` written by hand looks exactly like an iteratee call, and would get size `1` either way. A third argument is almost never passed to `chunk` on purpose, which is why the trick is safe in practice.
- **A third argument that isn't the collection** (`chunk([1, 2, 3], 2, {})`): `{}` isn't array-like, so `isIterateeCall` is `false` and the explicit size wins.

**What TypeScript catches and what it doesn't.** With our types, `lists.map(slice)` is a compile error: `map` would pass `number[][]` as `end`, which is typed `number`. TypeScript already prevents the bug the runtime guard catches. `lists.map(chunk)` compiles, though: the index is a `number`, and `size` accepts numbers. So even in TypeScript, `chunk` needs its guard.

**Out of scope.** Lodash's own `map` is Chapter 3; native `Array.prototype.map` calls the function the same way, so the tests use it. `isArrayLike`, `isLength` and `isIndex` are written here in the minimal form `isIterateeCall` needs. Chapter 2 makes `isArrayLike` and `isLength` public, and Chapter 4 extends `isIndex` to string keys such as `"0"`.

**Relation to the current code.** After 1.3, `chunk` has two parameters and `slice` converts `end` unconditionally. This item adds the `guard` parameter to `chunk`, the iteratee check to `slice`, and the helpers both need.

### Design and Implementation

**Decisions.**

- **One shared `isIterateeCall`.** Many Lodash functions have a guard (`chunk`, `slice`, `take`, `drop`, `fill`, `range`, …), and they all ask the same question. Answering it in one place means one definition of "this looks like a `map` call".
- **`guard?: unknown` is visible in `chunk`'s type.** TypeScript has no hidden parameters. `unknown` makes it obvious the parameter isn't for normal use. Lodash's community type definitions (`@types/lodash`) leave it out of the public signature, but we need it in the implementation's signature.
- **`isIndex` takes numbers only for now.** `isIterateeCall` only calls it with a numeric index. Chapter 4 needs the full version that also accepts strings.
- **`eq` is in `.internal/` for now.** It's public in Lodash; Chapter 6 promotes it.

**Alternatives.**

- **Count the arguments.** `arguments.length > 2` would also catch a hand-written three-argument call, and miss nothing `map` does. But it can't tell `map`'s call apart from a deliberate one at all, while `isIterateeCall` checks the actual relationship between the arguments.
- **Make users wrap the function.** `lists.map(list => chunk(list))` always works. Lodash supports point-free style (passing functions directly, especially with `lodash/fp`), so making the direct form work was a design goal.

**Where we depart from the original.**

- `typeof index == "number"` is written inline instead of stored in a `type` variable. TypeScript narrows `index` from an inline `typeof` check, but not through a variable that holds the result.
- `index as number | string` before indexing: after the ternary, TypeScript no longer knows which branch passed, so we tell it.
- `isArrayLike` uses `typeof value != "function"` where the original uses its tag-based `isFunction`. Chapter 2 explains the difference.

**Things to watch out for**

- **Testing with an argument that happens to be the collection.** `chunk(arr, 2, arr)` isn't an iteratee call: `arr[2]` isn't `arr`. But `chunk(lists[0], 0, lists)` is. When a test for the guard fails, check what the three arguments really are.
- **Assuming a TypeScript signature protects you.** It protects TypeScript callers, and only from mismatched types. The `chunk` case shows the index passes type checking.
- **`slice`'s check depends on `end` being truthy and not a number.** A legitimate `end` of `0` is falsy and skips the check: good, because `0` is a number anyway. Keep that order if you change the condition: the cheap checks come before the call to `isIterateeCall`.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/.internal/eq.ts</code> (new)</summary>

```ts
export function eq(value: unknown, other: unknown): boolean {
  return value === other || (value !== value && other !== other);
}
```

It compares two values for equality, and counts two `NaN`s as equal (in JS, `NaN !== NaN`). Some notes:

1. The global `isNaN` won't do here: it converts its argument to a number first, so many values return `true`, for example `isNaN("abc") // true` and `isNaN({}) // true`.
2. `Number.isNaN` doesn't convert its argument and returns `true` only for an actual `NaN`, so it does the same job. The function could also be written as `value === other || (Number.isNaN(value) && Number.isNaN(other))`.
3. The code above is Lodash's own form. Lodash writes it this way for compatibility: `Number.isNaN` only arrived in ES2015.
4. This comparison is exactly the rule `includes`, `Map` and `Set` use. For example, `new Set([0, -0, NaN, NaN, -NaN])` is the same as `new Set([0, NaN])`.
5. A one-line comparison function leads to this many ideas. Reading the code alone, without AI and without anyone to guide me, I couldn't have gone this deep.

</details>

<details>
<summary><code>lodash/src/.internal/isLength.ts</code> (new)</summary>

```ts
const MAX_SAFE_INTEGER = 9007199254740991;

export function isLength(value: unknown): value is number {
  return (
    typeof value == "number" &&
    value > -1 &&
    value % 1 == 0 &&
    value <= MAX_SAFE_INTEGER
  );
}
```

A valid length is a non-negative whole number no bigger than `Number.MAX_SAFE_INTEGER` (2^53 − 1). Beyond that, consecutive integers can't all be represented, so indices would stop being exact.

Notes:

1. Also for compatibility, `MAX_SAFE_INTEGER` isn't written as `Number.MAX_SAFE_INTEGER` (ES2015) or `2**53-1` (ES2016). `Math.pow(2, 53) - 1` would work, but it's a computation; the source uses a literal, which is the simplest and avoids computing at runtime.

</details>

<details>
<summary><code>lodash/src/.internal/isArrayLike.ts</code> (new)</summary>

```ts
import { isLength } from "./isLength";

export function isArrayLike(value: unknown): value is ArrayLike<unknown> {
  return (
    value != null &&
    typeof value != "function" &&
    isLength((value as ArrayLike<unknown>).length)
  );
}
```

Functions are excluded although they have a numeric `length` (their number of declared parameters): a function is not a list.

Notes:

1. `value != null` rules out both `null` and `undefined`.
2. In `typeof value != "function"`, `typeof` always returns a string, so `!=` and `!==` give exactly the same result.
3. Front-end engineers are told again and again to use `===` and avoid `==`, but Lodash uses `==` and `!=` a lot. It's partly the library's style, and it also pays off: shorter code makes the library smaller.

</details>

<details>
<summary><code>lodash/src/.internal/isIndex.ts</code> (new)</summary>

```ts
export function isIndex(value: number, length: number): boolean {
  return !!length && value > -1 && value % 1 == 0 && value < length;
}
```

</details>

<details>
<summary><code>lodash/src/.internal/isIterateeCall.ts</code> (new)</summary>

```ts
import { eq } from "./eq";
import { isArrayLike } from "./isArrayLike";
import { isIndex } from "./isIndex";
import { isObject } from "./isObject";

export function isIterateeCall(
  value: unknown,
  index: unknown,
  object: unknown,
): boolean {
  if (!isObject(object)) {
    return false;
  }
  if (
    typeof index == "number"
      ? isArrayLike(object) && isIndex(index, object.length)
      : typeof index == "string" && index in object
  ) {
    const key = index as number | string;
    return eq((object as Record<number | string, unknown>)[key], value);
  }
  return false;
}
```

</details>

<details>
<summary><code>lodash/src/slice.ts</code> (changed)</summary>

```diff
@@ -1,4 +1,5 @@
   1  import { baseSlice } from "./.internal/baseSlice";
+  2  import { isIterateeCall } from "./.internal/isIterateeCall";
   3  import { toInteger } from "./toInteger";
   4
   5  export function slice<T>(
@@ -10,7 +11,12 @@
  11      return [];
  12    }
  13    const length = array.length;
-       start = start == null ? 0 : toInteger(start);
-       end = end === undefined ? length : toInteger(end);
+ 14    if (end && typeof end != "number" && isIterateeCall(array, start, end)) {
+ 15      start = 0;
+ 16      end = length;
+ 17    } else {
+ 18      start = start == null ? 0 : toInteger(start);
+ 19      end = end === undefined ? length : toInteger(end);
+ 20    }
  21    return baseSlice(array, start, end);
  22  }
```

</details>

<details>
<summary><code>lodash/src/chunk.ts</code> (changed)</summary>

```diff
@@ -1,11 +1,13 @@
   1  import { baseSlice } from "./.internal/baseSlice";
+  2  import { isIterateeCall } from "./.internal/isIterateeCall";
   3  import { toInteger } from "./toInteger";
   4
   5  export function chunk<T>(
   6    array: ArrayLike<T> | null | undefined,
   7    size?: number,
+  8    guard?: unknown,
   9  ): T[][] {
-       if (size === undefined) {
+ 10    if (guard ? isIterateeCall(array, size, guard) : size === undefined) {
  11      size = 1;
  12    } else {
  13      size = Math.max(toInteger(size), 0);
```

This is why 1.1 used an `if`/`else` for `size`: only the condition changes.

</details>

<details>
<summary><code>lodash/test/slice.test.ts</code> (changed)</summary>

```diff
@@ -47,3 +47,18 @@
  47      expect(slice(undefined)).toEqual([]);
  48    });
  49  });
+ 50
+ 51  describe("slice as an iteratee", () => {
+ 52    const sliceIteratee = slice as unknown as (
+ 53      value: number[],
+ 54      index: number,
+ 55      array: number[][],
+ 56    ) => number[];
+ 57
+ 58    it("copies each element when map calls it", () => {
+ 59      expect([[1, 2], [3, 4]].map(sliceIteratee)).toEqual([
+ 60        [1, 2],
+ 61        [3, 4],
+ 62      ]);
+ 63    });
+ 64  });
```

`lists.map(slice)` doesn't compile (see the Analysis section), so the test casts `slice` to the shape `map` calls it with, the way a JavaScript caller would use it.

</details>

<details>
<summary><code>lodash/test/chunk.test.ts</code> (changed)</summary>

```diff
@@ -39,3 +39,16 @@
  39      expect(chunk(undefined)).toEqual([]);
  40    });
  41  });
+ 42
+ 43  describe("chunk as an iteratee", () => {
+ 44    it("ignores the index when map calls it", () => {
+ 45      expect([[1, 2], [3, 4, 5]].map(chunk)).toEqual([
+ 46        [[1], [2]],
+ 47        [[3], [4], [5]],
+ 48      ]);
+ 49    });
+ 50
+ 51    it("keeps an explicit size when the third argument is not the collection", () => {
+ 52      expect(chunk([1, 2, 3], 2, {})).toEqual([[1, 2], [3]]);
+ 53    });
+ 54  });
```

No cast needed here: `lists.map(chunk)` compiles, which is exactly why the runtime guard matters.

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  8 passed (8)` and `Tests  39 passed (39)`; typecheck exits with code 0. On the 1.3 code, the two `map` tests fail with the results shown in the acceptance checks.
