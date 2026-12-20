# 第 3 章 集合遍历

这一章写出 Lodash 最核心的四个集合函数 `forEach`、`map`、`filter` 和 `reduce`，它们用同一套 API 遍历数组、array-like 和普通对象。先写一个简单版本把行为定下来，再把它拆成 Lodash 的两条路径：真正的数组走紧凑的专用循环（`arrayEach`、`arrayMap` 等），其他值走由 `createBaseEach` 和 `createBaseFor` 两个工厂生成的通用 `baseEach`。然后写 `keys` 和 `keysIn`，它们决定遍历对象时访问哪些键。最后加上 `return false` 约定，让 `forEach` 可以提前结束。本章参照 `lodash.js`（4.17.21）里的 `forEach`、`map`、`filter`、`reduce`、`arrayEach`、`arrayMap`、`arrayFilter`、`arrayReduce`、`createBaseEach`、`createBaseFor`、`baseFor`、`baseForOwn`、`baseEach`、`baseMap`、`baseFilter`、`baseReduce`、`castFunction`、`identity`、`keys`、`keysIn`、`arrayLikeKeys`、`baseKeys`、`baseKeysIn`、`nativeKeysIn`、`baseTimes` 和 `isIndex`，两者有差异时也参照 `lodash` npm 包里按函数拆分的模块。

## 3.1 `forEach` / `map` / `filter` / `reduce`，同时支持数组和对象

### 目标与需求

作为 Lodash 的使用者，我希望 `forEach`、`map`、`filter` 和 `reduce` 能接受数组、array-like 或普通对象，并用 `(value, index|key, collection)` 调用我的函数，这样一套 API 就能遍历任何集合。这一项用一个简单的内部遍历函数把这些行为定下来；后面几项在不改变行为的前提下，让它变快、变完整。

验收用例：

1. `forEach([1, 2], fn)` 依次调用 `fn(1, 0, array)` 和 `fn(2, 1, array)`，并返回 `array` 本身。
2. `forEach({ a: 1, b: 2 }, fn)` 先调用 `fn(1, "a", object)`，再调用 `fn(2, "b", object)`。
3. `map([1, 2, 3], n => n * 3)` → `[3, 6, 9]`；`map({ a: 4, b: 8 }, n => n * 3)` → `[12, 24]`。
4. array-like 按下标遍历：`map("ab", c => c.toUpperCase())` → `["A", "B"]`；`map({ 0: "x", length: 1 }, v => v)` → `["x"]`。
5. 稀疏数组的空位也会被访问：`map([1, , 3], v => v)` 调用 iteratee 3 次，返回没有空位的 `[1, undefined, 3]`。
6. 不传 iteratee 时使用 `identity`：`map([1, 2])` → `[1, 2]`；`filter([0, 1, "", "a"])` → `[1, "a"]`。
7. `map([[1, 2, 3], [4, 5]], chunk)` → `[[[1], [2], [3]], [[4], [5]]]`：第 1 章的 guard 在我们自己的 `map` 里也能工作。
8. `filter([1, 2, 3, 4], n => n % 2 == 0)` → `[2, 4]`；`filter({ a: 1, b: 2 }, n => n > 1)` → `[2]`。
9. `reduce([1, 2, 3], (sum, n) => sum + n, 0)` → `6`。不传 accumulator 时结果仍是 `6`，iteratee 只运行两次。显式传入 `undefined` 作为 accumulator 时，每个元素都会运行 iteratee。
10. `reduce({ a: 1, b: 2, c: 1 }, groupByValue, {})` → `{ 1: ["a", "c"], 2: ["b"] }`。
11. `forEach(null, fn)` → `null`，且 `fn` 从未被调用；`map(undefined)`、`filter(null)` → `[]`；`reduce([], add)` → `undefined`；`reduce(null, add, 5)` → `5`。

### 需求理解与分析

**这对使用者意味着什么。** Lodash 把这几个函数归在 “Collection” 分类下，集合就是“数组或对象”：

```js
_.map([1, 2, 3], n => n * 3);        // [3, 6, 9]
_.map({ a: 4, b: 8 }, n => n * 3);   // [12, 24]
_.filter({ a: 1, b: 2 }, n => n > 1); // [2]
_.reduce({ a: 1, b: 2, c: 1 }, (groups, value, key) => {
  (groups[value] ||= []).push(key);
  return groups;
}, {});                               // { 1: ['a', 'c'], 2: ['b'] }
```

iteratee 总是收到三个参数 `(value, index|key, collection)`；`reduce` 的 iteratee 在最前面多一个 accumulator。`map` 和 `filter` 总是返回数组，即使输入是对象。`forEach` 返回传进来的集合，所以它可以放在链式调用里。

`forEach` 的文档补充了一条决定其他一切的规则：“As with other "Collections" methods, objects with a "length" property are iterated like arrays. To avoid this behavior use `_.forIn` or `_.forOwn` for object iteration.” 这个开关就是第 2 章的 `isArrayLike`：有合法的 `length` 就“按下标遍历”，否则就“按键遍历”。

**相关概念。**

- **iteratee 的参数个数。** JavaScript 会忽略多余的参数，所以只声明 `value` 的 iteratee 和声明了三个参数的 iteratee 用起来一样。这也是第 1 章需要 `guard` 参数的原因：`map` 会把下标和集合传给本来不需要它们的函数。

  ```js
  _.map([[1, 2, 3]], _.chunk);   // chunk(array, 0, collection): the guard turns 0 into size 1
  ```

- **空位（hole）。** `[1, , 3]` 的长度是 3，但没有属性 `"1"`。原生的 `forEach` 和 `map` 会跳过空位，原生 `map` 还会在结果里保留空位：

  ```js
  [1, , 3].map(x => x);          // [1, <1 empty item>, 3]
  _.map([1, , 3], x => x);       // [1, undefined, 3]
  ```

  Lodash 从 `0` 遍历到 `length - 1` 并逐个读取，所以空位只是一个值为 `undefined` 的元素。Lodash 在所有地方都把稀疏数组当作稠密数组处理；3.3 会看到 `keys` 也是这样。

- **“这个参数传了吗？”** `reduce` 的 accumulator 可以合法地是 `undefined`，所以不能用 `accumulator === undefined` 判断“没传”。`arguments.length` 统计的是调用者实际传入的参数个数：

  ```js
  function f(a, b, c) { return arguments.length; }
  f(1, 2);             // 2
  f(1, 2, undefined);  // 3
  ```

  原生的 `Array.prototype.reduce` 也做同样的区分，但对没有初始值的空数组会抛出 `TypeError`。Lodash 则返回 `undefined`。

- **装箱（boxing）。** `Object(value)` 对对象原样返回，对原始值则包装成对象：`Object("ab")` 是一个 `String` 对象，自有键是 `"0"` 和 `"1"`。Lodash 在遍历之前先把集合装箱，所以字符串可以遍历，数字和布尔值也可以，只是它们没有键。

- **键的顺序。** `Object.keys` 先按升序列出像整数的键，再按插入顺序列出字符串键。Lodash 的示例里仍然写着 “iteration order is not guaranteed”：ES5 没有规定顺序，`for...in` 和 `Object.keys` 的顺序直到 ES2020 才完全确定下来。

**原项目怎么实现。** `lodash.js` 里的公开函数：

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

