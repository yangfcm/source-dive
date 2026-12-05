# 第 1 章 第一批函数和分层设计

这一章先写出 Lodash 的前三个函数：`chunk`、`compact` 和 `slice`。然后一项一项地把它们改造成 Lodash 后面所有函数都遵循的结构：公开函数负责检查和转换参数，内部的 `base*` 函数负责真正的算法，`toInteger` 这一组函数负责转换，`guard` 参数让函数可以直接传给 `map`。本章参照 `lodash.js`（4.17.21）里的 `chunk`、`compact`、`slice`、`baseSlice`、`toNumber`、`toFinite`、`toInteger` 和 `isIterateeCall`。每一项结束时都是一个能运行、测试能通过的版本，后一项在前一项的基础上继续改。

## 1.1 `chunk`、`compact`、`slice`

### 目标与需求

作为 Lodash 的使用者，我想用 `chunk` 把列表分组，用 `compact` 去掉 falsey 值，用 `slice` 复制列表的一部分，这样日常的列表处理一次调用就能完成。这三个函数都要接受任何 array-like 的值，遇到 `null` 或 `undefined` 时返回 `[]`，而不是抛错。

验收用例：

1. `chunk(['a', 'b', 'c', 'd'], 2)` → `[['a', 'b'], ['c', 'd']]`；`chunk(['a', 'b', 'c', 'd'], 3)` → `[['a', 'b', 'c'], ['d']]`。
2. `chunk([1, 2, 3])` → `[[1], [2], [3]]`（size 默认为 1）；size 为 `0` 或 `-1` → `[]`；size 为 `2.9` 时按 `2` 处理。
3. `compact([0, 1, false, 2, '', 3])` → `[1, 2, 3]`；`null`、`undefined`、`NaN`、`-0` 和 `0n` 也会被去掉。
4. `slice([1, 2, 3, 4], 1, 3)` → `[2, 3]`；`slice([1, 2, 3, 4], -2)` → `[3, 4]`；超出数组范围的位置会被截到边界上。
5. `slice([1, , 3])` 返回的数组里，下标 `1` 是存在的（dense array），这一点和 `[1, , 3].slice()` 不同。
6. 字符串和 `{ length, 0: …, 1: … }` 这样的对象都可以作为输入：`chunk('abcde', 2)` → `[['a', 'b'], ['c', 'd'], ['e']]`。
7. 输入为 `null` 和 `undefined` 时，三个函数都返回 `[]`。

### 需求理解与分析

**这几个函数对使用者意味着什么。**

下面例子是这些函数在现实中的使用场景：

```js
chunk(users, 10); // pages of 10 for a table
compact([a, b && c, d]); // drop the parts that weren't set
slice(arguments, 1); // the rest of the arguments, as a real array
```

最后一行正是这些函数当初重要的原因。ES2015 之前没有剩余参数（rest parameter），也没有 `Array.from`，而 `arguments` 不是数组。当时的惯用写法是 `Array.prototype.slice.call(arguments, 1)`，Lodash 的 `slice` 给了它一个名字。

**array-like 的值。** 这三个函数接受的都是 array-like 的值：只要有一个数字类型的 `length`，并且在下标 `0` 到 `length - 1` 上有元素就行。字符串是 array-like，`arguments`、DOM 的 `NodeList` 和 typed array 也是：

```js
const arrayLike = { length: 2, 0: "a", 1: "b" };
arrayLike[1]; // "b"
"abc"[1]; // "b": a string is array-like too
```

这些函数对输入只做两件事：读 `array.length` 和 `array[i]`。所以它们天然支持所有 array-like 的值：它们从不在输入上调用 `push`、`slice` 这类数组方法。

**truthy 和 falsey。** `compact` 在 `if (value)` 为真时保留这个值。JavaScript 里正好有 8 个 falsey 值：`false`、`0`、`-0`、`0n`、`""`、`null`、`undefined` 和 `NaN`。其他值都是 truthy，包括 `"0"`、`[]` 和 `{}`：

```js
compact(["0", [], {}, 0]); // ["0", [], {}]
```

**dense array 和 sparse array。** 数组可以有空位：`[1, , 3]` 的 `length` 是 3，但下标 1 上没有元素。`1 in arr` 是 `false`，这和一个值为 `undefined` 的元素不一样。原生的 `Array.prototype.slice` 会保留空位，Lodash 的 `slice` 不会：它读取 `array[1]`（得到 `undefined`），再把这个值写进结果，所以结果是 dense 的。Lodash 的文档明确写了这一点："This method is used instead of `Array#slice` to ensure dense arrays are returned." `forEach` 和 `map` 会跳过空位，`for` 循环不会；所以一个 dense array 不管后面的代码用什么方式遍历，行为都一样。

**原项目怎么实现。** `lodash.js` 里的 `compact`：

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

- `array == null` 对 `null` 和 `undefined` 都为 `true`（对其他值都为 `false`），一次比较就同时处理了两种情况。长度变成 `0`，循环一次也不执行，结果就是 `[]`。Lodash 从不因为输入缺失而抛错。
- 循环写成 `index = -1` 加上 `while (++index < length)`。几乎每个 Lodash 函数都是这个形状。我的理解是，它来自这种写法在某些引擎里比 `for` 明显更快的年代；源码里没有说明原因。
- 用 `result[resIndex++] = value`，而不是 `result.push(value)`：一次普通的赋值，计数器由 Lodash 自己维护。

`chunk`（这里只保留这一项涉及的部分，完整版本在 1.4）：

```js
var index = 0,
  resIndex = 0,
  result = Array(nativeCeil(length / size));

while (index < length) {
  result[resIndex++] = baseSlice(array, index, (index += size));
}
```

`chunk` 事先就知道会有多少组，即 `Math.ceil(length / size)`，所以它用 `Array(n)` 一次分配好整个结果数组再往里填，而不是让数组逐步变长。`compact` 事先不知道结果有多大，所以从 `[]` 开始。

**边界情况。**

