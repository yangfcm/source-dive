# 第 2 章 类型判断

这一章写出后面每一章都要依赖的类型判断。先写 `getTag`：它是 Lodash 回答“这是什么类型的值？”的唯一可靠方式。再讲 `Symbol.toStringTag` 这个让旧办法失效的机制。然后是建立在 `getTag` 上的几组判断：`isObject`、`isObjectLike` 和 `isPlainObject`；`isLength`、`isArrayLike`、`isArguments` 和 `isTypedArray`；以及 `isNil` 和 `isEmpty`。第 1 章放在 `src/.internal/` 里的几个最简版本（`isObject`、`isSymbol`、`isLength`、`isArrayLike`）也会在这一章变成真正的公开函数。本章参照 `lodash.js`（4.17.21）里的 `baseGetTag`、`getRawTag`、`getTag`、`isSymbol`、`isObject`、`isObjectLike`、`isPlainObject`、`isLength`、`isArrayLike`、`isFunction`、`isArguments`、`isTypedArray`、`isPrototype`、`isNil` 和 `isEmpty`。

## 2.1 `getTag`：`Object.prototype.toString` 和 `Symbol.toStringTag` 的坑

### 目标与需求

作为 Lodash 的使用者，我希望每个类型判断都按值的真实类型来分类，这样一个普通对象不能仅仅靠设置 `Symbol.toStringTag` 就冒充数组、symbol 或 `arguments`。Lodash 靠一个内部函数 `getTag` 做到这一点，这一项写出它，并在它之上重写 `isSymbol`。

验收用例：

1. `getTag(null)` → `"[object Null]"`；`getTag(undefined)` → `"[object Undefined]"`。
2. 内置类型的值得到内置的 tag：`[]` → `"[object Array]"`，`new Map()` → `"[object Map]"`，`function* () {}` → `"[object GeneratorFunction]"`，`async () => {}` → `"[object AsyncFunction]"`，`Symbol()` → `"[object Symbol]"`，`new Uint8Array(1)` → `"[object Uint8Array]"`，`arguments` 对象 → `"[object Arguments]"`。
3. 对 `fake = { [Symbol.toStringTag]: "Array" }`，`Object.prototype.toString.call(fake)` → `"[object Array]"`，但 `getTag(fake)` → `"[object Object]"`。调用之后 `fake` 自身的 tag 仍然是 `"Array"`。
4. `getTag(Object.create({ [Symbol.toStringTag]: "Array" }))` → `"[object Object]"`，并且不会留下自有的 tag 属性。
5. `getTag(Object.freeze({ [Symbol.toStringTag]: "Array" }))` → `"[object Array]"`：写不进去的 tag 也就去不掉。这是已知的局限。
6. `isSymbol(Symbol())` 和 `isSymbol(Object(Symbol()))` → `true`；`isSymbol({ [Symbol.toStringTag]: "Symbol" })` → `false`。第 1 章的版本对最后这个返回 `true`。

### 需求理解与分析

**这对使用者意味着什么。** 使用者从不直接调用 `getTag`，它是私有的。但 Lodash 的大部分代码都调用它。每个不能只靠 `typeof` 回答的 `is*` 函数都要问 `getTag`；本路线图后面的大算法也按它的结果分派：`isEqual` 按 tag 比较两个值（第 6 章），`cloneDeep` 按 tag 决定怎么复制一个值（第 8 章）。它就是 Lodash 的类型分派开关：

```js
getTag([1, 2]);        // "[object Array]"
getTag(new Date());    // "[object Date]"
getTag(new Set());     // "[object Set]"
getTag(null);          // "[object Null]"
```

如果 `getTag` 能被骗，上面这些就全都能被骗。

**为什么 `typeof` 和 `instanceof` 不够用。** `typeof` 只有八种结果：`"undefined"`、`"boolean"`、`"number"`、`"bigint"`、`"string"`、`"symbol"`、`"function"` 和 `"object"`。数组、日期、Map、正则、`arguments` 和 `null` 都返回 `"object"`。`instanceof` 沿着原型链查找，所以对来自另一个 realm 的值（iframe、Node 的 `vm` context、worker）会失败，而且改一下原型就能骗过它：

```js
const iframeArray = frames[0].Array.of(1, 2);
iframeArray instanceof Array;     // false: a different Array constructor
const fakeDate = Object.setPrototypeOf({}, Date.prototype);
fakeDate instanceof Date;         // true, but it holds no date
```

**`Object.prototype.toString` 和内部槽（internal slot）。** 从 ES5 起，对一个值调用 `Object.prototype.toString` 会返回 `"[object " + tag + "]"`。在 ES2015 及以后，规范这样算出 `tag`：

1. `undefined` → `"[object Undefined]"`，`null` → `"[object Null]"`。
2. 否则把值转成对象，再根据它的内部槽选出一个 *builtinTag*，用户代码伪造不了这些槽：`Array`（真正的数组）、`Arguments`、`Function`（任何可调用的值）、`Error`、`Boolean`、`Number`、`String`、`Date`、`RegExp`。其他一律是 `Object`。
3. 读取这个值的 `Symbol.toStringTag` 属性。如果它是字符串，就用它代替 builtinTag。

```js
const toString = Object.prototype.toString;
toString.call([]);                          // "[object Array]"   (builtinTag)
toString.call(new Map());                   // "[object Map]"     (Map.prototype[Symbol.toStringTag])
toString.call({ [Symbol.toStringTag]: "Array" });  // "[object Array]"   (a lie)
```

要写成 `toString.call(value)`，是因为很多值重写了 `toString`：`[1, 2].toString()` 是 `"1,2"`。

第 3 步带来两个后果：

- 任何对象都可以声称自己是任何 tag，包括内置的那些。在 ES5 里 tag 来自内部的 `[[Class]]` 属性，不会说谎。Lodash 4 的类型判断就是为那个世界写的。
- 较新的内置类型根本没有 builtinTag。`Map`、`Set`、`Promise`、`Symbol`、typed array、generator 和 async 函数、`Math` 和 `JSON` 的名字全靠 `Symbol.toStringTag`。把 tag 拿掉，`Map` 就只是个 `Object`：

```js
class MyMap extends Map {}
const m = new MyMap();
Object.defineProperty(m, Symbol.toStringTag, { value: undefined });
toString.call(m);   // "[object Object]"
```

所以修复办法不能简单地忽略 `Symbol.toStringTag`。它必须忽略假的 tag，同时保留真的。

**原项目怎么实现。** `lodash.js` 里的 `baseGetTag` 和 `getRawTag`：

```js
function baseGetTag(value) {
  if (value == null) {
    return value === undefined ? undefinedTag : nullTag;
  }
  return (symToStringTag && symToStringTag in Object(value))
    ? getRawTag(value)
    : objectToString(value);
}

function getRawTag(value) {
  var isOwn = hasOwnProperty.call(value, symToStringTag),
      tag = value[symToStringTag];

  try {
    value[symToStringTag] = undefined;
    var unmasked = true;
  } catch (e) {}

  var result = nativeObjectToString.call(value);
  if (unmasked) {
    if (isOwn) {
      value[symToStringTag] = tag;
    } else {
      delete value[symToStringTag];
    }
  }
  return result;
}
```

逐行看：

- `null` 和 `undefined` 直接回答。在 ES3 引擎里 `toString.call(null)` 并不返回 `"[object Null]"`；这两步是 ES5 才加进规范的。我的理解是这个分支让旧引擎的结果保持一致，也省掉了下面的 `Object(value)` 调用。
- `symToStringTag in Object(value)` 检查原型链上是否有 tag。`in` 对原始值会抛错（`"x" in "abc"` 是 `TypeError`），所以先用 `Object(value)` 装箱。`symToStringTag &&` 是为没有 `Symbol` 的引擎准备的。普通对象和数组的原型链上都没有 tag，所以常见情况完全不进 `getRawTag`。
- `getRawTag` 把 tag *遮住*：在它上面写一个值为 `undefined` 的自有属性，调用 `toString`（这时会退回到 builtinTag），然后再恢复原样。它写 `undefined` 而不是删除，是因为 `delete` 只能删除*自有*属性，继承来的 tag 删了之后仍然能在原型上找到。一个自有的 `undefined` 在两种情况下都能把它遮住，而 tag 不是字符串时，`toString` 就用 builtinTag。
- 恢复：如果 tag 原本是自有属性，就把旧值写回去；如果是继承的，就删除刚才写的遮挡属性，让对象回到原来的样子。
- 写入可能失败，而正是这一点让真正的内置类型保持正确。`Map.prototype[Symbol.toStringTag]` 是 `{ value: "Map", writable: false }`，`Symbol.prototype` 和 `Math` 上的也一样。typed array 的 tag 是 `%TypedArray%.prototype` 上一个没有 setter 的 getter。在 strict mode 下，写入只读属性或只有 getter 的属性会抛 `TypeError`，被 `try` 接住。`lodash.js` 不是 strict mode（文件里没有 `"use strict"`），所以在那里写入会静默失败：`unmasked` 是 `true`，但 tag 根本没动，恢复那一步什么也不做。无论哪种情况，`toString` 看到的都还是真正的 tag。tag *去不掉*的对象，恰好就是 tag 为真的内置对象。

这是什么时候加入的？Lodash v4.16.5（2016 年 10 月 30 日）的 changelog 写着：“Made "isType" methods resistant to `toStringTag` spoofing”。我没能确认具体是哪个 commit，但 4.17.21 里做这件事的代码就是 `getRawTag`。

`lodash.js` 里还有一个 `getTag`，它在 `baseGetTag` 外面包了一层旧引擎的兼容处理：

```js
var getTag = baseGetTag;

// Fallback for data views, maps, sets, and weak maps in IE 11 and promises in Node.js < 6.
if ((DataView && getTag(new DataView(new ArrayBuffer(1))) != dataViewTag) ||
    (Map && getTag(new Map) != mapTag) || /* ...Promise, Set, WeakMap... */) {
  getTag = function(value) {
    var result = baseGetTag(value),
        Ctor = result == objectTag ? value.constructor : undefined,
        ctorString = Ctor ? toSource(Ctor) : '';
    // switch (ctorString): map the constructor's source text to the right tag
  };
}
```