每个函数做两件事：用 `getIteratee` 规范化 iteratee，然后在两种实现里选一种。第二件事是 3.2 的主题。`getIteratee` 把 `undefined` 变成 `identity`，还会展开简写（`_.map(users, 'name')`），那是第 7 章的内容。npm 包里按函数拆分的模块展示了最小版本：`lodash/forEach.js` 用的是 `castFunction`，`forEach` 只需要这么多：

```js
function castFunction(value) {
  return typeof value == 'function' ? value : identity;
}
```

`initAccum = arguments.length < 3` 就是上面说的“传了吗？”判断。底层的遍历函数看不到 `arguments`，它们拿到的是一个布尔值。

**边界情况。**

- `null` 和 `undefined` 是空集合：`forEach` 原样返回它们，`map` 和 `filter` 返回 `[]`，`reduce` 返回 accumulator。
- `{ length: 0, a: 1 }` 是 array-like，所以 `_.map` 返回 `[]`，根本看不到 `a`。
- 函数有 `length`，但 `isArrayLike` 排除了函数，所以函数按它自有的可枚举键遍历（通常一个都没有）。
- `Map` 和 `Set` 有 `size` 而没有 `length`，也没有自有的可枚举键。Lodash 4 不使用迭代协议，所以 `_.map(new Set([1, 2]))` 是 `[]`。
- 长度或键列表在循环开始前只读取一次。`forEach` 过程中往数组 push 的元素不会被访问，往对象上新加的键也不会。

**不在本节范围内的。** `_.map(users, 'name')` 这样的简写在第 7 章。数组的快速路径在 3.2。真正的 `keys`（跳过原型的 `constructor`、列出稀疏数组的空位）在 3.3；在那之前，对象用 `Object.keys` 遍历。提前结束在 3.4。`forEachRight`、`reduceRight` 和别名 `each` 不在路线图里。

**和当前代码的关系。** 数组还是对象的开关是 2.3 的 `isArrayLike`。`chunk` 和 `slice` 从 1.4 起就带着的 `guard`，终于可以用 Lodash 自己的 `map` 来测试了。`identity` 是新的，它在 Lodash 里是公开函数。

### 设计与实现

**设计决定。**

- **暂时只有一个内部遍历函数 `src/.internal/baseEach.ts`。** 它把集合装箱，array-like 按下标遍历，其他对象按 `Object.keys` 遍历，最后返回集合。`map`、`filter` 和 `reduce` 传给它一个收集结果的闭包。这个版本只负责把行为定下来：3.2 会替换它的函数体，但保留名字和签名。
- **用 `castFunction` 作为 iteratee 的占位实现。** 四个函数暂时都调用 `castFunction`。第 7 章会把 `map`、`filter` 和 `reduce` 换成支持简写的 `baseIteratee`；`forEach` 保留 `castFunction`，和 `lodash/forEach.js` 一样。
- **对使用者用 overload，内部用宽松类型。** 公开的 overload 给 iteratee 精确的参数类型：array-like 是 `(value: T, index: number, collection: ArrayLike<T>)`，对象是 `(value: T[keyof T], key: string, collection: T)`。内部函数传递的是参数都为 `unknown` 的 `EachIteratee`。两类类型都放在 `src/.internal/types.ts` 一个文件里。
- **`reduce` 保留 `arguments.length < 3`。** 只有这个判断能区分 `reduce(arr, f)` 和 `reduce(arr, f, undefined)`。

**备选方案。**

- **委托给原生方法**（`Array.prototype.map.call(collection, f)`）。对 array-like 可行，但会跳过空位，没有初始值的空 `reduce` 会抛错，对普通对象则什么都不做。Lodash 定义了自己的语义，并自己实现。
- **使用迭代协议**（`for...of`）。它支持 `Map`、`Set` 和 generator，但普通对象不可迭代，而且 Lodash 4 要支持没有 `Symbol.iterator` 的引擎。Lodash 4 的集合函数从未采用它，这就是 `Map` 和 `Set` 遍历出来是空的原因。
- **`reduce` 用剩余参数**（`(collection, iteratee, ...rest)`，再看 `rest.length`）。也能工作，但每次调用都要为了数参数个数分配一个数组。

**和原项目不同的地方。**

- 用 `castFunction` 代替 `getIteratee`（见上）。
- TypeScript overload。实现签名接受 `unknown`，使用者只看得到 overload 签名。
- 3.1 的 `baseEach` 是临时替身；由 `createBaseEach` 生成的真正版本在 3.2。

**注意事项**

- **`reduce(arr, f)` 不等于 `reduce(arr, f, undefined)`。** 前者从第一个元素开始；后者先调用 `f(undefined, arr[0], 0, arr)`。
- **带 `length` 字段的对象会按下标遍历。** `_.forEach({ length: 2, name: "x" }, f)` 用下标 `0` 和 `1` 调用 `f`，永远看不到 `name`。对可能含有 `length` 的记录，用 `forOwn`（或 `Object.entries`）。
- **`Map` 和 `Set` 看起来是空的。** 先转换：`_.map([...set], f)`。
- **第三个参数不一定是传进来的那个值。** 对字符串，iteratee 收到的是 `Object(string)`，一个 `String` 对象。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/identity.ts</code>（新建）</summary>

```ts
export function identity<T>(value: T): T {
  return value;
}
```

`identity` 在 Lodash 里是公开函数，也是几乎所有接受 iteratee 的函数的默认 iteratee。

</details>

<details>
<summary><code>lodash/src/.internal/types.ts</code>（新建）</summary>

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

前四个类型描述使用者写的回调；`T[keyof T]` 表示“`T` 的任意属性值的类型”。后两个是内部函数之间传递的类型。它们用 `unknown`，因为像 `baseEach` 这样的函数不知道集合元素的类型。在 `strictFunctionTypes` 下，类型为 `(value: number) => R` 的回调不能赋值给 `(value: unknown) => R`，所以公开函数在边界处做一次类型转换（下面的 `castFunction`），而不是把每个内部函数都写成泛型。

</details>

<details>
<summary><code>lodash/src/.internal/castFunction.ts</code>（新建）</summary>

```ts
import { identity } from "../identity";

export function castFunction<F extends (...args: never[]) => unknown>(
  value: unknown,
): F {
  return (typeof value == "function" ? value : identity) as F;
}
```

类型参数 `F` 让每个调用者说明自己期望的回调形状（`EachIteratee` 或 `ReduceIteratee`）。唯一的 `as F` 是 TypeScript 相信“使用者的函数就是这个形状”的唯一地方。

</details>

<details>
<summary><code>lodash/src/.internal/baseEach.ts</code>（新建）</summary>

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

这是最简的遍历函数：把集合装箱一次，用 `isArrayLike` 选择按下标还是按键，并把装箱后的 `iterable` 作为第三个参数传出去。对数组来说，`Object(array)` 就是数组本身。类型参数 `C` 让返回类型和参数一致，这样 `forEach` 可以原样返回传进来的值。

</details>

<details>
<summary><code>lodash/src/forEach.ts</code>（新建）</summary>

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

overload 按顺序匹配。`T[]` 放在最前面，这样数组在返回值里保留自己的类型；字符串、`arguments` 和 `{ 0: "x", length: 1 }` 匹配 `ArrayLike<T>`；其他对象匹配 `T extends object`；最后一个 overload 让 `forEach(null, fn)` 能通过编译。

</details>

<details>
<summary><code>lodash/src/map.ts</code>（新建）</summary>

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

两个不带 iteratee 的 overload 描述的是 `identity` 的行为：不带 iteratee 地 map 一个对象，返回它的值，类型是 `T[keyof T][]`。

</details>