- size 不是整数：`chunk([1, 2, 3, 4, 5], 2.9)` 使用 size `2`。Lodash 向零截断。
- size 小于 1，包括截断之后小于 1 的情况（`0.5`）：没有合理的分组方式，结果是 `[]`。
- `slice` 的位置：负数从末尾开始数（`-1` 是最后一个元素）。起点在开头之前时截到 `0`，终点在末尾之后时截到 `length`，起点在终点之后时结果是 `[]`。
- `slice` 不传 `end` 表示“到末尾”，显式传入 `undefined` 也是同样的意思；但传 `null` 作为 `end` 会被转换成 `0`。所以代码检查的是 `end === undefined`，而不是 `end == null`。`start` 用的是 `start == null`，所以 `null` 和 `undefined` 都表示 `0`。

**不在本节范围内的。** 目前 size 和位置用一个简单的 `Math.trunc(x) || 0` 来转换，1.3 会把它换成 `toInteger`。把 `chunk` 作为 `map` 的回调使用是 1.4 的内容。这一项里 `chunk` 调用的是公开的 `slice`；1.2 会讲原项目为什么调用 `baseSlice`。

**和当前代码的关系。** `src/index.ts` 目前只导出 `VERSION`。这一项新增三个文件并导出它们。

### 设计与实现

**设计决定。**

- **参数类型是 `ArrayLike<T> | null | undefined`。** TypeScript 内置的 `ArrayLike<T>` 正好就是“一个 `length` 加上数字下标”。在参数类型里加上 `null | undefined`，等于把“输入缺失时不抛错”这条规则写进了函数签名。
- **总是返回新数组。** 即使是不带位置参数的 `slice(array)`，返回的也是一份副本。调用者修改结果不会影响输入。
- **`compact` 的输入类型是 `ArrayLike<T | Falsey>`，返回 `T[]`。** `Falsey` 列出了 TypeScript 能表示的 falsey 类型（`null`、`undefined`、`false`、`""`、`0`、`0n`；`NaN` 没有对应的类型）。TypeScript 检查 `if (value)` 时，会在为真的分支里把这些类型从 `value` 的类型中去掉，所以 `compact([1, null, 2])` 的类型就是 `number[]`，不需要任何类型断言。
- **`chunk` 对每一组都调用 `slice`。** 这是最直接的写法，结果也是对的。但它做了不必要的工作，1.2 会说明是哪些工作、为什么不必要。

**备选方案。**

- **包装原生方法。** `slice` 可以写成 `Array.prototype.slice.call(array, start, end)`，`compact` 可以写成 `Array.prototype.filter.call(array, Boolean)`，两者都更短。但原生的 `slice` 会保留空位，而 Lodash 版本存在的意义就是返回 dense array。`filter` 也会跳过空位，这对 `compact` 来说碰巧没有问题。Lodash 还是都自己写循环。我的理解是为了可控和一致：不管输入是什么，每个函数都只读一次 `length`，用同样的方式遍历下标。
- **`for...of` 或 `Array.from`。** 两者都依赖迭代器协议（iterator protocol），而 `{ length: 2, 0: 'a', 1: 'b' }` 这样的普通对象没有实现它。下标循环对所有 array-like 都有效。

**和原项目不同的地方。**

- 在开头写 `if (array == null) return []`，而不是 `length = array == null ? 0 : array.length`。行为完全一样，但 TypeScript 推断不出“`length` 为 `0` 时就不会读取 `array`”。提前返回让 TypeScript 能把 `array` 的类型收窄为非空。
- 暂时用 `Math.trunc(x) || 0` 代替 `toInteger`。`|| 0` 把 `NaN` 变成 `0`。

**注意事项**

- **在调用里写 `index += size`。** `baseSlice(array, index, (index += size))`（这一项里是 `slice(...)`）依赖 JavaScript 从左到右求值参数：第二个参数是旧的 `index`，第三个参数既算出新的终点，又把 `index` 往前推。写法紧凑而且正确，但调整参数顺序时很容易改坏。
- **`"0"` 和 `[]` 是 truthy。** `compact` 会保留它们。如果你以为 `compact` 会去掉“空”值，那就错了：它去掉的是 falsey 值。
- **在 `slice` 里把 `end === undefined` 写成 `end == null`。** 那样 `slice(arr, 0, null)` 会返回整个数组，而原项目返回 `[]`。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/compact.ts</code>（新建）</summary>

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
<summary><code>lodash/src/slice.ts</code>（新建）</summary>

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

中间那段负责确定位置。负数的 `start` 从末尾开始数，如果超出了开头（`-start > length`）就截到 `0`。`end` 截到 `length`，负数的 `end` 从末尾开始数。然后 `length` 被复用为结果的长度，`start > end` 时为 `0`。

`>>> 0` 是无符号右移 0 位。它把一个数转换成 32 位无符号整数，和数组下标的范围一样，任何奇怪的值（`NaN`、负数）都会变成合法的数字。经过上面的截断之后，这些值其实已经合法了；这次移位是一个很便宜的保证：`Array(length)` 拿到的一定是合法长度，循环里的偏移量一定是整数。

</details>

<details>
<summary><code>lodash/src/chunk.ts</code>（新建）</summary>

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

`size` 的 `if` / `else` 现在看起来有点啰嗦；1.4 只会改它的条件。`Math.max(…, 0)` 把负数 size 变成 `0`，接着 `size < 1` 的检查返回 `[]`。

</details>

<details>
<summary><code>lodash/src/index.ts</code>（修改）</summary>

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
<summary><code>lodash/test/compact.test.ts</code>（新建）</summary>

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
<summary><code>lodash/test/slice.test.ts</code>（新建）</summary>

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

dense array 的测试两边都检查了：我们的 `slice` 填上了下标 1，原生的 `slice` 保留了空位。如果第二个断言哪天不成立了，这个测试就等于什么都没测。

</details>

<details>
<summary><code>lodash/test/chunk.test.ts</code>（新建）</summary>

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

运行：

```sh
cd lodash
npm test
npm run typecheck
```