IE 11 对 `Map` 返回 `"[object Object]"`，所以 Lodash 改为通过构造函数的源码文本来识别它。这个检测只在库加载时运行一次，只有在需要的引擎里才替换 `getTag`。

**边界情况。**

- **冻结的对象和 getter 形式的 tag 仍然可以说谎。** `Object.freeze({ [Symbol.toStringTag]: "Array" })` 写不进去，所以 `getTag` 返回 `"[object Array]"`。一个带有 `get [Symbol.toStringTag]() { return "Foo"; }` 的 class 也一样：`getTag(new Foo())` 是 `"[object Foo]"`。这是自定义 class 常见而且正当的写法，`getTag` 没法把它和内置类型区分开。遮住 tag 只能尽力而为。
- **`getTag` 会写入它的参数。** 对 tag 可写的对象，它会添加或覆盖一个属性，然后再恢复或删除。setter 会被执行，Proxy 的 `set` 和 `deleteProperty` trap 也会被触发。
- **带 tag 的原始值。** symbol 原始值会进入 `getRawTag`，因为 `Symbol.prototype` 上有 tag。在 strict mode 下给原始值写属性会抛错，被接住，`toString` 返回 `"[object Symbol]"`。

**不在本节范围内的。** 建立在 `getTag` 上的判断在后面几项里写。`isEqual` 的 `equalByTag` 在第 6 章，`cloneDeep` 的 `initCloneByTag` 在第 8 章。`isFunction` 在 2.3 讨论。

**和当前代码的关系。** 第 1 章为了 `toNumber` 在 `src/.internal/` 里写了一个最简的 `isSymbol`。它直接调用 `Object.prototype.toString`，所以会接受 `{ [Symbol.toStringTag]: "Symbol" }`，第 1 章的文档也指出了这一点。这一项加入 `getTag`，用它重写 `isSymbol`，并把 `isSymbol` 移到 `src/` 作为公开函数，和 Lodash 一样。

### 设计与实现

**设计决定。**

- **`getTag` 放在 `src/.internal/getTag.ts`。** 它在 Lodash 里也是私有的：没有 `_.getTag`。
- **只有一个 `getTag`，不分 `baseGetTag` 和 `getTag`。** 我们的目标是 ES2022 引擎，`Map`、`Set`、`DataView` 和 `Promise` 都能报出自己的 tag，IE 11 的兼容代码无事可做。没有兼容层，`baseGetTag` 和 `getTag` 就是同一个函数，我们保留 Lodash 其他地方调用的那个名字。
- **`getRawTag` 是同一个文件里的私有函数。** 没有别的地方用它，所以不导出。
- **返回 `string`，而不是 tag 字面量的联合类型。** tag 是开放的：任何对象都能报出任何字符串，联合类型反而是在说谎。
- **每个文件声明自己用到的 tag**（`const symbolTag = "[object Symbol]"`）。`lodash.js` 在它那一个大文件的开头统一声明所有 tag。我们没有共享文件，局部常量让每个模块能单独读懂。
- **`isSymbol` 移到 `src/isSymbol.ts` 并导出。** 逻辑不变，只换了取 tag 的方式。`toNumber` 的 import 随之修改。

**备选方案。**

- **直接相信 `Object.prototype.toString`。** 这是 Lodash 在 4.16.5 之前的做法，也是很多库现在的做法。更简单，也不会写入参数，但任何对象都能声称自己是 `Array` 或 `Arguments`。
- **品牌检查（brand check）。** 调用一个只对真实类型有效的内置方法，看它会不会抛错：`Map.prototype.has.call(x)`、`ArrayBuffer.isView(x)`，或者 Node 的 `util.types.isMap(x)`。这些方法读取内部槽，所以骗不了，而且跨 realm 也有效。但每个类型都要单独检查，也没有一个可以拿来 `switch` 的字符串，而 `isEqual` 和 `cloneDeep` 需要的正是这个字符串。Lodash 在 Node 提供品牌检查的地方会用它（见 2.3 的 `isTypedArray`），其他地方用 tag。
- **`instanceof`。** 跨 realm 会失效，前面已经演示过。

**和原项目不同的地方。**

- 没有 `symToStringTag &&` 这个保护：我们的目标环境里 `Symbol` 一定存在。
- `let unmasked = false` 声明在 `try` 之前。原项目把 `var unmasked = true` 写在 `try` 里面，靠的是 `var` 提升：如果写入抛错，`unmasked` 被提升了但从未赋值，所以是 `undefined`。
- 使用不带绑定的 `catch {}`（ES2019），加一行注释说明为什么是空的。
- 我们的模块是 ES module，ES module 总是 strict mode，所以写入失败会抛错并被接住。在非 strict 的 `lodash.js` 里则是静默失败。结果相同。
- `value as Record<symbol, unknown>`，让 TypeScript 允许在一个 `unknown` 上读写 symbol 键。

**注意事项**

- **`value.toString()` 不等于 `Object.prototype.toString.call(value)`。** 数组、日期、错误对象和很多 class 都重写了 `toString`。
- **`getTag` 不是只读的。** 它会写入属性，有时还会删除属性。删除属性可能让 V8 把对象切换到较慢的“dictionary mode”（这是推断：如果要在热循环里对带继承 tag 的对象调用它，值得知道这一点）。
- **只用自有属性测试伪造的 tag。** 自有的、继承的、冻结的和 getter 形式的 tag 在 `getRawTag` 里走的路径都不同。测试覆盖了前三种。
- **以为 tag 检查就足够了。** class 上的 getter tag 仍然可以说自己是 `"Arguments"`。在重要的地方，Lodash 会加别的检查，比如 2.2 里 `isPlainObject` 的原型检查。

### 代码

应用代码之前，先移动文件，让 Git 保留文件历史：

```sh
git mv lodash/src/.internal/isSymbol.ts lodash/src/isSymbol.ts
```

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/.internal/getTag.ts</code>（新建）</summary>

```ts
const objectProto = Object.prototype;
const hasOwnProperty = objectProto.hasOwnProperty;
const objectToString = objectProto.toString;
const symToStringTag = Symbol.toStringTag;

export function getTag(value: unknown): string {
  if (value == null) {
    return value === undefined ? "[object Undefined]" : "[object Null]";
  }
  return symToStringTag in Object(value)
    ? getRawTag(value as Record<symbol, unknown>)
    : objectToString.call(value);
}

// Reads the tag with `Symbol.toStringTag` hidden, so objects can't fake a built-in tag.
function getRawTag(value: Record<symbol, unknown>): string {
  const isOwn = hasOwnProperty.call(value, symToStringTag);
  const tag = value[symToStringTag];
  let unmasked = false;

  try {
    value[symToStringTag] = undefined;
    unmasked = true;
  } catch {
    // Read-only or getter-only tag (Map, Symbol, typed arrays, frozen objects): keep it.
  }

  const result = objectToString.call(value);
  if (unmasked) {
    if (isOwn) {
      value[symToStringTag] = tag;
    } else {
      delete value[symToStringTag];
    }
  }
  return result;
}
```

`hasOwnProperty` 和 `toString` 在模块加载时就从 `Object.prototype` 上取下来保存，所以一个自己定义了 `hasOwnProperty` 或 `toString` 的对象改变不了它们的行为。`lodash.js` 用 `nativeObjectToString` 做的是同一件事。

</details>

<details>
<summary><code>lodash/src/isSymbol.ts</code>（从 <code>src/.internal/</code> 移来并修改）</summary>

```diff
@@ -1,10 +1,10 @@
-     const objectToString = Object.prototype.toString;
+  1  import { getTag } from "./.internal/getTag";
+  2
+  3  const symbolTag = "[object Symbol]";
   4
   5  export function isSymbol(value: unknown): value is symbol | Symbol {
   6    return (
   7      typeof value == "symbol" ||
-         (typeof value == "object" &&
-           value != null &&
-           objectToString.call(value) == "[object Symbol]")
+  8      (typeof value == "object" && value != null && getTag(value) == symbolTag)
   9    );
  10  }
```

结构和原项目一样：`typeof` 低成本地识别 symbol 原始值，只有对象才交给 `getTag`，用来识别装箱的 symbol。`typeof value == "object" && value != null` 这部分在 2.2 会换成 `isObjectLike`。

</details>

<details>
<summary><code>lodash/src/toNumber.ts</code>（修改）</summary>

```diff
@@ -1,5 +1,5 @@
   1  import { isObject } from "./.internal/isObject";
-     import { isSymbol } from "./.internal/isSymbol";
+  2  import { isSymbol } from "./isSymbol";
   3
   4  const NAN = 0 / 0;
   5  const reIsBadHex = /^[-+]0x[0-9a-f]+$/i;
```

只改了 import 路径。

</details>

<details>
<summary><code>lodash/src/index.ts</code>（修改）</summary>

```diff
@@ -2,6 +2,7 @@
   2
   3  export { compact } from "./compact";
   4  export { chunk } from "./chunk";
+  5  export { isSymbol } from "./isSymbol";
   6  export { slice } from "./slice";
   7  export { toFinite } from "./toFinite";
   8  export { toInteger } from "./toInteger";
```

`getTag` 不导出，它仍然是内部函数。

</details>

<details>
<summary><code>lodash/test/getTag.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { getTag } from "../src/.internal/getTag";