<details>
<summary><code>lodash/src/filter.ts</code>（新建）</summary>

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

predicate 的结果只看真假，所以它的返回类型是 `unknown`；用 `identity` 调用 `filter([0, 1, "", "a"])` 会保留 truthy 的值。

</details>

<details>
<summary><code>lodash/src/reduce.ts</code>（新建）</summary>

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

这里能用 `arguments.length`，因为 `reduce` 是 `function` 而不是箭头函数。带 `accumulator` 的 overload 放在前面；不带的返回 `T | undefined`，因为空集合会返回 `undefined`。闭包是块语句体，不返回任何值；3.4 会解释为什么这很重要。

</details>

<details>
<summary><code>lodash/src/index.ts</code>（修改）</summary>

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
<summary><code>lodash/test/forEach.test.ts</code>（新建）</summary>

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

第一个测试检查确切的参数，包括第三个参数就是数组本身。

</details>

<details>
<summary><code>lodash/test/map.test.ts</code>（新建）</summary>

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

`1 in result` 检查空位变成了真正的 `undefined` 元素，而不是空位。`chunk` 那个测试对应验收用例 7：`map` 调用 `chunk([1, 2, 3], 0, collection)`，guard 认出了这种调用。

</details>

<details>
<summary><code>lodash/test/filter.test.ts</code>（新建）</summary>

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
<summary><code>lodash/test/reduce.test.ts</code>（新建）</summary>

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

显式传 `undefined` 的测试把 `total` 标注为 `number | undefined`，第一个 overload 由此推断出 `A`。`[] as number[]` 给空数组一个元素类型；直接写 `[]` 会让 `T` 成为 `never`。