预期结果：`Test Files  4 passed (4)` 和 `Tests  21 passed (21)`；typecheck 没有输出，退出码为 0。

## 1.2 Lodash 的分层：公开函数负责参数检查和类型转换，`base*` 内部函数负责真正的算法

### 目标与需求

作为 Lodash 的维护者，我想把切片算法放进一个信任参数的内部函数 `baseSlice`，公开的 `slice` 只负责检查和转换参数，这样其他函数可以复用这个算法，而不用为它们不需要的检查付出代价。

验收用例：

1. 1.1 的所有测试不做任何修改，仍然全部通过。这一项是重构：使用者能看到的行为都不变。
2. `baseSlice([1, 2, 3, 4], 1, 3)` → `[2, 3]`。
3. `baseSlice` 仍然会处理负数位置，并截断超出范围的位置：`baseSlice([1, 2, 3, 4], -2, 4)` → `[3, 4]`，`baseSlice([1, 2, 3], 0, 10)` → `[1, 2, 3]`，`baseSlice([1, 2, 3], 2, 1)` → `[]`。
4. `chunk` 调用的是 `baseSlice`，而不是公开的 `slice`。

### 需求理解与分析

**分层对使用者调用函数没有任何影响** 使用者调用 `slice` 和 `chunk` 的方式和以前完全一样。分层是为写 Lodash 的人准备的。看看 1.1 的 `chunk` 每生成一组时做了什么：它调用公开的 `slice`，而 `slice` 会再检查一次 `null`、再读一次 `length`、再转换一次 `start` 和 `end`。这些 `chunk` 在开头都已经做过了。如果有 1000 组，就有 999 轮不可能失败的检查。

**两类函数。** `lodash.js` 里几百个函数都遵循同一个模式：

- **公开函数**（`slice`、`chunk`、`map` 等）是 Lodash 暴露给外部供调用的。它的参数可能是任何东西：`null`、字符串、`NaN`、`map` 传进来的下标。它的工作是检查参数、填上默认值，并把参数转换成算法需要的确切形式。
- **内部 `base*` 函数**（`baseSlice`、`baseMap`、`baseIteratee` 等）不对外导出。它假设输入已经是那个确切的形式，只负责算法。

这和“在系统边界校验输入，在内部信任输入”是同一个思路。在有类型的语言里，这条线往往由类型系统来划；在 2012 年前后的 JavaScript 里，由命名约定来划。

**原项目的 `slice` 和 `baseSlice`。** `lodash.js` 里公开的 `slice`：

```js
function slice(array, start, end) {
  var length = array == null ? 0 : array.length;
  if (!length) {
    return [];
  }
  if (end && typeof end != "number" && isIterateeCall(array, start, end)) {
    start = 0;
    end = length;
  } else {
    start = start == null ? 0 : toInteger(start);
    end = end === undefined ? length : toInteger(end);
  }
  return baseSlice(array, start, end);
}
```

先忽略 `isIterateeCall` 那个分支（那是 1.4 的内容）。剩下的全部是检查和转换：`null` 输入、`start` 和 `end` 的默认值，以及 `toInteger`（1.3 的内容）。然后它把工作交给 `baseSlice`：

```js
function baseSlice(array, start, end) {
  var index = -1,
    length = array.length;

  if (start < 0) {
    start = -start > length ? 0 : length + start;
  }
  end = end > length ? length : end;
  if (end < 0) {
    end += length;
  }
  length = start > end ? 0 : (end - start) >>> 0;
  start >>>= 0;

  var result = Array(length);
  while (++index < length) {
    result[index] = array[index + start];
  }
  return result;
}
```

`baseSlice` 不检查 `array == null`，不转换任何东西，也没有默认值。它假设 `array` 是真正的 array-like，`start` 和 `end` 是整数。它仍然处理负数位置和截断，因为这是“切片”本身的含义，而不是参数检查的一部分。原项目里的 `chunk` 调用的也是 `baseSlice`，而不是 `slice`。

**两者的分界线在哪里。** 一个好用的判断方法：如果调用者是另一个已经做好准备工作的 Lodash 函数，这段代码还有必要吗？检查 `null` 是多余的，所以它属于公开函数。把 `-2` 变成 `length - 2` 仍然需要，所以它属于 `baseSlice`。

**边界情况。** 因为 `baseSlice` 信任它的输入，错误地调用它就是调用者的 bug：`baseSlice(null, 0, 1)` 会抛出 `TypeError`。之所以可以接受，只是因为 `baseSlice` 从不对外导出。任何调用它的 Lodash 函数都必须先完成转换。

**不在本节范围内的。** `slice` 和 `chunk` 仍然用 `Math.trunc(x) || 0` 转换，1.3 会替换它。其他 `base*` 函数会随着对应的公开函数出现：第 3 章的 `baseEach`、第 6 章的 `baseIsEqual`、第 8 章的 `baseClone`。

**和当前代码的关系。** 1.1 之后，`slice` 包含了整个算法，`chunk` 调用 `slice`。这一项把算法移到 `src/.internal/baseSlice.ts`，再让两个函数都改为调用它。

### 设计与实现

**设计决定。**

- **`src/.internal/` 存放内部函数。** 这里的文件会被 `src/` 里的文件导入，但不会从 `src/index.ts` 重新导出，所以不属于公开 API。目录名以点开头，沿用 Lodash 主分支的做法，那里的内部函数都放在 `.internal/` 里。
- **`baseSlice` 接受非空的 `ArrayLike<T>` 和 `number`。** 类型签名写明了它信任什么：没有 `null`，也没有可选参数。原项目靠约定维持的一部分契约，现在由 TypeScript 来保证：用一个可能为空的值调用 `baseSlice(maybeNull, …)` 会报类型错误。
- **`baseSlice` 也单独测试。** 它是内部函数，但算法就在它里面，所以给它一个单独的测试文件。公开函数的行为仍然由 1.1 的测试覆盖。

**备选方案。**