const objectToString = Object.prototype.toString;

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("getTag", () => {
  it("tags null and undefined", () => {
    expect(getTag(null)).toBe("[object Null]");
    expect(getTag(undefined)).toBe("[object Undefined]");
  });

  it("returns the built-in tag of each type", () => {
    expect(getTag([])).toBe("[object Array]");
    expect(getTag({})).toBe("[object Object]");
    expect(getTag("a")).toBe("[object String]");
    expect(getTag(1)).toBe("[object Number]");
    expect(getTag(new Date())).toBe("[object Date]");
    expect(getTag(() => {})).toBe("[object Function]");
    expect(getTag(function* () {})).toBe("[object GeneratorFunction]");
    expect(getTag(async () => {})).toBe("[object AsyncFunction]");
    expect(getTag(new Map())).toBe("[object Map]");
    expect(getTag(Symbol("s"))).toBe("[object Symbol]");
    expect(getTag(new Uint8Array(1))).toBe("[object Uint8Array]");
    expect(getTag(toArgs())).toBe("[object Arguments]");
  });

  it("ignores an own Symbol.toStringTag and puts it back", () => {
    const fake = { [Symbol.toStringTag]: "Array" };
    expect(objectToString.call(fake)).toBe("[object Array]");
    expect(getTag(fake)).toBe("[object Object]");
    expect(Object.hasOwn(fake, Symbol.toStringTag)).toBe(true);
    expect(fake[Symbol.toStringTag]).toBe("Array");
  });

  it("ignores an inherited Symbol.toStringTag and leaves no own property", () => {
    const fake = Object.create({ [Symbol.toStringTag]: "Array" });
    expect(getTag(fake)).toBe("[object Object]");
    expect(Object.hasOwn(fake, Symbol.toStringTag)).toBe(false);
  });

  it("keeps a tag it can't overwrite", () => {
    const frozen = Object.freeze({ [Symbol.toStringTag]: "Array" });
    expect(getTag(frozen)).toBe("[object Array]");
  });
});
```

和 `baseSlice.test.ts` 一样，这里直接从 `src/.internal/` 引入内部函数来测试。`toArgs` 返回它自己的 `arguments` 对象；rest 参数只是告诉 TypeScript 它接受任意参数。在 `Map`、`Symbol`、`Uint8Array`、generator 和 async 函数这几个用例里，`getRawTag` 想遮住 tag 却失败了，所以结果仍然正确。

</details>

<details>
<summary><code>lodash/test/isSymbol.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { isSymbol } from "../src/index";

describe("isSymbol", () => {
  it("accepts symbol primitives and boxed symbols", () => {
    expect(isSymbol(Symbol("s"))).toBe(true);
    expect(isSymbol(Symbol.iterator)).toBe(true);
    expect(isSymbol(Object(Symbol("s")))).toBe(true);
  });

  it("rejects everything else", () => {
    expect(isSymbol("abc")).toBe(false);
    expect(isSymbol(null)).toBe(false);
    expect(isSymbol({})).toBe(false);
  });

  it("can't be fooled by Symbol.toStringTag", () => {
    expect(isSymbol({ [Symbol.toStringTag]: "Symbol" })).toBe(false);
  });
});
```

最后一个测试在第 1 章的版本上会失败，那个版本返回 `true`。

</details>

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  10 passed (10)` 和 `Tests  47 passed (47)`；typecheck 退出码为 0。

### 学习要点

- `Object.prototype.toString.call(value)` 返回 `"[object Tag]"`。`Array`、`Arguments`、`Function`、`Error`、`Boolean`、`Number`、`String`、`Date` 和 `RegExp` 的 tag 来自内部槽，较新的类型（`Map`、`Set`、`Symbol`、typed array、async 和 generator 函数）的 tag 来自 `Symbol.toStringTag`。
- 从 ES2015 起，任何对象都能用 `Symbol.toStringTag` 伪造自己的 tag，所以只靠 `toString` 的类型判断可以被骗：`{ [Symbol.toStringTag]: "Array" }` 报告的是 `"[object Array]"`。
- `getRawTag` 在 tag 上写一个值为 `undefined` 的自有属性把它遮住，读出 `toString` 的结果，再写回原来的自有值或删除遮挡属性。对只读和只有 getter 的 tag，写入会失败，而正是这个失败让 `Map` 这样的真内置对象保持正确的 tag。
- 在 strict mode 下（所有 ES module 都是），写入只读属性会抛 `TypeError`；在非 strict mode 下则静默失败。靠写入来试探的代码需要 `try`/`catch` 才能在两种模式下都正常工作。
- `typeof` 只有八种结果，`instanceof` 跨 realm 会失效。tag 字符串提供了一个与 realm 无关的值，`isEqual` 和 `cloneDeep` 可以用它来 `switch`。
- 像 `getTag` 的 IE 11 兼容代码这样的旧引擎补丁，是在库加载时选定一次的，而不是每次调用都检查。

## 2.2 `isObject` 和 `isObjectLike` 的区别，`isPlainObject` 怎么判断原型

### 目标与需求

作为 Lodash 的使用者，我希望有三个判断，分别回答关于对象的三个不同问题：它能不能挂属性（`isObject`），它是不是对象但不是函数（`isObjectLike`），它是不是由 `Object` 本身创建的（`isPlainObject`）。这样 `merge` 和 `cloneDeep` 这样的代码才知道哪些对象可以深入进去处理。

验收用例：

1. `isObject({})`、`isObject([1, 2, 3])`、`isObject(() => {})`、`isObject(Object("a"))` → `true`；`isObject(null)`、`isObject(undefined)`、`isObject("a")`、`isObject(1)` → `false`。
2. `isObjectLike({})`、`isObjectLike([1, 2, 3])` → `true`；`isObjectLike(() => {})`、`isObjectLike(null)`、`isObjectLike("a")` → `false`。
3. `isPlainObject({})`、`isPlainObject({ x: 0, y: 0 })`、`isPlainObject(Object.create(null))`、`isPlainObject(Object.create(Object.prototype))` → `true`。
4. 对一个 class `Foo`，`isPlainObject(new Foo())`，以及 `isPlainObject(Object.create({}))`、`isPlainObject([1, 2, 3])`、`isPlainObject(new Date())`、`isPlainObject(Math)`、`isPlainObject(null)`、`isPlainObject("a")` → `false`。
5. `isPlainObject({ [Symbol.toStringTag]: "Array" })` → `true`：2.1 的 `getTag` 能看穿伪造的 tag。
6. 来自另一个 realm 的普通对象 `vm.runInNewContext("({ a: 1 })")` → `true`，尽管它的 `constructor` 不是当前 realm 的 `Object`。

### 需求理解与分析

**这几个函数对使用者意味着什么。**

- `isObject` 按文档的定义：“Checks if `value` is the language type of `Object`. (e.g. arrays, functions, objects, regexes, `new Number(0)`, and `new String('')`)”。它回答的是“我能不能在它上面放属性，或者从它上面读 `valueOf`？”第 1 章的 `toNumber` 用它，`set`（第 4 章）和 `isIterateeCall` 也用它。
- `isObjectLike` 是“不是 `null`，并且 `typeof` 是 `"object"`”。它是大多数 `is*` 函数里低成本的第一道过滤：一个值如果不是 object-like，就不可能是装箱的 symbol、`arguments` 对象或 typed array，也就不用调用 `getTag`。
- `isPlainObject` 问的是“这是不是一个字典？”：由 `{}`、`new Object()` 或 `Object.create(null)` 创建。`merge` 在决定是深入合并一个值还是直接替换它之前，问的就是这个问题（第 8 章）：

```js
_.merge({ a: { x: 1 } }, { a: { y: 2 } });          // { a: { x: 1, y: 2 } }: plain objects are merged into
_.merge({ d: new Date(0) }, { d: new Date(1000) }); // d is replaced: a Date isn't walked into
```

**`typeof` 和对象。** `typeof null` 是 `"object"`。这是第一个 JavaScript 引擎留下的 bug：那时值带有类型标记，`0` 表示“对象”，而 `null` 是空指针，所有位都是 0。ES2015 设计期间有人提议修复它，但因为会破坏现有网站而被否决。所以每个对象判断都需要 `value != null`。函数也是对象（`typeof` 返回 `"function"`）：它们可以挂属性，所以 `isObject` 接受函数，而 `isObjectLike` 不接受。

```js
typeof null;            // "object"
typeof (() => {});      // "function"
typeof Object("a");     // "object": a boxed string
```

**原型和 `constructor`。** 每个对象都有原型（或者是 `null`）。`constructor` 通常是原型上的属性，而不是实例上的：

```js
Object.getPrototypeOf({}) === Object.prototype;           // true
Object.getPrototypeOf(Object.create(null));               // null
class Foo {}
Object.getPrototypeOf(new Foo()) === Foo.prototype;       // true
Object.hasOwn(Foo.prototype, "constructor");              // true: Foo
Object.hasOwn(new Foo(), "constructor");                  // false
```

**Realm。** 每个 iframe、worker 和 Node `vm` context 都有自己的一套内置对象：自己的 `Object`、`Array` 和 `Object.prototype`。在 iframe 里创建的普通对象，原型是 iframe 的 `Object.prototype`，所以在父页面里 `proto === Object.prototype` 和 `obj.constructor === Object` 都是 `false`。两个 `Object` 构造函数的共同点是它们的源码文本：`Function.prototype.toString` 对两者都返回 `"function Object() { [native code] }"`。

**原项目怎么实现。** `lodash.js` 里的 `isObject`、`isObjectLike` 和 `isPlainObject`：

```js
function isObject(value) {
  var type = typeof value;
  return value != null && (type == 'object' || type == 'function');
}

function isObjectLike(value) {
  return value != null && typeof value == 'object';
}

var objectCtorString = funcToString.call(Object);