</details>

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  23 passed (23)` 和 `Tests  93 passed (93)`；typecheck 退出码为 0。这里的每个公开函数测试在 Lodash 4.17.21 上结果都相同。

### 学习要点

- Lodash 的集合函数接受数组、array-like 和普通对象。`isArrayLike` 是开关：有合法的 `length` 就“按下标遍历”，否则就“按自有可枚举键遍历”，所以带 `length` 字段的对象会按下标遍历。
- iteratee 总是收到 `(value, index|key, collection)`，JavaScript 会忽略没有声明的参数。这就是 `chunk` 这类带可选参数的函数要当 iteratee 用时需要 `guard` 的原因。
- Lodash 把稀疏数组当作稠密数组：它读取 `0` 到 `length - 1` 的每个下标，所以空位变成 `undefined` 值；原生的 `forEach` 和 `map` 则会跳过空位。
- `reduce` 用 `arguments.length < 3` 区分“没传 accumulator”和“accumulator 是 `undefined`”。对空集合，原生 `reduce` 会抛错，Lodash 返回 `undefined`。
- Lodash 4 不使用迭代协议：`Map` 和 `Set` 没有 `length`，也没有自有可枚举键，所以集合函数把它们当作空集合。
- 长度或键列表在循环开始前只读一次，所以遍历过程中对集合的修改不会被访问到。

## 3.2 两条路径：数组走 `arrayMap` 这类快速版本，对象走 `baseEach`（由 `createBaseEach` 生成）

### 目标与需求

作为 Lodash 的维护者，我希望真正的数组走紧凑的专用循环，其他值走一个由小工厂组装出来的共享遍历函数，这样常见情况和手写循环一样快，通用情况只需要写一遍。使用者看不到任何变化：3.1 的测试全部照样通过。

验收用例：

1. 3.1 的所有测试不做修改照样通过。
2. `arrayEach(array, fn)` 对每个下标调用 `fn` 并返回 `array`；`arrayMap([1, 2], n => n * 2)` → `[2, 4]`；`arrayMap(null, fn)` → `[]`。
3. `arrayFilter([1, 2, 3], n => n != 2)` → `[1, 3]`。
4. `arrayReduce([1, 2, 3], add, undefined, true)` → `6`；`arrayReduce([1, 2, 3], add, 10, false)` → `16`；`arrayReduce([], add, undefined, true)` → `undefined`。
5. `baseFor({ a: 1, b: 2 }, fn, Object.keys)` 先访问 `"a"` 再访问 `"b"`，并返回该对象；`createBaseFor(true)` 生成的函数先访问 `"b"` 再访问 `"a"`。
6. `baseForOwn(null, fn)` → `null`。
7. `baseEach` 按下标遍历 `{ length: 2, 0: "a", 1: "b" }`，按键遍历 `{ x: 1 }`；遍历 `"a"` 时传给 iteratee 的集合是装箱后的 `String`。
8. `createBaseEach(baseForOwn, true)` 生成的函数按 `3, 2, 1` 的顺序遍历 `[1, 2, 3]`。
9. `baseMap({ a: 1, b: 2 }, double)` → `[2, 4]`；`baseFilter({ a: 1, b: 2 }, v => v == 2)` → `[2]`；`baseReduce({ a: "x", b: "y" }, concat, undefined, true, baseEach)` → `"xy"`。

### 需求理解与分析

**这对使用者意味着什么。** 没有可见的变化。这一项讲的是速度，以及 Lodash 怎么共享代码。Lodash 在 2012 年作为 Underscore.js 的一个 fork 起步，目标是一致性和性能；`forEach`、`map`、`filter` 和 `reduce` 几乎在每个用 Lodash 的程序里都会运行。它们的数组情况值得一个专门的循环。

**相关概念。**

- **通用遍历函数的开销。** 3.1 的 `map` 调用 `baseEach`，`baseEach` 调用一个闭包，闭包再调用使用者的函数：每个元素两次调用，而且每次调用 `map` 都要分配一个闭包。专用的 `arrayMap` 只调用使用者的函数。
- **只见过一种形状的调用点。** V8 这样的引擎会针对一个调用点、一次属性读取见过的值的种类做优化。一个只从真正的数组里读 `array[index]` 的循环能保持快速；一个见过数组、字符串、`arguments` 对象和普通对象的循环就会变成通用的。我的理解是，让真正的数组走单独的路径，部分原因就在这里，但我没找到 Lodash 单独衡量这一点的 benchmark。
- **生成函数的函数。** 工厂函数接受选项，返回一个把这些选项闭包进去的函数。Lodash 用它生成只在方向或取键方式上不同的循环：

  ```js
  function makeStepper(step) {
    let count = 0;
    return () => (count += step);
  }
  const byTwo = makeStepper(2);
  byTwo();   // 2
  byTwo();   // 4
  ```

- **把策略作为参数传进去。** `baseFor(object, iteratee, keysFunc)` 不知道该遍历哪些键：调用者传 `keys` 表示只要自有键，传 `keysIn` 表示也要继承的键。循环只写一次。

**原项目怎么实现。** `lodash.js` 里的数组版本就是普通的循环：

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

（`arrayFilter` 是同样的循环，再用一个 `resIndex` 写入新数组。`arrayEach` 里的 `=== false` 判断是 3.4 的主题，这一项先不写。）

通用路径由两个工厂组装：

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

`base*` 函数把使用者的 iteratee 包进一个闭包，交给 `baseEach`：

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

逐步看：

- **两层，两件事。** `createBaseEach` 决定*怎么遍历一个集合*：`null` 直接返回，array-like 按下标，其他值交给 `eachFunc`。`createBaseFor` 决定*怎么遍历一个对象的键*：向 `keysFunc` 要键列表，然后遍历它。`baseEach = createBaseEach(baseForOwn)` 把后者插进前者。
- **为什么用工厂。** 每个工厂在 `lodash.js` 里都被调用了两次：正向和反向。`baseEachRight`（`forEachRight` 用）和 `baseForRight`（`forOwnRight` 用）就是 `fromRight = true` 的同一个循环。没有工厂就要写四个几乎一样的循环；有了工厂只写两个。循环里的 `fromRight` 判断每一步都有一点开销，这是 Lodash 为了少写代码接受的代价（推断）。
- **反向循环。** `while (fromRight ? index-- : ++index < length)`：正向时，前置自增让下标从 `0` 走到 `length - 1`。反向时，`index` 从 `length` 开始，后置自减判断的是旧值：`length` 为 truthy，所以循环体用 `length - 1` 运行，依此类推，直到判断看到 `0`（falsey）而停止，此时 `index` 为 `-1`。`createBaseFor` 的 `while (length--)` 用同样的方式倒数，从右往左时读 `props[length]`，从左往右时读 `props[++index]`。
- **`eachFunc` 也被注入到 `baseReduce` 里。** `reduce` 传 `baseEach`，`reduceRight` 传 `baseEachRight`。一个累加循环服务两个方向。
- **`baseMap` 能预分配时就预分配。** 对 array-like，结果长度已知，所以创建 `Array(length)` 并按下标写入。对对象则从 `[]` 开始。
- **`initAccum ? (initAccum = false, value) : ...`。** 逗号运算符计算两边并返回右边的值：一个表达式里既清掉标志，又把第一个元素作为 accumulator。
- **分派用的是 `isArray`，不是 `isArrayLike`。** 只有真正的数组走快速路径。字符串、`arguments` 和 typed array 也是 array-like，但它们走 `createBaseEach`，仍然按下标遍历，只是多一层闭包。

**边界情况。**

- `baseForOwn` 检查 `object &&`，所以 `baseForOwn(null)` 返回 `null`，`baseForOwn(0)` 返回 `0`。`createBaseEach` 已经过滤了 `null`；这个保护是给 `forOwn` 等其他调用者的。
- 数组函数接受 `null`（`length` 变成 `0`），因为 Lodash 的其他内部函数调用它们时，数组可能不存在。
- 两条路径必须一致。两条都访问空位，都传 `(value, index, collection)`；数组路径传数组本身，通用路径传 `Object(collection)`，对数组来说是同一个对象。

**不在本节范围内的。** `forEachRight`、`reduceRight`、`forOwn` 和 `forIn` 不在路线图里，但这一项写出了它们要用的 `fromRight` 选项。在 3.3 写出 `keys` 之前，`baseForOwn` 仍用 `Object.keys`。`=== false` 判断在 3.4。

**和当前代码的关系。** 3.1 的 `baseEach` 被工厂生成的版本替换；名字和行为不变，所以 `forEach`、`map`、`filter` 和 `reduce` 继续工作。这又是第 1 章的分层：公开函数负责检查和转换（`castFunction`、`arguments.length`），`array*` 和 `base*` 函数负责干活。

### 设计与实现

**设计决定。**

- **每个内部函数一个文件**，和 Lodash 的模块一样：`arrayEach`、`arrayMap`、`arrayFilter`、`arrayReduce`、`createBaseFor`、`baseFor`、`baseForOwn`、`createBaseEach`、`baseEach`、`baseMap`、`baseFilter` 和 `baseReduce`，都放在 `src/.internal/`。
- **写出 `fromRight`，但暂时不用。** 没有公开函数反向遍历，但这套设计正是为了这两个工厂而存在的，所以保留这个选项，并用一个测试覆盖它。
- **内部类型保持宽松。** `array*` 函数对元素类型是泛型的，因为调用者知道元素类型。`arrayReduce` 和 `baseReduce` 的 accumulator 是 `unknown`：公开的 overload 已经说明了 `A` 是什么。
- **`baseFor` 的 `keysFunc` 接受 `{}`。** 在 TypeScript 里，`{}` 表示“除 `null` 和 `undefined` 之外的任何值”，包括原始值，这正是 `keys` 将来要接受的。`Object.keys` 符合这个类型，所以这一项里 `baseForOwn` 可以直接传它。

**备选方案。**

- **所有值走同一条通用路径**（3.1 的设计）。代码更少，而且现代引擎能很好地内联小闭包，所以差距比 2012 年小（推断）。Lodash 保留了拆分；这些函数是它最热的代码，多出来的代码和它们的运行次数相比很便宜。
- **数组路径用原生方法**（`array.map(iteratee)`）。原生方法会跳过空位，还要处理子类和 `Symbol.species`；Lodash 要的是稠密的、普通数组的语义，所以自己写循环。
- **用类或对象代替工厂**（一个带 `reverse` 标志的 `Iterator` 类）。也能工作，但模块加载时创建一次的闭包更轻，也和 Lodash 其他部分的风格一致。

**和原项目不同的地方。**

- `baseReduce` 里用 `if/else` 语句块代替逗号运算符；行为相同。
- **分派写成三元表达式里的调用，而不是 `var func = isArray(c) ? arrayMap : baseMap; func(c, f)`。** TypeScript 不能调用由泛型函数类型组成的联合类型，而且在三元表达式里用 `Array.isArray` 还能把 `collection` 收窄成数组，供 `arrayMap` 使用。
- `array*` 循环里的 `array!`。当 `array` 是 `null` 时，`length` 是 `0`，循环体不会运行，但 TypeScript 无法把 `length` 和 `array` 联系起来，所以用非空断言说明这一点。
- 内部回调把第三个参数命名为 `iterable`，而不是遮蔽外层的 `collection`。

**注意事项**

- **只改了一条路径。** 对数组语义的任何改动（空位、参数、提前结束）都要同时改 `array*` 和 `createBaseEach`，否则数组和 array-like 的行为就会开始不一致。3.1 的测试覆盖了两条路径，它们是这里的安全网。
- **`fromRight` 循环很容易差一。** 两个方向都要用至少三个元素来测试。
- **用 `Array(length)` 预分配。** 写满每个下标才会填满它。如果循环可能跳过写入，结果里就会留下空位；`baseMap` 会写入它访问的每个下标，所以是安全的。
- **`isArray` 和 `isArrayLike` 决定的是不同的事。** `isArray` 选择快速循环；`isArrayLike`（在 `createBaseEach` 里）选择按下标还是按键。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/.internal/arrayEach.ts</code>（新建）</summary>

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

从 `-1` 开始的 `while (++index < length)` 是 Lodash 的循环写法，效果和 `for` 循环一样。3.4 会给这个循环加上 `=== false` 判断。

</details>

<details>
<summary><code>lodash/src/.internal/arrayMap.ts</code>（新建）</summary>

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

结果用 `Array(length)` 预分配，再按下标填入。

</details>

<details>
<summary><code>lodash/src/.internal/arrayFilter.ts</code>（新建）</summary>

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

结果的大小事先不知道，所以用 `resIndex` 记录下一个空槽位。

</details>

<details>
<summary><code>lodash/src/.internal/arrayReduce.ts</code>（新建）</summary>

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

`initAccum && length` 意味着没有 accumulator 的空数组直接返回传进来的 `undefined`，不调用 iteratee。

</details>

<details>
<summary><code>lodash/src/.internal/createBaseFor.ts</code>（新建）</summary>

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

导出 `KeysFunc`，因为 `baseForOwn`（以及以后像 `forIn` 这样的调用者）要传自己的取键函数。返回的函数是泛型的，所以 `baseFor(object, ...)` 返回和传入相同的类型。

</details>

<details>
<summary><code>lodash/src/.internal/baseFor.ts</code>（新建）</summary>

```ts
import { createBaseFor } from "./createBaseFor";