- **用一个函数加一个“跳过检查”的参数**，比如 `slice(array, start, end, trusted)`。这样一个签名里就有了两份契约，每个公开调用者都会看到一个永远不能用的参数。Lodash 的拆分让每份契约各有自己的函数。
- **把算法直接写进 `chunk`。** 这样截断逻辑就有了两份，时间长了两份会不一致。`base*` 函数就是那唯一的一份。

**和原项目不同的地方。** 只有上面提到的类型部分。

**注意事项**

- **“为了保险”在 `base*` 函数里加检查。** 那里多余的检查会让每个内部调用者都付出代价，分层就失去了意义。如果 `base*` 函数需要某个保证，应该由公开函数来建立。
- **因为负数处理“看起来像检查”，就把它移出 `baseSlice`。** 负数位置是算法的一部分；`chunk` 这样的调用者不会产生负数，但其他调用者（公开的 `slice`）会把它原样传进来。
- **不小心导出了内部函数。** 加进 `src/index.ts` 的东西都会成为公开 API，`.internal/` 里的文件不要放进去。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/.internal/baseSlice.ts</code>（新建）</summary>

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

这就是 1.1 的 `slice` 的中间和结尾部分，原样搬了过来。

</details>

<details>
<summary><code>lodash/src/slice.ts</code>（修改）</summary>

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

`slice` 里剩下的正好是公开函数的职责：`null` 检查、默认值和类型转换。`length` 改成了 `const`，因为 `slice` 不再复用它。

</details>

<details>
<summary><code>lodash/src/chunk.ts</code>（修改）</summary>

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

`chunk` 已经检查过 `array` 和 `size`，而 `index` 和 `index + size` 一定是非负整数，所以满足 `baseSlice` 的契约。这就是验收用例 4。

</details>