function isPlainObject(value) {
  if (!isObjectLike(value) || baseGetTag(value) != objectTag) {
    return false;
  }
  var proto = getPrototype(value);
  if (proto === null) {
    return true;
  }
  var Ctor = hasOwnProperty.call(proto, 'constructor') && proto.constructor;
  return typeof Ctor == 'function' && Ctor instanceof Ctor &&
    funcToString.call(Ctor) == objectCtorString;
}
```

逐步看 `isPlainObject`：

1. **object-like，并且 tag 是 `Object`。** 这一步排除原始值、函数、数组、日期、`arguments`（`"[object Arguments]"`）和 `Math`（`"[object Math]"`）。因为 tag 来自 `getTag`，伪造的 `Symbol.toStringTag` 既不能让普通对象在这一步失败，也不能让数组通过。
2. **原型为 `null` 的是普通对象。** `Object.create(null)` 是最纯粹的字典。
3. **只相信原型自己拥有的 `constructor`。** `hasOwnProperty.call(proto, 'constructor')` 会排除 `Object.create({})`：它的原型是一个普通对象，那个对象的 `constructor` 是从 `Object.prototype` 继承来的。多了一层原型的对象就不算普通对象。读取 `proto.constructor` 而不是 `value.constructor`，也意味着值自身的 `constructor` 属性会被忽略，比如 `{ constructor: Foo }`。
4. **`Ctor instanceof Ctor`。** 这对 `Object` 和 `Function` 为 `true`（它们的原型链都能到达自己的 `prototype`），对几乎所有其他函数为 `false`。我的理解是它是一道低成本的过滤，让第 5 步的字符串比较很少执行。它跨 realm 也有效，因为外来的 `Object` 在它自己的 realm 里也是自身的实例。
5. **比较源码文本。** `funcToString.call(Ctor) == objectCtorString` 和库加载时保存的 `"function Object() { [native code] }"` 比较。接受另一个 realm 里的普通对象靠的就是这一步，`Ctor === Object` 在那里会失败。

`getPrototype` 是 `overArg(Object.getPrototypeOf, Object)`，它先把参数装箱，因为 ES5 的 `Object.getPrototypeOf` 遇到原始值会抛错。

**边界情况。**

- `isPlainObject(Object.prototype)` → `true`：它的 tag 是 `Object`，原型是 `null`。
- 一个把 tag 伪造成 `"Object"` 的 class 实例，仍然会在第 3 步或第 5 步失败。两道独立的检查让伪造更难。
- `isObject(Object("a"))` → `true`，但 `isPlainObject(Object("a"))` → `false`（tag 是 `String`）。

**不在本节范围内的。** `isFunction`（见 2.3）。用 `isPlainObject` 决定是否深入的 `merge` 和 `cloneDeep` 在第 8 章。

**和当前代码的关系。** `isObject` 从 1.3 起就在 `src/.internal/` 里，给 `toNumber` 用，`isIterateeCall` 也用它。这一项把它原样移到 `src/` 并导出，加入 `isObjectLike` 和 `isPlainObject`，并把 2.1 `isSymbol` 里内联的 object-like 判断换成 `isObjectLike`。

### 设计与实现

**设计决定。**

- **`isObject` 原样移动**，保留 `value is object` 这个类型谓词。TypeScript 的 `object` 类型表示“不是原始值”，包括函数，所以这个谓词是准确的。
- **`isObjectLike` 和 `isPlainObject` 返回 `boolean`，而不是类型谓词。** 类型谓词承诺两件事：在 `true` 分支里，值*是*这个类型；在 `false` 分支里，值*不是*。TypeScript 会在 `false` 分支里把这个类型从联合类型中去掉。如果写成 `isObjectLike(value): value is object`，一个类型为 `string | (() => void)` 的值在 `!isObjectLike(value)` 之后会被收窄成 `string`，可函数也会走到这个分支。TypeScript 没有“是对象但不是函数”的类型，所以 `boolean` 才是诚实的选择。`@types/lodash` 对这两个函数也是这样声明的。
- **`funcToString`、`hasOwnProperty` 和 `objectCtorString` 是模块常量**，在加载时计算一次，和 `lodash.js` 一样。
- **`isSymbol` 改用 `isObjectLike`。** 行为不变，读起来和原项目一致。

**`isPlainObject` 的备选方案。**

- **`Object.getPrototypeOf(v) === Object.prototype || … === null`。** 简短又快，但对来自另一个 realm 的对象会失败，包括 iframe，以及任何在单独 context 里运行代码的测试环境。
- **走到原型链顶端。** 一种常见的替代写法（Redux 的 `isPlainObject` 就是一例）沿着 `getPrototypeOf` 一直找到 `null` 之前的最后一个对象，再检查值的原型是不是它。它与 realm 无关，也很简单。它不检查 tag 和构造函数，而且取决于具体写法，可能会拒绝 `Object.create(null)`。
- **`v.constructor === Object`。** 它读的是值自己的 `constructor`，谁都可以设置；而且跨 realm 和遇到 `null` 原型时都会失败。
- **只用 `toString.call(v) === "[object Object]"`。** 所有 class 实例都会通过。

Lodash 的版本多花了几行，但在上面所有情况下都正确。对于 `merge` 依赖的函数，这是值得的。

**和原项目不同的地方。**

- 用 `getTag` 代替 `baseGetTag`：在我们的代码里它们是同一个函数（见 2.1）。
- 直接用 `Object.getPrototypeOf`，而不是 `getPrototype`：我们只在 `isObjectLike` 之后调用它，值不可能是原始值，而且 ES2015 也接受原始值。

**注意事项**

- **在 `typeof value == "object"` 旁边忘了写 `value != null`。**
- **读 `value.constructor` 而不是原型自己的 `constructor`。** 任何对象都可以有一个叫 `constructor` 的属性。
- **跨 realm 时用 `===` 或 `instanceof` 比较构造函数。** jsdom、iframe 和 `vm` 产生的对象，它们的构造函数都不是你这边的。
- **写了一个只在一个方向上成立的类型谓词。** 如果 `false` 不能证明“不是这个类型”，就返回 `boolean`。

### 代码

先移动文件：

```sh
git mv lodash/src/.internal/isObject.ts lodash/src/isObject.ts
```

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/isObject.ts</code>（从 <code>src/.internal/</code> 移来）</summary>

```ts
export function isObject(value: unknown): value is object {
  const type = typeof value;
  return value != null && (type == "object" || type == "function");
}
```

内容不变，只换了位置。

</details>

<details>
<summary><code>lodash/src/isObjectLike.ts</code>（新建）</summary>

```ts
export function isObjectLike(value: unknown): boolean {
  return value != null && typeof value == "object";
}
```

</details>

<details>
<summary><code>lodash/src/isPlainObject.ts</code>（新建）</summary>

```ts
import { getTag } from "./.internal/getTag";
import { isObjectLike } from "./isObjectLike";

const objectTag = "[object Object]";
const funcToString = Function.prototype.toString;
const hasOwnProperty = Object.prototype.hasOwnProperty;
const objectCtorString = funcToString.call(Object);

export function isPlainObject(value: unknown): boolean {
  if (!isObjectLike(value) || getTag(value) != objectTag) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === null) {
    return true;
  }
  const Ctor = hasOwnProperty.call(proto, "constructor") && proto.constructor;
  return (
    typeof Ctor == "function" &&
    Ctor instanceof Ctor &&
    funcToString.call(Ctor) == objectCtorString
  );
}
```

`Object.getPrototypeOf` 返回 `any`，所以 `proto.constructor` 不需要类型断言就能通过检查。然后 `typeof Ctor == "function"` 在 `instanceof` 使用 `Ctor` 之前把它收窄。

</details>

<details>
<summary><code>lodash/src/isSymbol.ts</code>（修改）</summary>

```diff
@@ -1,10 +1,11 @@
   1  import { getTag } from "./.internal/getTag";
+  2  import { isObjectLike } from "./isObjectLike";
   3
   4  const symbolTag = "[object Symbol]";
   5
   6  export function isSymbol(value: unknown): value is symbol | Symbol {
   7    return (
   8      typeof value == "symbol" ||
-         (typeof value == "object" && value != null && getTag(value) == symbolTag)
+  9      (isObjectLike(value) && getTag(value) == symbolTag)
  10    );
  11  }
```

这和原项目的写法完全一致：`typeof value == 'symbol' || (isObjectLike(value) && baseGetTag(value) == symbolTag)`。

</details>

<details>
<summary><code>lodash/src/toNumber.ts</code>（修改）</summary>

```diff
@@ -1,4 +1,4 @@
-     import { isObject } from "./.internal/isObject";
+  1  import { isObject } from "./isObject";
   2  import { isSymbol } from "./isSymbol";
   3
   4  const NAN = 0 / 0;
```

</details>

<details>
<summary><code>lodash/src/.internal/isIterateeCall.ts</code>（修改）</summary>

```diff
@@ -1,7 +1,7 @@
   1  import { eq } from "./eq";
   2  import { isArrayLike } from "./isArrayLike";
   3  import { isIndex } from "./isIndex";