export const baseFor = createBaseFor();
```

工厂只在模块加载时运行一次。

</details>

<details>
<summary><code>lodash/src/.internal/baseForOwn.ts</code>（新建）</summary>

```ts
import { baseFor } from "./baseFor";
import type { EachIteratee } from "./types";

export function baseForOwn<T>(object: T, iteratee: EachIteratee): T {
  return object && baseFor(object, iteratee, Object.keys);
}
```

在 3.3 之前先用 `Object.keys` 顶替；它本来就符合 `KeysFunc` 的形状。

</details>

<details>
<summary><code>lodash/src/.internal/createBaseEach.ts</code>（新建）</summary>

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

`EachFunc` 是泛型的，所以 `eachFunc(collection, iteratee)` 返回集合自己的类型，生成的函数也一样。`!isArrayLike` 分支返回之后，TypeScript 知道 `collection` 是 array-like，所以 `collection.length` 能通过编译。

</details>

<details>
<summary><code>lodash/src/.internal/baseEach.ts</code>（修改）</summary>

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

手写的遍历函数变成了一行。行为不变：array-like 按下标，其他对象经由 `baseForOwn` 和 `Object.keys`。

</details>

<details>
<summary><code>lodash/src/.internal/baseMap.ts</code>（新建）</summary>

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

块语句体 `{ result[++index] = ... }` 返回 `undefined`。3.4 会说明为什么它不能返回赋值的结果。

</details>

<details>
<summary><code>lodash/src/.internal/baseFilter.ts</code>（新建）</summary>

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
<summary><code>lodash/src/.internal/baseReduce.ts</code>（新建）</summary>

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

`eachFunc` 是参数而不是 import，这样将来的 `reduceRight` 可以传入反向的遍历函数。

</details>

<details>
<summary><code>lodash/src/forEach.ts</code>（修改）</summary>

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
<summary><code>lodash/src/map.ts</code>（修改）</summary>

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

构造结果的代码移到了 `arrayMap` 和 `baseMap` 里。

</details>

<details>
<summary><code>lodash/src/filter.ts</code>（修改）</summary>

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
<summary><code>lodash/src/reduce.ts</code>（修改）</summary>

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

`initAccum` 变成了 `const`：公开函数只负责算出它，遍历函数把它作为参数，持有自己的副本。

</details>

<details>
<summary><code>lodash/test/arrayHelpers.test.ts</code>（新建）</summary>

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

这四个数组函数是内部函数，所以共用一个测试文件，从 `src/.internal/` 直接导入，和 `baseSlice.test.ts` 一样。

</details>

<details>
<summary><code>lodash/test/baseEach.test.ts</code>（新建）</summary>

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

`fromRight` 的测试生成了还没有公开函数使用的函数；它们展示了这两个工厂是干什么用的。

</details>

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  25 passed (25)` 和 `Tests  104 passed (104)`；typecheck 退出码为 0。3.1 的测试没有改动，仍然通过。

### 学习要点

- Lodash 的集合函数有两条路径：`Array.isArray` 把真正的数组送进直接调用使用者函数的紧凑循环（`arrayEach`、`arrayMap`、`arrayFilter`、`arrayReduce`），其他值走 `baseEach` 再加一层包装闭包。
- `createBaseEach(eachFunc, fromRight)` 回答“怎么遍历一个集合？”（array-like 按下标，否则交给 `eachFunc`），`createBaseFor(fromRight)` 回答“怎么遍历一个对象的键？”（`keysFunc` 返回什么就遍历什么）。`baseEach = createBaseEach(baseForOwn)` 把两者连起来。
- 闭包住 `fromRight` 这类选项的工厂，可以不复制代码就得到同一个循环的正向和反向版本（`baseEach` 和 `baseEachRight`，`baseFor` 和 `baseForRight`）。
- 把变化的部分作为参数传入（`baseFor` 的 `keysFunc`、`baseReduce` 的 `eachFunc`），一个循环就能同时服务 `forOwn` 和 `forIn`，或者 `reduce` 和 `reduceRight`。
- `while (fromRight ? index-- : ++index < length)` 用一个循环走两个方向：后置自减判断的是旧值，所以循环体看到的是从 `length - 1` 到 `0`。
- 当两条代码路径实现同一个约定时，针对约定写的测试（这里是 3.1 的测试）是让性能重构保持安全的东西。

## 3.3 `keys` 和 `keysIn` 的区别，`arrayLikeKeys` 怎么处理稀疏数组和 `arguments`

### 目标与需求

作为 Lodash 的使用者，我希望 `keys` 列出对象自有的可枚举键，`keysIn` 再加上继承的键，数组、`arguments`、字符串和 typed array 按下标列出，这样我看到的键正好就是 `forEach` 访问的键。这一项写出这两个函数，并让 `baseForOwn` 和 `isEmpty` 改用它们。

验收用例：

1. `keys({ a: 1, b: 2 })` → `["a", "b"]`。对 `class Foo { a = 1; b = 2 }`，并在 `Foo.prototype` 上加 `c`，`keys(new Foo())` → `["a", "b"]`，`keysIn(new Foo())` → `["a", "b", "c"]`。
2. `keys([1, , 3])` → `["0", "1", "2"]`（`Object.keys` 给出 `["0", "2"]`）；设置 `array.foo = "x"` 之后 → `["0", "1", "2", "foo"]`。
3. 有两个参数的 `arguments` 对象，`keys` → `["0", "1"]`（没有 `length`，没有 `callee`）；`keys("hi")` → `["0", "1"]`；`keys(new Uint8Array(2))` → `["0", "1"]`。
4. `keys({ 0: "a", length: 1 })` → `["0", "length"]`。
5. 对 `Foo.prototype = { constructor: Foo, greet() {} }`：`keys(Foo.prototype)` → `["greet"]`，`keysIn(Object.create(Foo.prototype))` → `["greet"]`，`keysIn(Foo.prototype)` → `["greet"]`；但 `keys({ constructor: 1 })` 和 `keysIn({ constructor: 1 })` → `["constructor"]`。
6. `keys(null)`、`keys(undefined)`、`keys(1)`、`keysIn(null)` → `[]`；`keysIn("hi")` → `["0", "1"]`；加上 `foo` 之后的 `keysIn([1, 2])` → `["0", "1", "foo"]`。
7. `isIndex("1", 3)` → `true`；`isIndex("01", 3)`、`isIndex("", 3)`、`isIndex(" 1", 3)`、`isIndex("1.0", 3)`、`isIndex(Symbol("1"), 3)` → `false`；`isIndex(5)` → `true`；`isIndex(2 ** 53)` → `false`。
8. 用用例 5 的原型调用 `forEach(Foo.prototype, fn)`，只访问 `"greet"`。

### 需求理解与分析

**这对使用者意味着什么。**

```js
_.keys([1, , 3]);           // ['0', '1', '2']
Object.keys([1, , 3]);      // ['0', '2']

function Foo() { this.a = 1; }
Foo.prototype.c = 3;
_.keys(new Foo);            // ['a']
_.keysIn(new Foo);          // ['a', 'c']
_.keys('hi');               // ['0', '1']
```

`keys` 是加上 Lodash 规则的 `Object.keys`：array-like 列出从 `0` 到 `length - 1` 的每个下标，原型对象隐藏它的 `constructor`。`keysIn` 再加上继承的可枚举键，和 `for...in` 一样。它们的作用不止于自身：`forOwn`、`assign`、`isEqual` 的对象比较、`cloneDeep` 和 `merge` 都从 `keys` 或 `keysIn` 拿键列表。