<details>
<summary><code>lodash/test/baseSlice.test.ts</code>（新建）</summary>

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

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  5 passed (5)` 和 `Tests  23 passed (23)`：1.1 的 21 个测试原样通过，加上 2 个新测试。typecheck 退出码为 0。

## 1.3 类型转换：`toInteger` / `toFinite` / `toNumber`

### 目标与需求

作为一个在普通 JavaScript 里调用 Lodash 的使用者，我希望作为 size 或位置传进去的任何值，都会被转换成一个合理的整数，这样传错了一个字符串、symbol 或者 `Infinity`，得到的是可预期的结果，而不是一个异常。

验收用例：

1. `toNumber(3.2)` → `3.2`；`toNumber('3.2')` → `3.2`；`toNumber(' 12\n')` → `12`；`toNumber('0b101')` → `5`；`toNumber('0o17')` → `15`；`toNumber('-0x1f')` → `NaN`。
2. `toNumber(Symbol())` 和 `toNumber(Object(Symbol()))` → `NaN`，不抛错。
3. `toNumber({ valueOf: () => 42 })` → `42`；`toNumber([])` → `0`；`toNumber(null)` → `0`；`toNumber(undefined)` → `NaN`。
4. `toFinite(Infinity)` → `1.7976931348623157e308`；`toFinite(-Infinity)` → `-1.7976931348623157e308`；`toFinite(NaN)` → `0`；`toFinite(-0)` → `-0`。
5. `toInteger(3.2)` → `3`；`toInteger(-3.7)` → `-3`；`toInteger('3.2')` → `3`；`toInteger(Number.MIN_VALUE)` → `0`；`toInteger(NaN)` → `0`。
6. `slice([1, 2, 3], Symbol())` → `[1, 2, 3]`，`chunk([1, 2, 3], Symbol())` → `[]`。用 1.2 的 `Math.trunc`，两者都会抛出 `TypeError: Cannot convert a Symbol value to a number`。
7. `toNumber(10n)` 抛出 `TypeError`，和原项目一样。这个用例记录了一个已知的缺口。

### 需求理解与分析

**这对使用者意味着什么。** TypeScript 的调用者只能给 `slice` 和 `chunk` 传数字。但 Lodash 大多数时候是在 JavaScript 里被调用的，第二个参数可能是任何东西：从 URL 读出来的字符串、缺失选项带来的 `undefined`、误传的 symbol。Lodash 的契约是：公开函数遇到奇怪的输入不抛错，而是转换它，而且所有地方的转换方式都一样：

```js
_.chunk([1, 2, 3, 4], "2"); // [[1, 2], [3, 4]]
_.slice([1, 2, 3], Symbol()); // [1, 2, 3]
```

**三个函数，三种保证。** 每个函数都建立在前一个之上，并且进一步收窄结果：

- `toNumber(value)` → 某个数字，可能是 `NaN` 或 `±Infinity`。
- `toFinite(value)` → 一个有限的数字：`NaN` 变成 `0`，`±Infinity` 变成 `±Number.MAX_VALUE`。
- `toInteger(value)` → 一个没有小数部分的有限数字，向零截断。

需要下标的函数使用 `toInteger`，就可以确定结果能安全地参与运算。

**JavaScript 怎么把值转换成数字。** `+x` 运算符和 `Number(x)` 执行的都是规范里的 ToNumber 操作：

```js
+"3.2"; // 3.2
+" 12\n"; // 12: surrounding whitespace is ignored
+""; // 0
+"abc"; // NaN
+null; // 0
+undefined; // NaN
+true; // 1
+[]; // 0: [] → "" → 0
+{
  valueOf() {
    return 42;
  },
}; // 42
+Symbol(); // TypeError: Cannot convert a Symbol value to a number
+10n; // TypeError: Cannot convert a BigInt value to a number
```

对于对象，ToNumber 先把对象转换成原始值：通常调用 `valueOf()`，如果 `valueOf` 返回的还是对象，就调用 `toString()`。数组走的是 `toString`，所以 `[]` 先变成 `""`，再变成 `0`。

**截断和 `%`。** `x % 1` 是 `x` 的小数部分，符号和 `x` 相同：`3.2 % 1` 约等于 `0.2`，`-3.7 % 1` 约等于 `-0.7`。所以 `x - (x % 1)` 就是向零截断：`3`、`-3`。这正是 `Math.trunc` 做的事，但 `Math.trunc` 直到 ES2015 才出现。

**原项目的三个函数。** `lodash.js`（4.17.21）里的 `toNumber`：

```js
function toNumber(value) {
  if (typeof value == "number") {
    return value;
  }
  if (isSymbol(value)) {
    return NAN;
  }
  if (isObject(value)) {
    var other = typeof value.valueOf == "function" ? value.valueOf() : value;
    value = isObject(other) ? other + "" : other;
  }
  if (typeof value != "string") {
    return value === 0 ? value : +value;
  }
  value = baseTrim(value);
  var isBinary = reIsBinary.test(value);
  return isBinary || reIsOctal.test(value)
    ? freeParseInt(value.slice(2), isBinary ? 2 : 8)
    : reIsBadHex.test(value)
      ? NAN
      : +value;
}
```

逐行看：

- 数字直接返回：这是最常见情况的快速路径。
- symbol，包括 `Symbol()` 和包装过的 `Object(Symbol())`，都返回 `NaN`。正是这一行让 Lodash 在 `+value` 会抛错的地方不抛错。
- 对象用 `valueOf()` 解包。如果得到的还是对象，就用 `other + ''` 把它变成字符串（`[1, 2]` 变成 `"1,2"`），交给后面处理字符串的路径。
- `null`、`undefined`、布尔值这些非字符串的值，交给原生的 `+value`。
- 字符串先去掉首尾空白，再和三个正则表达式比较：`reIsBinary = /^0b[01]+$/i`、`reIsOctal = /^0o[0-7]+$/i` 和 `reIsBadHex = /^[-+]0x[0-9a-f]+$/i`。二进制和八进制字符串用 `parseInt` 解析；`"-0x1f"` 这样带符号的十六进制字符串返回 `NaN`；其他的都交给 `+value`。源码注释把后一种叫作“bad signed hexadecimal string values”。现代引擎里 `+"-0x1f"` 本来就是 `NaN`（而 `+"0x1f"` 是 `31`）；我的理解是，这个正则是为那些把它解析成 `-31` 的旧引擎准备的。

现代引擎里 `+"0b101"` 已经能得到 `5`，为什么还要手动解析？因为二进制和八进制的字符串语法是 ES2015 才加入的，而 Lodash 4 要支持 ES5 引擎，在那里 `+"0b101"` 是 `NaN`。这几个正则让所有引擎的结果一致。在今天的引擎里，`toNumber` 和 `+value` 基本一样，只是遇到 symbol 时不抛错。这才是至今仍然有用的部分。

**`baseTrim` 和一个安全修复。** 4.17.21 之前，这一行是 `value = value.replace(reTrim, '')`，其中 `reTrim = /^\s+|\s+$/g`。`\s+$` 这一半有性能问题：遇到一长串空格后面跟着一个非空格字符时，正则引擎会尝试每一个起点和每一种长度，耗时和字符串长度的平方成正比。一个精心构造的字符串就能让服务器卡住好几秒。这就是 ReDoS（regular expression denial of service，正则表达式拒绝服务），编号 CVE-2020-28500。4.17.21 用 `baseTrim` 替换了这个正则来修复它，`baseTrim` 用一个简单的循环找到文本的结尾。我们用原生的 `String.prototype.trim`，它去掉的空白字符和 `\s` 是同一组，也没有这个问题。

`toFinite`：

```js
function toFinite(value) {
  if (!value) {
    return value === 0 ? value : 0;
  }
  value = toNumber(value);
  if (value === INFINITY || value === -INFINITY) {
    var sign = value < 0 ? -1 : 1;
    return sign * MAX_INTEGER;
  }
  return value === value ? value : 0;
}
```

- `!value` 一次就捕获了所有 falsey 值。`0` 和 `-0` 原样返回（`-0 === 0` 为 `true`），所以 `-0` 被保留下来；`NaN`、`null`、`""` 等其他值都变成 `0`。
- `±Infinity` 变成 `±MAX_INTEGER`，即 `1.7976931348623157e+308`，和 `Number.MAX_VALUE` 是同一个值。结果仍然是“最大可能的”数字，但它是有限的，所以后面的运算比如 `x % 1` 能正常进行（`Infinity % 1` 是 `NaN`）。
- `value === value` 只有在 `NaN` 时才为 `false`。这是 `Number.isNaN` 出现之前判断 NaN 的经典写法。

`toInteger`：

```js
function toInteger(value) {
  var result = toFinite(value),
    remainder = result % 1;

  return result === result ? (remainder ? result - remainder : result) : 0;
}
```

用减去余数的方式截断。`toFinite` 从不返回 `NaN`，所以 `result === result` 这个检查不可能失败。我的理解是这是防御性的写法：即使 `toFinite` 以后改了，`toInteger` 仍然正确。

**边界情况。**

- 三个函数都会保留 `-0`，所以 `toInteger(-0)` 是 `-0`。
- `Number.MIN_VALUE`（`5e-324`，最小的正数）是有限的，截断后是 `0`。
- **BigInt。** `toNumber(10n)` 会走到 `+value`，而 `+10n` 会抛错。Lodash 4 实际上早于 BigInt 的普及，从来没有处理过它。我们保留这个行为，并用一个测试记录下来，而不是悄悄地“修好”它；知道原项目有这个缺口是有价值的。

**不在本节范围内的。** `toNumber` 需要 `isObject` 和 `isSymbol`，所以这里先写了最小的内部版本。第 2 章会实现真正的类型判断，包括我们这个简单的 `isSymbol` 忽略掉的 `Symbol.toStringTag` 陷阱。`toLength`、`toSafeInteger` 和 `toString` 遵循同样的模式，等到有函数需要时再写。

**和当前代码的关系。** 1.2 之后，`slice` 和 `chunk` 用 `Math.trunc(x) || 0` 转换。它能处理数字、数字字符串和 `NaN`，但遇到 symbol 会抛错，会保留 `Infinity`，而对 `"0b101"` 这样的字符串依赖引擎的实现。这一项在两个函数里都把它换成 `toInteger`。

### 设计与实现

**设计决定。**

- **`toNumber`、`toFinite` 和 `toInteger` 是公开函数。** 和 Lodash 一样，它们从 `src/index.ts` 导出，因为使用者也会直接调用它们。
- **参数类型是 `unknown`，返回 `number`。** `unknown` 是最诚实的输入类型：这几个函数存在的意义就是输入可能是任何东西。TypeScript 会强制每一步在使用值之前先检查类型，这和原项目里的 `typeof` 检查一一对应。
- **`isObject` 和 `isSymbol` 暂时放在 `src/.internal/`。** 第 2 章会写公开的版本。
- **`isSymbol` 用 `Object.prototype.toString` 识别包装过的 symbol。** `Object(Symbol())` 的 `typeof` 是 `"object"`，只用 `typeof` 会漏掉它；`toString.call(x)` 对它返回 `"[object Symbol]"`。这是一个简化版的 `getTag`（第 2 章）。

**备选方案。**

- **直接用 `Math.trunc(Number(x))`。** 在现代引擎里，对数字和字符串来说它和 `toInteger` 的结果一样。但它遇到 symbol 会抛错，而且会返回 `±Infinity` 和 `NaN`，每个调用者都得自己再处理一遍。一个保证“返回有限整数”的函数，把这些处理从所有调用者那里拿掉了。
- **遇到非法输入就抛错。** 很多库是这样做的，在 TypeScript 代码里这样做可能还更好。Lodash 选择了宽容：它的文档写明每种转换的返回值，函数遇到奇怪的输入从不抛错。我们沿用原项目的做法，因为目的是学习它的设计。

**和原项目不同的地方。**

- 用 `value.trim()` 代替 `baseTrim`，原因上面已经说过。
- 用 `const string = value.trim()`，而不是重新给 `value` 赋值。给一个 `unknown` 变量重新赋值后，TypeScript 会忘掉之前收窄出来的类型，`reIsBinary.test(value)` 就无法通过编译。新建一个 `const` 可以保住 `string` 类型。
- 用 `+(value as number)` 代替 `+value`。TypeScript 不允许对 `unknown` 做算术运算。类型断言是在告诉 TypeScript“相信我”，而 BigInt 正好是这份信任出错的情况：断言并不改变行为，只是让 TypeScript 不再指出这个问题。
- `MAX_INTEGER` 这类常量放在用到它的文件里。在 `lodash.js` 里，它们集中定义在那个大文件的开头。

**注意事项**

- **`Number(x)` 和 `parseInt(x)` 不一样。** `parseInt("12px")` 是 `12`，`Number("12px")` 是 `NaN`；`parseInt("")` 是 `NaN`，`Number("")` 是 `0`。Lodash 用的是 `+value`（ToNumber），只在解析二进制和八进制前缀后面的数字时才用 `parseInt`。
- **`x !== x` 就是 NaN 检查。** 如果它看起来像笔误，这正是要专门提一下的原因。`x === NaN` 永远是 `false`。
- **忘了 `-0` 的存在。** `-0 === 0` 为 `true`，所以大多数代码从来注意不到它。要检查它，用 `Object.is(x, -0)`，或者 Vitest 的 `toBe(-0)`（内部用的是 `Object.is`）。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/.internal/isObject.ts</code>（新建）</summary>

```ts
export function isObject(value: unknown): value is object {
  const type = typeof value;
  return value != null && (type == "object" || type == "function");
}
```

`typeof null` 是 `"object"`，所以要检查 `value != null`。函数也算对象：它们可以有属性，也有 `valueOf`。

</details>

<details>
<summary><code>lodash/src/.internal/isSymbol.ts</code>（新建）</summary>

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
<summary><code>lodash/src/toNumber.ts</code>（新建）</summary>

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
<summary><code>lodash/src/toFinite.ts</code>（新建）</summary>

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
<summary><code>lodash/src/toInteger.ts</code>（新建）</summary>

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
<summary><code>lodash/src/slice.ts</code>（修改）</summary>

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
<summary><code>lodash/src/chunk.ts</code>（修改）</summary>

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

只有转换的部分变了。得益于 1.2 的分层，`baseSlice` 一行都不用改。

</details>

<details>
<summary><code>lodash/src/index.ts</code>（修改）</summary>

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
<summary><code>lodash/test/toNumber.test.ts</code>（新建）</summary>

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
<summary><code>lodash/test/toFinite.test.ts</code>（新建）</summary>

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
<summary><code>lodash/test/toInteger.test.ts</code>（新建）</summary>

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
<summary><code>lodash/test/slice.test.ts</code>（修改）</summary>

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
<summary><code>lodash/test/chunk.test.ts</code>（修改）</summary>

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

`as unknown as number` 是在模拟 JavaScript 调用者：不这样写，TypeScript 根本不会让一个 symbol 传进去。这两个测试在 1.2 的代码上会失败，报 `TypeError: Cannot convert a Symbol value to a number`；在这一项的代码上通过。

</details>

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  8 passed (8)` 和 `Tests  36 passed (36)`；typecheck 退出码为 0。