-     import { isObject } from "./isObject";
+  4  import { isObject } from "../isObject";
   5
   6  /**
   7   * Check whether the arguments look like an iteratee call, e.g. `lists.map(chunk)`,
```

内部文件可以引入公开文件；1.2 的规则只是说内部文件不从 `src/index.ts` 导出。

</details>

<details>
<summary><code>lodash/src/index.ts</code>（修改）</summary>

```diff
@@ -2,6 +2,9 @@
   2
   3  export { compact } from "./compact";
   4  export { chunk } from "./chunk";
+  5  export { isObject } from "./isObject";
+  6  export { isObjectLike } from "./isObjectLike";
+  7  export { isPlainObject } from "./isPlainObject";
   8  export { isSymbol } from "./isSymbol";
   9  export { slice } from "./slice";
  10  export { toFinite } from "./toFinite";
```

</details>

<details>
<summary><code>lodash/test/isObject.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { isObject } from "../src/index";

describe("isObject", () => {
  it("accepts objects, arrays, functions and boxed primitives", () => {
    expect(isObject({})).toBe(true);
    expect(isObject([1, 2, 3])).toBe(true);
    expect(isObject(() => {})).toBe(true);
    expect(isObject(Object("a"))).toBe(true);
  });

  it("rejects null and primitives", () => {
    expect(isObject(null)).toBe(false);
    expect(isObject(undefined)).toBe(false);
    expect(isObject("a")).toBe(false);
    expect(isObject(1)).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/isObjectLike.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { isObjectLike } from "../src/index";

describe("isObjectLike", () => {
  it("accepts non-null values whose typeof is 'object'", () => {
    expect(isObjectLike({})).toBe(true);
    expect(isObjectLike([1, 2, 3])).toBe(true);
  });

  it("rejects functions, null and primitives", () => {
    expect(isObjectLike(() => {})).toBe(false);
    expect(isObjectLike(null)).toBe(false);
    expect(isObjectLike("a")).toBe(false);
  });
});
```

函数这个用例是它和 `isObject` 唯一的区别。

</details>

<details>
<summary><code>lodash/test/isPlainObject.test.ts</code>（新建）</summary>

```ts
// @ts-expect-error -- the project has no @types/node; Vitest runs in Node.
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { isPlainObject } from "../src/index";

describe("isPlainObject", () => {
  it("accepts objects created by Object or with a null prototype", () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject({ x: 0, y: 0 })).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
    expect(isPlainObject(Object.create(Object.prototype))).toBe(true);
  });

  it("rejects class instances and objects with another prototype", () => {
    class Foo {
      a = 1;
    }
    expect(isPlainObject(new Foo())).toBe(false);
    expect(isPlainObject(Object.create({}))).toBe(false);
  });

  it("rejects arrays, built-ins and primitives", () => {
    expect(isPlainObject([1, 2, 3])).toBe(false);
    expect(isPlainObject(new Date())).toBe(false);
    expect(isPlainObject(Math)).toBe(false);
    expect(isPlainObject(null)).toBe(false);
    expect(isPlainObject("a")).toBe(false);
  });

  it("looks past a fake Symbol.toStringTag", () => {
    expect(isPlainObject({ [Symbol.toStringTag]: "Array" })).toBe(true);
  });

  it("accepts a plain object from another realm", () => {
    const foreign = runInNewContext("({ a: 1 })");
    expect(Object.getPrototypeOf(foreign).constructor === Object).toBe(false);
    expect(isPlainObject(foreign)).toBe(true);
  });
});
```

`runInNewContext` 在一个全新的 V8 context 里执行代码，那是一个单独的 realm，有自己的 `Object`。那个测试里的第一个断言证明这个对象确实来自外部。项目没有安装 `@types/node`，所以 TypeScript 找不到 `node:vm`。`@ts-expect-error` 只消除这一个错误；如果以后装上了类型，它本身会变成错误，所以不会在没人注意的情况下过时。

</details>

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  13 passed (13)` 和 `Tests  56 passed (56)`；typecheck 退出码为 0。

### 学习要点

- `isObject` 表示“不是原始值”（包括函数），`isObjectLike` 表示“`typeof` 是 `"object"` 且不是 `null`”（不包括函数），`isPlainObject` 表示“由 `Object` 创建或原型为 `null`”。它们回答的是不同的问题，不能互相替换。
- `typeof null === "object"` 是一个永久的历史 bug。每个 `typeof value == "object"` 判断旁边都需要 `value != null`。
- `isPlainObject` 把 tag 检查和原型检查结合起来。它只相信原型自己拥有的 `constructor`，并把这个构造函数的源码文本和 `Object` 的比较，所以在 `===` 和 `instanceof` 失效的跨 realm 场景里也能工作。
- 来自另一个 realm 的值（iframe、worker、`vm`、某些测试环境）有自己的内置构造函数和原型。同一个原生函数在每个 realm 里，`Function.prototype.toString` 给出的文本都相同。
- TypeScript 的类型谓词在两个分支上都做了承诺。如果 `false` 不能证明“不是这个类型”，就返回 `boolean`，`isObjectLike` 和 `isPlainObject` 就是这样做的。
- 低成本的检查放在前面：`isObjectLike` 在 `getTag` 之前，`instanceof` 在构造字符串之前。大多数值在昂贵的步骤执行之前就被排除了。

## 2.3 `isArrayLike`、`isLength`、`isArguments`、`isTypedArray`

### 目标与需求

作为 Lodash 的使用者，我想知道一个值能不能像列表一样读取（`isArrayLike`），一个数字是不是可用的长度（`isLength`），以及一个值是不是 `arguments` 对象或 typed array。这样集合函数才能选对处理路径，`isEmpty` 也知道哪些值该数元素。

验收用例：

1. `isLength(0)`、`isLength(3)`、`isLength(Number.MAX_SAFE_INTEGER)` → `true`；`isLength(Number.MIN_VALUE)`、`isLength(-1)`、`isLength(Infinity)`、`isLength(2 ** 53)`、`isLength("3")` → `false`。
2. `isArrayLike([1, 2, 3])`、`isArrayLike("abc")`、`isArrayLike(arguments)`、`isArrayLike({ length: 0 })` → `true`；`isArrayLike((a, b) => a + b)`、`isArrayLike({ length: -1 })`、`isArrayLike({ length: "3" })`、`isArrayLike(null)` → `false`。
3. `isArguments(arguments)` → `true`；`isArguments([1, 2, 3])`、`isArguments({ length: 0 })`、`isArguments({ length: 0, [Symbol.toStringTag]: "Arguments" })` → `false`。
4. `isTypedArray(new Uint8Array(2))`、`isTypedArray(new Float64Array(2))`、`isTypedArray(new BigInt64Array(2))` → `true`；`isTypedArray([])`、`isTypedArray(new ArrayBuffer(8))`、`isTypedArray(new DataView(new ArrayBuffer(8)))`、`isTypedArray({ length: 0, [Symbol.toStringTag]: "Uint8Array" })` → `false`。

### 需求理解与分析

**这几个函数对使用者意味着什么。** `isArrayLike` 是第 3 章里每个集合函数两条路径之间的开关。array-like 的值按下标遍历，其他值按键遍历：

```js
_.forEach("ab", f);          // f("a", 0), f("b", 1): a string is array-like
_.forEach({ a: 1 }, f);      // f(1, "a"): walked by key
_.size({ length: 2 });       // 2: it looks like a list, so its length counts
```

`isLength` 定义了这个开关里“有效长度”是什么意思。`isArguments` 和 `isTypedArray` 挑出两种特殊的 array-like。`arguments` 不是数组，但 Lodash 在 `isEmpty`、`merge` 和 `keys` 里把它当数组处理。typed array 的元素存放在二进制 buffer 里，这一点对 `keys`（第 3 章）和 `cloneDeep`（第 8 章）很重要。

**什么算长度。** 规范里的 `ToLength` 把值限制为 `0` 到 `2 ** 53 - 1`（`Number.MAX_SAFE_INTEGER`）之间的整数。这是 double 能精确表示的最大整数：超过它，`2 ** 53 === 2 ** 53 + 1` 就是 `true`。真正的数组最长到 `2 ** 32 - 1`，但一般的 array-like，以及规范自己的 `LengthOfArrayLike`，都可以到这个安全上限。`isLength` 检查这个范围，不做任何转换：`"3"` 不是长度。这是 Lodash 的一般分工：`to*` 函数负责转换（第 1 章），`is*` 函数只看不改。

**函数也有 `length`。** 函数的 `length` 是它声明的参数个数：

```js
((a, b) => a + b).length;   // 2
```

所以对 `isLength(value.length)` 来说，`{ length: 2 }` 和 `(a, b) => a + b` 看起来一样，`isArrayLike` 必须专门排除函数。

**`arguments`。** 每个非箭头函数都有一个 `arguments` 对象：它是 array-like（有下标和 `length`），但不是数组，它的 tag `"[object Arguments]"` 来自内部槽。箭头函数没有自己的 `arguments`；在箭头函数里，`arguments` 指的是外层函数的。

**Typed array。** `Uint8Array`、`Float64Array` 等是 `ArrayBuffer` 上的定长视图。到 ES2024 一共有十一种，ES2025 又加了 `Float16Array`。它们都继承自一个隐藏的构造函数 `%TypedArray%`，它的原型把 `length`、`buffer` 和 `Symbol.toStringTag` 定义为 getter。这个 tag getter 对真正的 typed array 返回真实的类型名，对其他值返回 `undefined`。`DataView` 也是 buffer 上的视图，但它没有 `length` 也没有下标，所以不是 typed array。

**原项目怎么实现。** `lodash.js` 里：

```js
function isLength(value) {
  return typeof value == 'number' &&
    value > -1 && value % 1 == 0 && value <= MAX_SAFE_INTEGER;
}

function isArrayLike(value) {
  return value != null && isLength(value.length) && !isFunction(value);
}

function isFunction(value) {
  if (!isObject(value)) {
    return false;
  }
  // The use of `Object#toString` avoids issues with the `typeof` operator
  // in Safari 9 which returns 'object' for typed arrays and other constructors.
  var tag = baseGetTag(value);
  return tag == funcTag || tag == genTag || tag == asyncTag || tag == proxyTag;
}
```

`isLength` 是范围检查：`value % 1 == 0` 排除小数、`NaN` 和 `±Infinity`（`Infinity % 1` 和 `NaN % 1` 都是 `NaN`）。`isArrayLike` 就是“不是 nullish，有有效的长度，不是函数”。

第 1 章说过会解释 `isFunction`。Lodash 在这里不用 `typeof`，是因为源码注释里说的：Safari 9 对某些构造函数（包括 typed array 的构造函数）的 `typeof` 返回 `"object"`。如果用 `typeof` 判断，在 Safari 9 里 `isArrayLike(Uint8Array)` 会是 `true`，因为 `Uint8Array.length` 是 `3`。改为查 tag 就绕开了这个问题：函数得到 `Function` 这个 builtinTag，generator 和 async 函数从 `Symbol.toStringTag` 得到各自的 tag。现代引擎对所有可调用的值都能正确回答 `typeof`，所以我们的 `typeof value != "function"` 就够了，而且成本更低。

`isArguments`：

```js
function baseIsArguments(value) {
  return isObjectLike(value) && baseGetTag(value) == argsTag;
}

var isArguments = baseIsArguments(function() { return arguments; }()) ? baseIsArguments : function(value) {
  return isObjectLike(value) && hasOwnProperty.call(value, 'callee') &&
    !propertyIsEnumerable.call(value, 'callee');
};
```

第一个函数是真正的判断。第二行是*加载时的特性检测*。它在一个真正的 `arguments` 对象上调用一次 `baseIsArguments`，如果引擎没有把它标记为 `Arguments`，就为那些旧引擎换成后备方案：`arguments` 对象有一个自有的、不可枚举的 `callee` 属性。这个决定只做一次，所以每次调用都没有额外开销。`lodash.js` 经常用这种模式，2.1 里 `getTag` 的兼容代码就是另一个例子。

`isTypedArray`：

```js
var typedArrayTags = {};
typedArrayTags[float32Tag] = typedArrayTags[float64Tag] =
typedArrayTags[int8Tag] = typedArrayTags[int16Tag] =
typedArrayTags[int32Tag] = typedArrayTags[uint8Tag] =
typedArrayTags[uint8ClampedTag] = typedArrayTags[uint16Tag] =
typedArrayTags[uint32Tag] = true;
typedArrayTags[argsTag] = typedArrayTags[arrayTag] = /* ...every other tag... */ = false;