**相关概念。**

- **自有和继承，可枚举和不可枚举。** `Object.keys` 返回自有的可枚举字符串键。`for...in` 返回自有和继承的可枚举字符串键。两者都不返回 symbol 键和不可枚举属性。类的方法不可枚举；类字段和用 `=` 赋值的属性可枚举。

- **数组下标是字符串。** 属性键是字符串（或 symbol），所以 `array[1]` 读的是属性 `"1"`。只有*规范形式*的数字字符串才是下标：`"01"`、`"1.0"` 和 `" 1"` 都是普通属性。

  ```js
  const a = [];
  a["01"] = "x";
  a.length;            // 0: "01" isn't an index
  ```

- **`for...in` 在 array-like 上看到什么。** 在数组上，它列出存在的下标（不包括空位）和其他可枚举属性。在 `arguments` 上，它列出下标：`length` 和 `callee` 不可枚举。在字符串原始值上，`for...in` 先装箱再列出下标。

- **原型对象和 `constructor`。** 默认原型上的 `constructor` 不可枚举。用字面量替换原型，即 `Foo.prototype = { constructor: Foo, ... }` 这种常见写法，会让它变成可枚举的。第 2 章的 `isPrototype` 能认出这样的对象。

**原项目怎么实现。** `lodash.js` 里：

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

逐步看 `arrayLikeKeys`：

1. **这是不是“真正的”列表？** 数组、`arguments`、buffer 和 typed array 是可以从 `length` 得知下标的列表。对它们，`skipIndexes` 为 `true`。
2. **生成下标。** `baseTimes(n, String)` 依次调用 `String(0)`、`String(1)`……，返回 `["0", "1", ...]`。从 `0` 到 `length - 1` 的每个下标都会列出，*包括空位*。`lodash.js` 里 `baseKeys` 的注释说明这是有意的：它是 “the base implementation of `_.keys` which doesn't treat sparse arrays as dense”，也就是说 `_.keys` 会把稀疏数组当作稠密数组。于是 `keys(array)` 和 `forEach(array)` 访问的内容一致。
3. **加上其他键。** `for...in` 找出所有可枚举的键，条件会去掉已经列出的：下标键（`isIndex(key, length)`），以及有 bug 的引擎错误地设为可枚举的键（Safari 9 的 `length`，Node 0.10 和 PhantomJS 2 的 buffer 与 typed array 内部属性）。`inherited` 决定继承的键算不算。
4. **其他 array-like**（字符串、`{ 0: "a", length: 1 }`）的 `skipIndexes` 为 `false`。不生成任何下标，由 `for...in` 列出它们的自有键，包括 `length`。字符串的自有键正好就是它的下标，所以 `keys("hi")` 是 `["0", "1"]`。

`isIndex` 必须接受字符串键，因为 `for...in` 产生的是字符串：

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

`reIsUint` 接受 `"0"`，或者不以 0 开头的数字串，也就是规范形式。没有它的话，`"" % 1 == 0` 和 `"" < length` 都会把 `""` 转成 `0`，于是 `""` 会被当作下标 `0`，`"01"` 会被当作 `1`。`type != 'symbol'` 要先判断，因为 `RegExp.prototype.test` 会把参数转成字符串，而 symbol 转字符串会抛出 `TypeError`。`length` 的默认值 `MAX_SAFE_INTEGER` 让调用者可以问“它可能是某个东西的下标吗？”

非 array-like 的一侧：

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

- `nativeKeys` 是 `overArg(Object.keys, Object)`，即 `Object.keys(Object(value))`。在 ES5 里，`Object.keys` 遇到原始值会抛出 `TypeError`；ES2015 改成了先装箱。`Object` 这一步让 `_.keys(1)` 在 ES5 引擎上也能工作。
- `baseKeys` 只对原型对象走慢路径，并在那里去掉 `constructor`。
- `baseKeysIn` 在 `constructor` 是继承来的时候去掉它（否则 `Foo` 的实例会显示原型上可枚举的 `constructor`），或者对象本身是原型时去掉它。普通对象自有的 `constructor` 键，比如 `{ constructor: 1 }`，会保留：在那里它是数据。
- 原始值跳过这些：`nativeKeysIn` 把它们装箱，列出所有键。

**边界情况。**

- 空位会被 `keys` 列出，但不会被 `Object.keys` 列出；数组上的其他属性排在下标之后。
- typed array 的 `buffer`、`byteLength` 和 `byteOffset` 是原型上的 getter，不可枚举，所以现代引擎从不列出它们。
- 被修改过 `length` 的 `arguments` 对象（`arguments.length = 5`）会列出五个下标，因为 `baseTimes` 信任 `length`。
- symbol 键和不可枚举属性永远不会被列出。
- `keysIn` 会列出其他代码加到 `Object.prototype` 上的属性（原型污染），因为 `for...in` 会列出它们。

**不在本节范围内的。** `forOwn`、`forIn` 和 `values` 不在路线图里。第 4 章的 `baseSet` 会用数字和字符串调用 `isIndex`，直接用这一项的版本。第 6 章和第 8 章在比较和克隆对象时会用 `keys` 和 `keysIn`。

**和当前代码的关系。** 第 1 章为 `isIterateeCall` 写了只接受数字的 `isIndex`，文档里说第 4 章会把它扩展到字符串。`arrayLikeKeys` 更早需要字符串形式，所以扩展提前到这里；`isIterateeCall` 传的是数字，不受影响。复用了 `isPrototype`（2.4）以及 `isArguments` 和 `isTypedArray`（2.3）。两个临时替身被换掉：`baseForOwn` 从 `Object.keys` 改用 `keys`，`isEmpty` 的原型分支从内联过滤改用 `baseKeys`，和第 2 章文档的计划一致。

### 设计与实现

**设计决定。**

- **`keys` 和 `keysIn` 是公开函数（`src/`）；`arrayLikeKeys`、`baseKeys`、`baseKeysIn` 和 `baseTimes` 是内部函数。** `nativeKeysIn` 是 `baseKeysIn.ts` 里的私有函数，它是唯一的使用者。`nativeKeys` 直接内联成 `Object.keys(Object(object))`。
- **`isIndex` 接受 `unknown` 和可选的 `length`。** 这是原项目的约定。
- **保留 Safari 9 的 `length` 判断，去掉 Node 0.10 和 PhantomJS 的判断。** `length` 判断只多一次比较，防的是 `arguments` 上一个真实存在过的引擎怪癖。另外两个描述的属性，现代引擎都不会设为可枚举。
- **没有 `isBuffer`。** 和 2.4 一样，Node 的 `Buffer` 是 `Uint8Array`，`isTypedArray` 已经覆盖它。
- **`baseForOwn` import 公开的 `keys`。** 原项目就是这样；`isIterateeCall` 也以同样的方式 import 公开函数。

**备选方案。**

- **到处用 `Object.keys`。** 更简单也更快，但空位会消失（于是 `keys` 和 `forEach` 对稀疏数组的看法不一致），原型的 `constructor` 也会出现。Lodash 选择了自己各函数之间的一致，而不是和原生函数一致。
- **`Reflect.ownKeys`。** 它包括 symbol 和不可枚举的键。它回答的是另一个问题（“所有自有键”），而 Lodash 问的是“可枚举的数据键”；而且 ES5 里没有它。
- **只用 `for...in` 列出下标。** 会跳过空位，也没有地方修正引擎怪癖。从 `length` 生成下标也比逐个检测更便宜。