## 1.4 `guard`参数

### 目标与需求

作为 Lodash 的使用者，我想把 `chunk` 或 `slice` 能够直接传给 `map`，让 `lists.map(chunk)` 和 `lists.map(list => chunk(list))` 得到同样的结果。`map` 用 `(value, index, collection)` 调用它们时，index 不能被当成 size 或者位置。

验收用例：

1. `[[1, 2], [3, 4, 5]].map(chunk)` → `[[[1], [2]], [[3], [4], [5]]]`。没有 guard 时，结果是 `[[], [[3], [4], [5]]]`。
2. `[[1, 2], [3, 4]].map(slice)` → `[[1, 2], [3, 4]]`。没有 guard 时，结果是 `[[], []]`。
3. `chunk([1, 2, 3], 2, {})` → `[[1, 2], [3]]`：如果第三个参数不是正在遍历的集合，就不会让显式传入的 size 失效。

### 需求理解与分析

**问题出在哪里。** `map` 调用回调函数时会传入三个参数：元素、下标和整个集合。如果直接传函数，`lists.map(chunk)`，意味着调用都是 `chunk(list, index, lists)`，像下面的例子：

```js
[
  [1, 2],
  [3, 4, 5],
].map(chunk);
```
相当于：
```js
chunk([1, 2], 0, lists)    //  size 0 → []
chunk([3, 4, 5], 1, lists) //  size 1 → [[3], [4], [5]]
```
在这里，第二个参数`0`和`1`是`map`函数传进来的index，但`chunk` 函数中，这个位置其实是size，所以就会获得意外的结果。