function baseIsTypedArray(value) {
  return isObjectLike(value) &&
    isLength(value.length) && !!typedArrayTags[baseGetTag(value)];
}

var nodeIsTypedArray = nodeUtil && nodeUtil.isTypedArray;
var isTypedArray = nodeIsTypedArray ? baseUnary(nodeIsTypedArray) : baseIsTypedArray;
```

- `typedArrayTags` 是一张从 tag 到 `true`/`false` 的查找表，因为 ES5 没有 `Set`。Lodash 在其他判断里也用同一个对象，所以把其他 tag 也列为 `false`。
- `isLength(value.length)` 放在 `baseGetTag` 之前。我的理解是这又是“低成本的检查放前面”：大多数对象没有有效的 `length`，所以可能会写入对象的 `getTag` 很少执行。
- 在 Node 里，Lodash 用 `util.types.isTypedArray`，这是一个读取内部槽的原生品牌检查。`baseUnary` 包装它，让它只收到一个参数，和 1.4 的 guard 关心的是同一个问题。
- 这张表只有九项，没有 `BigInt64Array` 和 `BigUint64Array`，它们出现得比这张表晚。所以 `_.isTypedArray(new BigInt64Array(1))` 在 Node 里是 `true`（品牌检查认识它们），在浏览器里是 `false`（表里没有）。在 Node 里运行 Lodash 4.17.21 可以确认结果是 `true`。

**边界情况。**

- `{ length: 3 }` 是 array-like，尽管它没有任何元素。`isArrayLike` 只检查形状，不检查内容。
- 字符串是 array-like，但不是 object-like。Lodash 还有 `isArrayLikeObject`，表示“是 array-like，且不是原始值”。
- `isTypedArray(Object.create(Uint8Array.prototype))` 会抛 `TypeError`。读取 `.length` 会执行 `%TypedArray%.prototype` 上的 `length` getter，它拒绝任何不是真正 typed array 的接收者。`baseIsTypedArray` 也同样读取 `value.length`，所以原项目在 Node 之外也有同样的边界情况。
- Node 的 `Buffer` 是 `Uint8Array` 的子类，所以它的 tag 是 `"[object Uint8Array]"`，`isTypedArray(buffer)` 是 `true`。

**不在本节范围内的。** `isFunction`、`isArrayLikeObject` 和 `isBuffer` 不在路线图里。用 `isArguments` 和 `isTypedArray` 来决定键的 `arrayLikeKeys` 在第 3 章。

**和当前代码的关系。** `isLength` 和 `isArrayLike` 是 1.4 为 `isIterateeCall` 加进 `src/.internal/` 的。这一项把它们移到 `src/` 并导出，修改 `isLength` 的返回类型，并加入 `isArguments` 和 `isTypedArray`。

### 设计与实现

**设计决定。**

- **`isLength` 返回 `boolean`，而不是 `value is number`。** 按 2.2 的双向规则，`isLength` 返回 `false` 并不意味着“不是数字”：`-1` 就是数字。如果用类型谓词，一个类型为 `number | string` 的值在 `!isLength(value)` 之后会被收窄成 `string`。
- **`isArrayLike` 保留 `value is ArrayLike<unknown>`。** `isIterateeCall` 和 `isEmpty` 需要这个收窄才能读 `.length`。它的 `false` 分支在实践中足够接近：函数，或者 `length` 无效的对象，都不是可用的 `ArrayLike`。
- **`isArguments` 返回 `value is IArguments`**，这是 TypeScript 内置的 `arguments` 对象类型。
- **`isTypedArray` 用一个包含十二种 typed array tag 的 `Set`**，包括 `BigInt64Array`、`BigUint64Array` 和 `Float16Array`。`Set` 比一个值全是 `true` 的对象更直接地表达“是否属于”，也不用担心继承来的键。列出 BigInt 数组，让这个函数在任何环境下都和 Node 的品牌检查一致。
- **不用 Node 的快速路径。** 用 `util.types` 就要 import `node:util`，这会把模块绑定到 Node，并破坏浏览器打包。`lodash.js` 能在运行时检测它，是因为它是一个会去探测 `module.require` 的单一脚本；ES module 没法干净地做到这一点。除了上面那个会抛错的边界情况，tag 检查对每个值给出的答案都一样。
- **`isArrayLike` 保留第 1 章的 `typeof value != "function"`。** `isFunction` 的变通写法是为 Safari 9 准备的。

**备选方案。**

- **用 `ArrayBuffer.isView(v) && getTag(v) != "[object DataView]"` 实现 `isTypedArray`。** `ArrayBuffer.isView` 读取内部槽，所以骗不了，跨 realm 有效，对 `Object.create(Uint8Array.prototype)` 也不会抛错。在现代代码里，它可以说是更好的判断。Lodash 4 支持 ES5 引擎，那里不一定有 `ArrayBuffer`；这是我对它为什么用 tag 的推断。我们沿用 tag 的方式，让整章只有一种机制，并把它作为现代的选项提出来。
- **用 `callee` 判断 `arguments`。** 这是原项目的后备方案，而且更弱：在 strict mode 的函数里，读取 `callee` 会抛错，而且任何对象都可以定义一个不可枚举的 `callee`。

**和原项目不同的地方。**

- 用 `typeof value != "function"` 代替 `!isFunction(value)`，并且放在长度检查之前（成本更低，结果相同）。
- 没有 `isArguments` 的后备方案，`isTypedArray` 也没有 Node 路径。
- typed array 表里加了三种较新的类型，并且用 `Set` 表示。
- `isTypedArray` 写成 `(value as ArrayLike<unknown>).length`，因为 `isObjectLike` 返回 `boolean`，不会收窄类型。

**注意事项**

- **函数有 `length`。** 任何“有数值 `length`”的判断都必须排除函数。
- **箭头函数里的 `arguments`** 是外层函数的 `arguments`，不是箭头函数自己的。
- **读取属性可能会抛错。** 内置原型上的 getter（`%TypedArray%.prototype.length`、`Map.prototype.size`）遇到类型不对的接收者会抛错。
- **手写的 tag 表会过时。** Lodash 的表早于 BigInt 数组，而在 Node 里没人注意到，因为 Node 路径把问题掩盖了。

### 代码

先移动文件：

```sh
git mv lodash/src/.internal/isLength.ts lodash/src/isLength.ts
git mv lodash/src/.internal/isArrayLike.ts lodash/src/isArrayLike.ts
```

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/isLength.ts</code>（从 <code>src/.internal/</code> 移来并修改）</summary>

```diff
@@ -1,6 +1,6 @@
   1  const MAX_SAFE_INTEGER = 9007199254740991;
   2