**和原项目不同的地方。**

- 没有 `isBuffer` 分支，也没有 Node 0.10 和 PhantomJS 的键。
- `isIndex` 在第 3 章而不是第 1 章文档说的第 4 章获得字符串支持。
- `isIndex` 里的 `value as string` 和 `value as number` 类型断言：这些比较依赖 JavaScript 把 `"3"` 转换成 `3`，TypeScript 只有在明确告知时才允许。

**注意事项**

- **`for...in` 的键是字符串。** 和数字比较只能靠类型转换，而类型转换也会接受 `""`、`"01"` 和 `" 1"`。这就是 `reIsUint` 的用途。
- **对稀疏数组，`keys(array)` 不等于 `Object.keys(array)`。** 在两者之间切换的代码，对空位的行为会变。
- **带 `length` 的普通对象**，`keys` 按它的自有键列出（`["0", "length"]`），`forEach` 却按下标遍历它。`keys` 只对真正的列表使用 `skipIndexes`；`forEach` 用的是 `isArrayLike`。
- **`keysIn` 会带上 `Object.prototype` 上的污染。** 想要“这个对象的数据”时用 `keys`。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/.internal/isIndex.ts</code>（修改）</summary>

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

`length = length == null ? ... : length` 给参数重新赋值，和原项目一样。`reIsUint.test` 之后的比较，作用在一个已知是数字或规范数字串的值上。

</details>

<details>
<summary><code>lodash/src/.internal/baseTimes.ts</code>（新建）</summary>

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

把 `String` 当作 iteratee 传入，就把每个下标变成了对应的键：`String(2)` 是 `"2"`。

</details>

<details>
<summary><code>lodash/src/.internal/arrayLikeKeys.ts</code>（新建）</summary>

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

`isArr`、`isArg`、`isType` 这条链只在前面的判断失败时才检查下一个类型，所以数组永远不会走到 `getTag`。`length` 是生成的下标个数，所以 `isIndex(key, length)` 恰好去掉已经列出的键。

</details>

<details>
<summary><code>lodash/src/.internal/baseKeys.ts</code>（新建）</summary>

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

`Object(object)` 把 `null` 和 `undefined` 变成 `{}`，所以 `keys(null)` 是 `[]` 而不是 `TypeError`。

</details>

<details>
<summary><code>lodash/src/.internal/baseKeysIn.ts</code>（新建）</summary>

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

条件就是原项目的写法，整体取反：保留一个键，除非它是 `constructor`，并且对象是原型或者这个键是继承来的。

</details>

<details>
<summary><code>lodash/src/keys.ts</code>（新建）</summary>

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
<summary><code>lodash/src/keysIn.ts</code>（新建）</summary>

```ts
import { arrayLikeKeys } from "./.internal/arrayLikeKeys";
import { baseKeysIn } from "./.internal/baseKeysIn";
import { isArrayLike } from "./isArrayLike";

export function keysIn(object: unknown): string[] {
  return isArrayLike(object) ? arrayLikeKeys(object, true) : baseKeysIn(object);
}
```

`keys` 和 `keysIn` 只在 `inherited` 标志和非 array-like 的辅助函数上不同。

</details>

<details>
<summary><code>lodash/src/.internal/baseForOwn.ts</code>（修改）</summary>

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

现在遍历对象时会跳过原型的 `constructor`，和 `keys` 一样。

</details>

<details>
<summary><code>lodash/src/isEmpty.ts</code>（修改）</summary>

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

这就是原项目里的那一行。2.4 的测试覆盖了它，不做修改照样通过。

</details>

<details>
<summary><code>lodash/src/index.ts</code>（修改）</summary>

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
<summary><code>lodash/test/isIndex.test.ts</code>（新建）</summary>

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
<summary><code>lodash/test/keys.test.ts</code>（新建）</summary>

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

`Object.assign(Foo.prototype, { c: 3 })` 不用类型断言就给类的原型加上一个可枚举属性。对 `function` 写 `Foo.prototype = { ... }` 在 TypeScript 里能通过编译，和 2.4 的 `isEmpty` 测试一样。

</details>

<details>
<summary><code>lodash/test/keysIn.test.ts</code>（新建）</summary>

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

`Object.create(Foo.prototype)` 不调用 `Foo` 就创建一个实例；`Foo` 是普通函数，TypeScript 不允许对它用 `new`。

</details>

<details>
<summary><code>lodash/test/forEach.test.ts</code>（修改）</summary>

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

在 `baseForOwn` 改用 `keys` 之前，这个测试会失败：`Object.keys` 也会列出 `constructor`。