原生方法里有一个同样出名的陷阱：`["1", "2", "3"].map(parseInt)` 得到 `[1, NaN, NaN]`，因为下标变成了 `parseInt` 的进制参数（radix）。

**思路：认出这种调用。** `map` 调用函数时，需要检查三个参数的关系，即：第三个参数是集合，第二个是这个集合的合法下标，而这个下标上的元素正是第一个参数。也就是 `collection[index] === value`。如果成立，就忽略第二个参数。

原项目的 `isIterateeCall` 检查的就是这个：

```js
function isIterateeCall(value, index, object) {
  if (!isObject(object)) {
    return false;
  }
  var type = typeof index;
  if (
    type == "number"
      ? isArrayLike(object) && isIndex(index, object.length)
      : type == "string" && index in object
  ) {
    return eq(object[index], value);
  }
  return false;
}
```

- 第三个参数必须是对象：集合都是对象。
- 数字下标必须是一个 array-like 集合的合法下标。字符串下标（用 `forEach` 遍历对象时会出现）必须是它的一个 key。
- 最后检查 `eq(object[index], value)`：这个位置上的元素必须就是第一个参数。`eq` 是 SameValueZero，和 `===` 一样，只是 `NaN` 等于 `NaN`，所以元素是 `NaN` 时也能匹配。

**`chunk` 和 `slice` 怎么用它。** `lodash.js` 里完整的 `chunk`：

```js
function chunk(array, size, guard) {
  if ((guard ? isIterateeCall(array, size, guard) : size === undefined)) {
    size = 1;
  } else {
    size = nativeMax(toInteger(size), 0);
  }
  ...
```

它的文档注释写明了这个参数：`@param- {Object} [guard] Enables use as an iteratee for methods like _.map.`（`@param-` 表示不出现在公开文档里）。这个条件的意思是：有第三个参数时，只有确认是 iteratee 调用，size 才回到默认值；没有第三个参数时，只有没传 `size`，才回到默认值。两种情况下默认值都是 `1`。

`slice`（1.2 里展示过）没有多余的参数：它的第三个参数 `end`，正好是 `map` 放集合的位置。所以它直接检查 `end`：`end && typeof end != 'number' && isIterateeCall(array, start, end)`。真正的 `end` 是数字（或者没传），所以这个位置上出现一个对象，就暴露了身份。这时 `start = 0`、`end = length`：取整个数组，和 `slice(list)` 的行为一样。

**概念：`eq` 和 SameValueZero。** 除了 `==` 之外，JavaScript 还有三种相等算法：

```js
NaN === NaN; // false: Strict Equality
Object.is(NaN, NaN); // true:  SameValue
Object.is(0, -0); // false: SameValue tells the zeros apart
[NaN].includes(NaN); // true:  SameValueZero, NaN equal, 0 and -0 equal
```

Lodash 的 `eq` 实现的是 SameValueZero，和 `Map`、`Set`、`includes` 用的规则一样：`value === other || (value !== value && other !== other)`。第 6 章的深比较就建立在它之上。

**边界情况。**

- **可能误判，但几乎不会发生。** 手写的 `chunk(lists[1], 1, lists)` 看起来和 iteratee 调用一模一样，不过两种情况下 size 都是 `1`。几乎没有人会故意给 `chunk` 传第三个参数，所以这个方法在实践中是安全的。

- **第三个参数不是集合**（`chunk([1, 2, 3], 2, {})`）：`{}` 不是 array-like，`isIterateeCall` 返回 `false`，显式传入的 size 生效。

**TypeScript 能发现什么，不能发现什么。** 按我们的类型定义，`lists.map(slice)` 是一个编译错误：`map` 会把 `number[][]` 作为 `end` 传进去，而 `end` 的类型是 `number`。运行时 guard 要拦住的这个 bug，TypeScript 已经提前拦住了。但 `lists.map(chunk)` 能通过编译：下标是 `number`，而 `size` 正好接受数字。所以即使在 TypeScript 里，`chunk` 也需要它的 guard。

**不在本节范围内的。** Lodash 自己的 `map` 在第 3 章；原生的 `Array.prototype.map` 调用函数的方式是一样的，所以测试里用的是它。`isArrayLike`、`isLength` 和 `isIndex` 这里只写了 `isIterateeCall` 需要的最小版本。第 2 章会把 `isArrayLike` 和 `isLength` 变成公开函数，第 4 章会让 `isIndex` 支持 `"0"` 这样的字符串 key。

**和当前代码的关系。** 1.3 之后，`chunk` 有两个参数，`slice` 无条件地转换 `end`。这一项给 `chunk` 加上 `guard` 参数，给 `slice` 加上 iteratee 检查，再加上两者都需要的辅助函数。

### 设计与实现

**设计决定。**

- **共用一个 `isIterateeCall`。** Lodash 里很多函数都有 guard（`chunk`、`slice`、`take`、`drop`、`fill`、`range` 等），它们问的都是同一个问题。在一个地方回答它，就只有一份“这看起来像一次 `map` 调用”的定义。
- **`guard?: unknown` 出现在 `chunk` 的类型里。** TypeScript 没有隐藏参数。用 `unknown` 能一眼看出这个参数不是给正常调用用的。Lodash 社区维护的类型定义（`@types/lodash`）在公开签名里省略了它，但我们的实现签名里必须有它。
- **`isIndex` 暂时只接受数字。** `isIterateeCall` 只会用数字下标调用它。第 4 章需要同时接受字符串的完整版本。
- **`eq` 暂时放在 `.internal/`。** 它在 Lodash 里是公开函数；第 6 章会把它提升为公开函数。