-     export function isLength(value: unknown): value is number {
+  3  export function isLength(value: unknown): boolean {
   4    return (
   5      typeof value == "number" &&
   6      value > -1 &&
```

只改了返回类型。之前没有代码依赖这个收窄：`isArrayLike` 把 `value.length` 传进去，只用到返回的 `boolean`。

</details>

<details>
<summary><code>lodash/src/isArrayLike.ts</code>（从 <code>src/.internal/</code> 移来）</summary>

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

内容不变。`./isLength` 仍然能找到，因为两个文件是一起移动的。

</details>

<details>
<summary><code>lodash/src/isArguments.ts</code>（新建）</summary>

```ts
import { getTag } from "./.internal/getTag";
import { isObjectLike } from "./isObjectLike";

const argsTag = "[object Arguments]";

export function isArguments(value: unknown): value is IArguments {
  return isObjectLike(value) && getTag(value) == argsTag;
}
```

这就是原项目的 `baseIsArguments`，没有加载时的后备方案。

</details>

<details>
<summary><code>lodash/src/isTypedArray.ts</code>（新建）</summary>

```ts
import { getTag } from "./.internal/getTag";
import { isLength } from "./isLength";
import { isObjectLike } from "./isObjectLike";

const typedArrayTags = new Set([
  "[object BigInt64Array]",
  "[object BigUint64Array]",
  "[object Float16Array]",
  "[object Float32Array]",
  "[object Float64Array]",
  "[object Int8Array]",
  "[object Int16Array]",
  "[object Int32Array]",
  "[object Uint8Array]",
  "[object Uint8ClampedArray]",
  "[object Uint16Array]",
  "[object Uint32Array]",
]);

export function isTypedArray(value: unknown): boolean {
  return (
    isObjectLike(value) &&
    isLength((value as ArrayLike<unknown>).length) &&
    typedArrayTags.has(getTag(value))
  );
}
```

`Float16Array` 只存在于支持 ES2025 的引擎里。在其他引擎里列出它的 tag 没有任何代价：不会有值带着这个 tag。

</details>

<details>
<summary><code>lodash/src/.internal/isIterateeCall.ts</code>（修改）</summary>

```diff
@@ -1,5 +1,5 @@
   1  import { eq } from "./eq";
-     import { isArrayLike } from "./isArrayLike";
+  2  import { isArrayLike } from "../isArrayLike";
   3  import { isIndex } from "./isIndex";
   4  import { isObject } from "../isObject";
   5
```

</details>

<details>
<summary><code>lodash/src/index.ts</code>（修改）</summary>

```diff
@@ -2,10 +2,14 @@
   2
   3  export { compact } from "./compact";
   4  export { chunk } from "./chunk";
+  5  export { isArguments } from "./isArguments";
+  6  export { isArrayLike } from "./isArrayLike";
+  7  export { isLength } from "./isLength";
   8  export { isObject } from "./isObject";
   9  export { isObjectLike } from "./isObjectLike";
  10  export { isPlainObject } from "./isPlainObject";
  11  export { isSymbol } from "./isSymbol";
+ 12  export { isTypedArray } from "./isTypedArray";
  13  export { slice } from "./slice";
  14  export { toFinite } from "./toFinite";
  15  export { toInteger } from "./toInteger";
```

</details>

<details>
<summary><code>lodash/test/isLength.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { isLength } from "../src/index";

describe("isLength", () => {
  it("accepts integers from 0 to MAX_SAFE_INTEGER", () => {
    expect(isLength(0)).toBe(true);
    expect(isLength(3)).toBe(true);
    expect(isLength(Number.MAX_SAFE_INTEGER)).toBe(true);
  });

  it("rejects fractions, negatives, infinities and unsafe integers", () => {
    expect(isLength(Number.MIN_VALUE)).toBe(false);
    expect(isLength(-1)).toBe(false);
    expect(isLength(Infinity)).toBe(false);
    expect(isLength(2 ** 53)).toBe(false);
  });

  it("doesn't convert: a numeric string isn't a length", () => {
    expect(isLength("3")).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/isArrayLike.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { isArrayLike } from "../src/index";

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("isArrayLike", () => {
  it("accepts arrays, strings, arguments and objects with a valid length", () => {
    expect(isArrayLike([1, 2, 3])).toBe(true);
    expect(isArrayLike("abc")).toBe(true);
    expect(isArrayLike(toArgs())).toBe(true);
    expect(isArrayLike({ length: 0 })).toBe(true);
  });

  it("rejects functions, even though they have a length", () => {
    expect(isArrayLike((a: number, b: number) => a + b)).toBe(false);
  });

  it("rejects an invalid length and null", () => {
    expect(isArrayLike({ length: -1 })).toBe(false);
    expect(isArrayLike({ length: "3" })).toBe(false);
    expect(isArrayLike(null)).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/isArguments.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { isArguments } from "../src/index";

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("isArguments", () => {
  it("accepts an arguments object", () => {
    expect(isArguments(toArgs(1, 2))).toBe(true);
  });

  it("rejects arrays and other array-likes", () => {
    expect(isArguments([1, 2, 3])).toBe(false);
    expect(isArguments({ length: 0 })).toBe(false);
  });

  it("can't be fooled by Symbol.toStringTag", () => {
    const fake = { length: 0, [Symbol.toStringTag]: "Arguments" };
    expect(isArguments(fake)).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/isTypedArray.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { isTypedArray } from "../src/index";

describe("isTypedArray", () => {
  it("accepts every kind of typed array", () => {
    expect(isTypedArray(new Uint8Array(2))).toBe(true);
    expect(isTypedArray(new Float64Array(2))).toBe(true);
    expect(isTypedArray(new BigInt64Array(2))).toBe(true);
  });

  it("rejects arrays, buffers and views that aren't typed arrays", () => {
    expect(isTypedArray([])).toBe(false);
    expect(isTypedArray(new ArrayBuffer(8))).toBe(false);
    expect(isTypedArray(new DataView(new ArrayBuffer(8)))).toBe(false);
  });

  it("can't be fooled by Symbol.toStringTag", () => {
    const fake = { length: 0, [Symbol.toStringTag]: "Uint8Array" };
    expect(isTypedArray(fake)).toBe(false);
  });
});
```

`BigInt64Array` 这个用例，就是浏览器里的 Lodash 4.17.21 会返回 `false` 的那一个。

</details>

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  17 passed (17)` 和 `Tests  68 passed (68)`；typecheck 退出码为 0。

### 学习要点

- 有效的 array-like 长度是 `0` 到 `Number.MAX_SAFE_INTEGER`（`2 ** 53 - 1`）之间的整数，也就是规范 `ToLength` 的范围。`isLength` 检查它但不做转换，因为 `is*` 函数只看，`to*` 函数才转换。
- 函数有 `length`（它的参数个数），所以 `isArrayLike` 必须明确排除函数。
- `arguments` 和 typed array 是通过 tag 识别的。这个 tag 来自内部槽（`Arguments`），或者来自一个对冒充者返回 `undefined` 的内置 getter（`%TypedArray%.prototype[Symbol.toStringTag]`），所以有了 2.1 的遮挡处理，普通对象伪造不了它。
- Lodash 在加载时探测引擎，一次性选定变通方案（`isArguments` 的 `callee` 后备方案、`getTag` 的 IE 11 兼容、Node 的 `util.types`）。之后每次调用只运行选中的版本。
- 手写的类型列表会过时。Lodash 的 typed array 表早于 BigInt 数组，所以 `isTypedArray(new BigInt64Array(1))` 在 Node 和浏览器里给出不同的答案。
- 读取属性可能会抛错：内置原型上的 getter，比如 `%TypedArray%.prototype.length`，会拒绝类型不对的接收者。

## 2.4 `isEmpty`、`isNil`

### 目标与需求

作为 Lodash 的使用者，我希望 `isNil` 告诉我一个值是否缺失，`isEmpty` 告诉我一个值里有没有东西（字符、元素、条目或自有键），这样对任何类型的值，一次调用就能回答“这里面有没有东西？”。

验收用例：

1. `isNil(null)`、`isNil(undefined)` → `true`；`isNil(NaN)`、`isNil(0)`、`isNil("")`、`isNil(false)` → `false`。
2. `isEmpty(null)`、`isEmpty(undefined)`、`isEmpty(true)`、`isEmpty(1)`、`isEmpty(NaN)` → `true`。
3. `isEmpty("")`、`isEmpty([])`、`isEmpty(new Uint8Array(0))`，以及对空的 `arguments` 调用 `isEmpty` → `true`；`isEmpty("a")`、`isEmpty([1])`，以及对有一个参数的 `arguments` 调用 `isEmpty` → `false`。
4. `isEmpty({ length: 0, splice: Array.prototype.splice })` → `true`（类 jQuery 集合）；`isEmpty({ length: 0 })` → `false`（一个有一个键的对象）。
5. `isEmpty({})`、`isEmpty(Object.create({ a: 1 }))` → `true`；`isEmpty({ a: 1 })` → `false`。
6. `isEmpty(new Map())`、`isEmpty(new Set())` → `true`；各有一个条目时 → `false`。
7. 对 `function Foo() {}` 和 `Foo.prototype = { constructor: Foo }`，`isEmpty(Foo.prototype)` → `true`；给它加一个方法之后 → `false`。

### 需求理解与分析

**这两个函数对使用者意味着什么。** `isEmpty` 问的是“里面有没有东西？”，而不是“是不是 falsey？”：

```js
_.isEmpty([]);            // true
_.isEmpty({});            // true
_.isEmpty(new Map());     // true
_.isEmpty("");            // true
_.isEmpty(0);             // true: a number isn't a collection, so it holds nothing
_.isEmpty("0");           // false: one character
```

文档把规则写得很清楚：“Objects are considered empty if they have no own enumerable string keyed properties. Array-like values such as `arguments` objects, arrays, buffers, strings, or jQuery-like collections are considered empty if they have a `length` of `0`. Similarly, maps and sets are considered empty if they have a `size` of `0`.”

`isNil` 就是 `value == null`。为一个运算符单独写一个函数，价值在于它可以当 iteratee 用，比如 `_.reject(values, _.isNil)`，以及在 lint 规则禁止 `==` 的代码库里使用。

**`== null`。** 和 `null` 的宽松相等，只对 `null` 和 `undefined` 为 `true`，对 `0`、`""`、`NaN` 和 `false` 都是 `false`。（唯一的例外是浏览器里遗留的 `document.all`，规范有意让它 `== null`。）这是 `==` 比 `===` 更清楚的唯一场景。

**自有的、继承的、可枚举的。** `for...in` 访问可枚举的字符串键，包括自有的*和*继承的，所以判断自有键需要 `hasOwnProperty`。`Object.keys` 只返回自有的可枚举字符串键。两者都看不到 symbol 键和不可枚举属性：

```js
const o = Object.create({ inherited: 1 });
Object.defineProperty(o, "hidden", { value: 1 });  // non-enumerable
o[Symbol("s")] = 1;
Object.keys(o);    // []: so isEmpty(o) is true
```

**原项目怎么实现。** `lodash.js` 里的 `isEmpty` 和 `isPrototype`：

```js
function isEmpty(value) {
  if (value == null) {
    return true;
  }
  if (isArrayLike(value) &&
      (isArray(value) || typeof value == 'string' || typeof value.splice == 'function' ||
        isBuffer(value) || isTypedArray(value) || isArguments(value))) {
    return !value.length;
  }
  var tag = getTag(value);
  if (tag == mapTag || tag == setTag) {
    return !value.size;
  }
  if (isPrototype(value)) {
    return !baseKeys(value).length;
  }
  for (var key in value) {
    if (hasOwnProperty.call(value, key)) {
      return false;
    }
  }
  return true;
}

function isPrototype(value) {
  var Ctor = value && value.constructor,
      proto = (typeof Ctor == 'function' && Ctor.prototype) || objectProto;

  return value === proto;
}
```

逐步看 `isEmpty`：

1. **`null` 和 `undefined` 是空的。**
2. **已知的列表类型用 `length`。** 不是所有 array-like：只有数组、字符串、带 `splice` 方法的值、buffer、typed array 和 `arguments`。`splice` 是 Lodash 识别类 jQuery 集合的方式。jQuery 对象带有 `splice` 方法；我的理解是，这是为了让浏览器控制台把它们显示成数组。为什么不相信所有的 `length`？因为 `{ length: 0, name: "x" }` 是一条记录，只是恰好有一个叫 `length` 的字段，它并不是空的。所以 `isEmpty({ length: 0 })` 是 `false`。
3. **Map 和 Set 用 `size`。** 这里调用的是 `getTag` 而不是 `baseGetTag`，因为在 IE 11 里认出 `Map` 靠的就是兼容代码。`WeakMap` 或 `WeakSet` 没有 `size`，也没有可枚举的键，所以总是“空的”。它的内容根本无法列举。
4. **原型对象跳过 `constructor`。** `isPrototype` 问的是“这个值是不是它自己构造函数的 `prototype`？”默认原型上的 `constructor` 不可枚举，但 `Foo.prototype = { constructor: Foo }` 这样的代码会让它变成可枚举的。`baseKeys`（第 3 章）对原型会去掉 `constructor`，所以一个除了 `constructor` 什么都没有的原型算作空的。`|| objectProto` 这个后备给没有可用构造函数的值一个比较对象；对这样的值，结果是 `false`。
5. **其他值：看自有可枚举键，找到一个就提前返回。** `for...in` 循环在遇到第一个自有键时就返回，不用先构造一个键数组。我的理解是，对大对象来说，这是有意选择它而不是 `!Object.keys(value).length`。走到这一步的原始值，比如 `true` 和 `1`，没有键，所以是空的。

**边界情况。** symbol 键和不可枚举属性不算数。`"  "`（两个空格）不是空的。函数是空的，除非它有自有的可枚举属性。`Buffer` 是 `Uint8Array`，所以 `isTypedArray` 已经覆盖它。

**不在本节范围内的。** `keys`、`baseKeys` 和 `arrayLikeKeys` 在第 3 章。在那之前，`isEmpty` 的原型分支直接用 `Object.keys`。

**和当前代码的关系。** `isEmpty` 组合了本章前面几项的成果：`getTag`（2.1），以及 `isArrayLike`、`isTypedArray` 和 `isArguments`（2.3）。`isPrototype` 是新的内部函数，第 3 章的 `keys` 会复用它。

### 设计与实现

**设计决定。**

- **`isNil` 返回 `value is null | undefined`。** 这个谓词在两个方向上都成立：`true` 表示恰好是 `null` 或 `undefined`，`false` 表示两者都不是。`if (!isNil(x))` 之后 TypeScript 能正确收窄。
- **`isEmpty` 返回 `boolean`。**
- **`isPrototype` 放在 `src/.internal/`。** 它在 Lodash 里是私有的。
- **没有 `isBuffer`。** Node 的 `Buffer` 是 `Uint8Array` 的子类，所以 `isTypedArray` 已经接受它。Lodash 单独检查它，是因为旧版 Node 的 `Buffer` 不是 typed array（推断）。
- **原型分支用 `Object.keys(value).some((key) => key != "constructor")`。** 这和 `baseKeys` 的规则相同，在第 3 章写出 `baseKeys` 之前先内联。

**备选方案。**

- **`Object.keys(value).length === 0`。** 这是很多代码库用的一行写法。它总是把 `Map` 和 `Set` 判为空，把 `{ length: 0, splice }` 判为非空，为了计数要先构造一个数组，而且不会跳过原型的 `constructor`。对普通对象，它的结果是一样的。
- **相信所有 array-like 的 `length`。** 更简单，但会把 `{ length: 0, name: "x" }` 判为空。Lodash 选择了一份明确的类型清单。

**和原项目不同的地方。**

- 没有 `isBuffer`（见上）。
- 用带过滤的 `Object.keys` 代替 `baseKeys`。
- 在 TypeScript 跟不上逻辑的地方做了类型断言：`(value as { splice?: unknown }).splice`、`(value as Map<unknown, unknown> | Set<unknown>).size`，以及 `for...in` 用的 `value as object`，因为 TypeScript 只允许对对象类型使用 `for...in`。

**注意事项**

- **`isEmpty` 不是 falsey 判断。** `isEmpty(0)` 和 `isEmpty(true)` 是 `true`；`isEmpty("0")` 是 `false`。要判断“缺失”，用 `isNil`。
- **`!value` 不等于 `isNil(value)`。** `!value` 还会排除 `0`、`""`、`NaN` 和 `false`，而它们常常是真实的值。
- **`isEmpty` 看不到 symbol 键和不可枚举属性。**
- **`WeakMap` 和 `WeakSet` 总是“空的”。**

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/src/isNil.ts</code>（新建）</summary>

```ts
export function isNil(value: unknown): value is null | undefined {
  return value == null;
}
```

</details>

<details>
<summary><code>lodash/src/.internal/isPrototype.ts</code>（新建）</summary>

```ts
const objectProto = Object.prototype;

export function isPrototype(value: unknown): boolean {
  const Ctor = value && (value as { constructor?: unknown }).constructor;
  const proto = (typeof Ctor == "function" && Ctor.prototype) || objectProto;

  return value === proto;
}
```

`value &&` 让 falsey 的原始值跳过属性读取。`typeof Ctor == "function"` 之后，TypeScript 知道 `Ctor` 是 `Function`，它的 `prototype` 类型是 `any`。

</details>

<details>
<summary><code>lodash/src/isEmpty.ts</code>（新建）</summary>

```ts
import { getTag } from "./.internal/getTag";
import { isPrototype } from "./.internal/isPrototype";
import { isArguments } from "./isArguments";
import { isArrayLike } from "./isArrayLike";
import { isTypedArray } from "./isTypedArray";

const mapTag = "[object Map]";
const setTag = "[object Set]";
const hasOwnProperty = Object.prototype.hasOwnProperty;

export function isEmpty(value: unknown): boolean {
  if (value == null) {
    return true;
  }
  if (
    isArrayLike(value) &&
    (Array.isArray(value) ||
      typeof value == "string" ||
      typeof (value as { splice?: unknown }).splice == "function" ||
      isTypedArray(value) ||
      isArguments(value))
  ) {
    return !value.length;
  }
  const tag = getTag(value);
  if (tag == mapTag || tag == setTag) {
    return !(value as Map<unknown, unknown> | Set<unknown>).size;
  }
  if (isPrototype(value)) {
    return !Object.keys(value).some((key) => key != "constructor");
  }
  for (const key in value as object) {
    if (hasOwnProperty.call(value, key)) {
      return false;
    }
  }
  return true;
}
```

第一个分支里 `value.length` 能通过编译，靠的是 `isArrayLike` 的类型谓词。`value == null` 返回之后，TypeScript 把 `unknown` 收窄为 `{}`，`Object.keys` 接受这个类型。各个分支的顺序和原项目一致，所以低成本的检查在前面。

</details>

<details>
<summary><code>lodash/src/index.ts</code>（修改）</summary>

```diff
@@ -4,7 +4,9 @@
   4  export { chunk } from "./chunk";
   5  export { isArguments } from "./isArguments";
   6  export { isArrayLike } from "./isArrayLike";
+  7  export { isEmpty } from "./isEmpty";
   8  export { isLength } from "./isLength";
+  9  export { isNil } from "./isNil";
  10  export { isObject } from "./isObject";
  11  export { isObjectLike } from "./isObjectLike";
  12  export { isPlainObject } from "./isPlainObject";
```

</details>

<details>
<summary><code>lodash/test/isNil.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { isNil } from "../src/index";

describe("isNil", () => {
  it("accepts null and undefined", () => {
    expect(isNil(null)).toBe(true);
    expect(isNil(undefined)).toBe(true);
  });

  it("rejects the other falsey values", () => {
    expect(isNil(NaN)).toBe(false);
    expect(isNil(0)).toBe(false);
    expect(isNil("")).toBe(false);
    expect(isNil(false)).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/isEmpty.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { isEmpty } from "../src/index";

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("isEmpty", () => {
  it("treats null, undefined and other primitives as empty", () => {
    expect(isEmpty(null)).toBe(true);
    expect(isEmpty(undefined)).toBe(true);
    expect(isEmpty(true)).toBe(true);
    expect(isEmpty(1)).toBe(true);
    expect(isEmpty(NaN)).toBe(true);
  });

  it("checks the length of strings, arrays, typed arrays and arguments", () => {
    expect(isEmpty("")).toBe(true);
    expect(isEmpty("a")).toBe(false);
    expect(isEmpty([])).toBe(true);
    expect(isEmpty([1])).toBe(false);
    expect(isEmpty(new Uint8Array(0))).toBe(true);
    expect(isEmpty(toArgs())).toBe(true);
    expect(isEmpty(toArgs(1))).toBe(false);
  });

  it("checks the length of jQuery-like collections", () => {
    expect(isEmpty({ length: 0, splice: Array.prototype.splice })).toBe(true);
  });

  it("checks the own enumerable keys of other objects", () => {
    expect(isEmpty({})).toBe(true);
    expect(isEmpty({ a: 1 })).toBe(false);
    expect(isEmpty(Object.create({ a: 1 }))).toBe(true);
    expect(isEmpty({ length: 0 })).toBe(false);
  });

  it("checks the size of maps and sets", () => {
    expect(isEmpty(new Map())).toBe(true);
    expect(isEmpty(new Map([["a", 1]]))).toBe(false);
    expect(isEmpty(new Set())).toBe(true);
    expect(isEmpty(new Set([1]))).toBe(false);
  });

  it("ignores constructor on a prototype object", () => {
    function Foo() {}
    Foo.prototype = { constructor: Foo };
    expect(isEmpty(Foo.prototype)).toBe(true);
    Foo.prototype.greet = () => "hi";
    expect(isEmpty(Foo.prototype)).toBe(false);
  });
});
```

没有 `isPrototype` 分支时，最后一个测试会失败，因为 `{ constructor: Foo }` 有一个自有的可枚举键。这里每个用例的结果都和 Lodash 4.17.21 一致。

</details>

运行：

```sh
npm test
npm run typecheck
```

预期结果：`Test Files  19 passed (19)` 和 `Tests  76 passed (76)`；typecheck 退出码为 0。

### 学习要点

- `isEmpty` 问的是“里面有没有东西？”，不是“是不是 falsey？”。数字和布尔值总是空的，`"0"` 不是空的，Map 和 Set 看 `size`，其他对象看自有的可枚举字符串键。
- `isEmpty` 只对已知的列表类型（数组、字符串、typed array、`arguments`、带 `splice` 的值）相信 `length`，因为普通对象也可能有一个叫 `length` 的字段。
- `value == null` 恰好对 `null` 和 `undefined` 为真。这是宽松相等最能准确表达意思的地方，`isNil` 把它包装起来，方便当 iteratee 使用。
- `for...in` 会访问继承的可枚举键，所以判断自有键需要 `hasOwnProperty`。`for...in` 和 `Object.keys` 都看不到 symbol 键和不可枚举属性。
- 在 `for...in` 里遇到第一个自有键就返回，可以回答“有没有任何键？”，而不用构造键数组。
- `isPrototype(value)`（`value === value.constructor.prototype`）让 Lodash 能特殊处理原型对象，忽略 `Foo.prototype = { constructor: Foo }` 产生的可枚举 `constructor`。