</details>

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  28 passed (28)` 和 `Tests  117 passed (117)`；typecheck 退出码为 0。公开函数的测试在 Lodash 4.17.21 上结果相同。

### 学习要点

- `keys` 列出自有的可枚举键，`keysIn` 再加上继承的；两者对数组、`arguments` 和 typed array 都是先生成从 `0` 到 `length - 1` 的每个下标，再加上其他可枚举键。
- 从 `length` 生成下标（`baseTimes(length, String)`）让 `keys` 把稀疏数组当作稠密数组，从而和 `forEach` 访问的内容保持一致。`Object.keys` 会跳过空位。
- 属性键是字符串，只有规范形式的数字串才是数组下标。`isIndex` 先用 `/^(?:0|[1-9]\d*)$/` 检测，因为单靠类型转换会把 `""` 当作 `0`、把 `"01"` 当作 `1`；它还要先排除 symbol，因为把 symbol 转成字符串会抛错。
- Lodash 在原型对象上隐藏 `constructor`（`Foo.prototype = { constructor: Foo }` 会让它可枚举），在 `keysIn` 里只要 `constructor` 是继承来的也隐藏它，但保留普通对象自有的 `constructor`，因为在那里它是数据。
- `Object.keys(Object(value))` 让取键操作在 ES5 引擎上对原始值和 `null` 也安全，因为那时 `Object.keys` 遇到非对象会抛错。
- Safari 9 的可枚举 `arguments.length` 这类引擎 bug，用一个有针对性的判断处理，并在注释里写明是哪个引擎，这样等引擎淘汰后就能删掉这个判断。

## 3.4 用 `return false` 提前退出循环

### 目标与需求

作为 Lodash 的使用者，我希望在 iteratee 里返回 `false` 就能停止 `forEach`，这样不用抛异常就能结束一次查找。只有显式的 `false` 才会停止；`map`、`filter` 和 `reduce` 总是访问所有元素。

验收用例：

1. `forEach([1, 2, 3], n => { seen.push(n); return n < 2; })` 访问 `1, 2`；字符串（`"abc"` 在 `"b"` 处停止）和对象（`{ x, y, z }` 在 `"y"` 处停止）也一样。
2. 返回 `0`、`""`、`null`、`undefined` 或 `NaN` 不会停止：3 个元素都会被访问。
3. `forEach(array, () => false)` 仍然返回 `array`。
4. `createBaseEach(baseForOwn, true)` 生成的函数也会停止：遍历 `[1, 2, 3]` 并在 `2` 处返回 `false`，访问的是 `3, 2`。
5. `map([1, 2, 3], () => false)` → `[false, false, false]`；`map({ a: 1, b: 2 }, () => false)` → `[false, false]`；对 `{ a, b }` 调用 `filter`，predicate 返回 `false`，它被调用两次；`reduce({ a, b, c }, () => false, true)` 调用 3 次后 → `false`。

### 需求理解与分析

**这对使用者意味着什么。** `forEach` 的文档：“Iteratee functions may exit iteration early by explicitly returning `false`.”

```js
_.forEach(users, user => {
  if (user.id === targetId) {
    found = user;
    return false;            // stop here
  }
});
```

jQuery 的 `$.each` 有同样的约定（“We can break the $.each() loop at a particular iteration by making the callback function return false”），Lodash 沿用了它。我的理解是 Lodash 采用这个约定是因为 jQuery 让它变得人人熟悉；我没有找到说明这一点的提交或文档。

**相关概念。**

- **原生 `forEach` 停不下来。** `break` 只能出现在循环语句里，而回调是一个单独的函数。跳出 `Array.prototype.forEach` 的办法只有抛异常，或者走到结尾。原生的替代方案是带 `break` 的 `for...of`，或者按自己的条件停止的 `some`/`every`/`find`。
- **为什么是 `=== false` 而不是“falsey”。** 很多回调会无意中返回点什么：

  ```js
  _.forEach(items, item => out.push(item));   // returns the new length, a number
  _.forEach(items, item => void log(item));   // returns undefined
  ```

  如果任何 falsey 值都会停止循环，那么第二个回调，以及所有块语句体的回调，都会在第一个元素之后停止，因为它们返回 `undefined`。返回计数或下标的回调也可能返回 `0`。只有 `false` 几乎不会被无意中返回，所以只有 `false` 才是信号。
- **表达式体的箭头函数会返回那个表达式的值。** `x => (flags[x] = check(x))` 返回赋的值，所以 `forEach` 会在第一个 `check(x)` 为 `false` 的地方停止。块语句体（`x => { flags[x] = check(x); }`）返回 `undefined`。

**原项目怎么实现。** 判断放在三个最内层的循环里，3.2 的摘录里已经出现过：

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

所以 `forEach` 在数组（`arrayEach`）、array-like（`createBaseEach`）和对象（经由 `baseForOwn` 的 `createBaseFor`）上都能停止，正向反向都可以。

为什么 `map`、`filter` 和 `reduce` 不会停止？在数组路径上，`arrayMap`、`arrayFilter` 和 `arrayReduce` 没有这个判断。在通用路径上，它们调用的 `baseEach` 有这个判断，但中间隔着一个块语句体的闭包，返回的是 `undefined`：

```js
baseEach(collection, function(value, key, collection) {
  result[++index] = iteratee(value, key, collection);   // no return
});
```

使用者返回的 `false` 进了 `result`，从不回到循环。这也是 `baseReduce` 把 `accumulator = ...` 写成语句的原因：否则一个 accumulator 变成 `false` 的 reduce 就会停止。

同一个协议也是内部工具。`some` 和 `every` 就是靠在闭包里返回 `false` 来提前停止的：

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

`return false` 对 `forEach`、`forIn`、`forOwn` 和 `transform` 是公开约定，对 `some`、`every` 等函数是内部的控制通道。

**边界情况。**

- 不管是否提前停止，`forEach` 都返回集合，所以调用者看不出它停没停。需要的话在闭包里记录（`found = user`）。
- 对最后一个元素返回 `false` 不会改变任何事。
- `reduce` 不能停止。Lodash 的 `transform` 可以：它的 iteratee “may exit iteration early by explicitly returning `false`”。

**不在本节范围内的。** `some`、`every`、`find`、`forOwn`、`forIn` 和 `transform` 不在路线图里；它们的提前结束都来自这里修改的循环。

**和当前代码的关系。** 3.2 的三个循环 `arrayEach`、`createBaseEach` 和 `createBaseFor` 各加一个 `if`。3.2 的 `base*` 闭包本来就是块语句体，所以 `map`、`filter` 和 `reduce` 不用再改，照样访问所有元素。

### 设计与实现

**设计决定。**

- **判断只放在最底层的循环里。** 公开函数不知道它的存在；它们能不能提前停止，取决于用的是哪个遍历函数和哪种闭包。
- **`=== false`**，严格相等，和原项目一样。
- **`break`，然后正常 `return`。** 函数仍然返回集合。

**备选方案。**

- **抛出一个哨兵异常再捕获。** 这是跳出原生 `forEach` 的常见变通办法。创建异常很慢，可能被使用者自己的 `try` 吞掉，还会让调试器停在上面。
- **单独的 `forEachUntil`，或基于 `some` 的循环。** 使用者可以写 `_.some(arr, x => { ...; return done; })`，很多人也这么写。在 `forEach` 里放一个专门的信号读起来更清楚，代价是每个元素一次比较。
- **任何 falsey 值都停止。** 上面已经否定：`undefined` 是回调最常见的返回值。

**和原项目不同的地方。** 没有：三处判断都和原项目一样。

**注意事项**

- **表达式体箭头函数无意中返回 `false`。** `forEach(list, x => (ok = validate(x)))` 会在第一个无效元素处停止。返回值不是用作信号时，用块语句体。
- **以为 `map` 会停止。** 它不会；返回 `false` 只是把 `false` 放进结果。
- **会返回值的内部闭包。** 如果在 Lodash 内部写 `baseEach(c, (v) => (result[++i] = f(v)))`，`map` 就会在结果为 `false` 时停止。包装 `baseEach` 的闭包必须是块语句体，除非它就是要发信号。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/.internal/arrayEach.ts</code>（修改）</summary>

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

`forEach` 的数组路径。

</details>

<details>
<summary><code>lodash/src/.internal/createBaseEach.ts</code>（修改）</summary>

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

array-like 路径，两个方向都适用。

</details>

<details>
<summary><code>lodash/src/.internal/createBaseFor.ts</code>（修改）</summary>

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

对象路径。`baseEach` 经由 `baseForOwn` 走到这里。

</details>

<details>
<summary><code>lodash/test/earlyExit.test.ts</code>（新建）</summary>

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

第一个和第四个测试在这一项之前会失败：没有这些判断，每个元素都会被访问。最后一个测试在这一项前后都通过，它守护的是 `base*` 闭包的块语句体。

</details>

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  29 passed (29)` 和 `Tests  122 passed (122)`；typecheck 退出码为 0。`earlyExit.test.ts` 里的公开函数测试在 Lodash 4.17.21 上结果相同。

### 学习要点

- `forEach` 的 iteratee 恰好返回 `false` 时循环停止；其他任何值，包括 `undefined`、`0` 和 `""`，都会继续。严格的 `=== false` 判断保证无意中返回了点什么的回调不会停止循环。
- 原生 `Array.prototype.forEach` 除了抛异常无法停止；带 `break` 的 `for...of`，或者 `some`/`every`/`find`，才是原生的提前结束方式。
- Lodash 只在最内层的循环（`arrayEach`、`createBaseEach`、`createBaseFor`）里放这个判断，所以建立在它们之上的每个函数，包括 `forOwn` 和反向遍历，都自动获得提前结束的能力。
- `map`、`filter` 和 `reduce` 从不停止，因为它们的数组循环没有这个判断，而它们传给 `baseEach` 的闭包是返回 `undefined` 的块语句体。
- 同一个 `return false` 通道也是内部工具：`baseSome` 返回 `!result`、`baseEvery` 返回 `result`，在得到答案时让 `baseEach` 停下来。
- 表达式体的箭头函数会返回它的值，所以 `x => (flag = test(x))` 可能无意中停止 `forEach`。返回值不是用作信号时，用块语句体。