**备选方案。**

- **数参数个数。** `arguments.length > 2` 也能抓到手写的三参数调用，`map` 的调用一个也不会漏掉。但它完全区分不了 `map` 的调用和有意传了三个参数的调用，而 `isIterateeCall` 检查的是参数之间真实的关系。
- **让使用者自己包一层函数。** `lists.map(list => chunk(list))` 总是可行的。但 Lodash 支持 point-free 风格（直接传函数，尤其是在 `lodash/fp` 里），所以让直接传函数的写法也能用，是一个设计目标。

**和原项目不同的地方。**

- `typeof index == "number"` 直接写在条件里，而不是先存进一个 `type` 变量。TypeScript 能根据直接写出的 `typeof` 检查收窄 `index` 的类型，但存进变量之后就不行了。
- 取下标之前写了 `index as number | string`：经过那个三元表达式之后，TypeScript 已经不知道走的是哪个分支了，所以要告诉它。
- `isArrayLike` 用的是 `typeof value != "function"`，原项目用的是基于 tag 的 `isFunction`。第 2 章会解释两者的区别。

**注意事项**

- **测试时用了一个碰巧就是集合的参数。** `chunk(arr, 2, arr)` 不是 iteratee 调用：`arr[2]` 不是 `arr`。但 `chunk(lists[0], 0, lists)` 是。guard 的测试失败时，先看清楚三个参数到底是什么。
- **以为 TypeScript 的签名能保护你。** 它只保护 TypeScript 的调用者，而且只防类型不匹配。`chunk` 的例子说明下标能通过类型检查。
- **`slice` 的检查依赖 `end` 为 truthy 且不是数字。** 合法的 `end` 为 `0` 时是 falsy，会跳过检查：这没问题，因为 `0` 本来就是数字。修改这个条件时要保持这个顺序：便宜的检查放在调用 `isIterateeCall` 之前。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/.internal/eq.ts</code>（新建）</summary>

```ts
export function eq(value: unknown, other: unknown): boolean {
  return value === other || (value !== value && other !== other);
}
```

比较两个值是否相等，包括两个值都是`NaN`（在JS中 `NaN !== NaN`）。几个注意点：
1. 不能使用函数`isNaN` ,这个函数会试图把参数转换成数字再判断，所以很多值都会返回True，比如 `isNaN("abc") // true`, `isNaN({}) // true` 等等。
2. 函数 `Number.isNaN` 不做类型转换，只有真正的`NaN` 才返回true，能达到函数同样的目的，所以上面的函数也可以写成：`value === other || (Number.isNaN(value) && Number.isNaN(other))`
3. 这里使用了Lodash的官方写法。Lodash这么写是出于兼容性的考虑因为`Number.isNaN`是ES2015才引入的方法，
4. 这个比较正是`includes`、`Map`、`Set`的比较规则。例如：`new Set([0, -0, NaN, NaN, -NaN])` 等价于 `new Set([0, NaN])`
5. 一个简单的比较函数居然能引出这么多知识点。如果不借助AI，单靠个人阅读代码而没有他人的指导，是不可能达到这个深度的。


</details>

<details>
<summary><code>lodash/src/.internal/isLength.ts</code>（新建）</summary>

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

合法的长度是不超过 `Number.MAX_SAFE_INTEGER`（2^53 − 1）的非负整数。超过这个值，相邻的整数就不能全部精确表示，下标也就不再精确了。

注意点：
1. 同样出于兼容性考虑 MAX_SAFE_INTEGER 没有写成 `Number.MAX_SAFE_INTEGER`(ES2015) 或 `2**53-1` (ES2016)。可以写成：`Math.pow(2, 53) - 1`，但涉及到了计算，源代码使用字面量最为简单直接，并避免了运行时计算。


</details>

<details>
<summary><code>lodash/src/.internal/isArrayLike.ts</code>（新建）</summary>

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

函数被排除在外，虽然它们也有数字类型的 `length`（声明的参数个数）：函数不是列表。

注意点：
1. `value != null` 排除了value是 `null` 和 `undefined`。
2. `typeof value != "function"`这一条中，`typeof` 永远返回字符串，所以 `!=` 和 `!==` 结果完全一样。
3. 对于前端工程师，我们被多次教导尽可能使用 `===`而避免使用 `==`，但通过研究Lodash库，可以发现它大量使用了 `==` 和 `!=` ，这既是它的一种风格，同时也带来了收益，即通过尽可能短的代码，使得库的体积更小。

</details>

<details>
<summary><code>lodash/src/.internal/isIndex.ts</code>（新建）</summary>

```ts
export function isIndex(value: number, length: number): boolean {
  return !!length && value > -1 && value % 1 == 0 && value < length;
}
```

</details>

<details>
<summary><code>lodash/src/.internal/isIterateeCall.ts</code>（新建）</summary>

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
<summary><code>lodash/src/slice.ts</code>（修改）</summary>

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
<summary><code>lodash/src/chunk.ts</code>（修改）</summary>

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

这就是 1.1 给 `size` 写 `if` / `else` 的原因：现在只需要改它的条件。

</details>

<details>
<summary><code>lodash/test/slice.test.ts</code>（修改）</summary>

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

`lists.map(slice)` 无法通过编译（见「需求理解与分析」一节），所以测试把 `slice` 断言成 `map` 调用它时的形状，模拟 JavaScript 调用者的用法。

</details>

<details>
<summary><code>lodash/test/chunk.test.ts</code>（修改）</summary>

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

这里不需要类型断言：`lists.map(chunk)` 能通过编译，这正是运行时 guard 重要的原因。

</details>

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  8 passed (8)` 和 `Tests  39 passed (39)`；typecheck 退出码为 0。在 1.3 的代码上，两个 `map` 测试会失败，得到的结果就是验收用例里写的那样。
