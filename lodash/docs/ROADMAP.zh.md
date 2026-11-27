# Lodash 学习与构建路线图

从零实现 Lodash 的核心，目的是理解它内部怎么工作、为什么这样设计。

- **语言**：TypeScript。
- **参考源码**：Lodash 4.17.x 的 `lodash.js`（单文件，所有内部函数都能看到）。读单个函数时，也可以对照 GitHub 主分支上按函数拆分的模块。
- **测试**：Vitest。不需要 jsdom。
- **顺序**：按依赖关系排列，每一章只用到前面已经写好的部分。
- **推进方式**：每一章下的每一项是一个能运行、有测试的小版本。用 `task-mentor` 为一章或一项生成教学文档（`docs/chNN-<slug>.zh.md` / `.en.md`），代码在需要时再写进 `src/`。

## 阶段 A：基础（第 0–4 章）

### 第 0 章 工程搭建
- `package.json`、TypeScript、Vitest，入口文件 `src/index.ts`。

### 第 1 章 第一批函数和分层设计
- `chunk`、`compact`、`slice`。
- Lodash 的分层：公开函数负责参数检查和类型转换，`base*` 内部函数负责真正的算法（例如 `slice` 和 `baseSlice`）。
- 类型转换：`toInteger` / `toFinite` / `toNumber`。
- `guard` 参数：为什么 `_.map(arr, _.chunk)` 这种写法不会把 index 误当成 size。

### 第 2 章 类型判断
- `getTag`：`Object.prototype.toString` 和 `Symbol.toStringTag` 的坑。
- `isObject` 和 `isObjectLike` 的区别，`isPlainObject` 怎么判断原型。
- `isArrayLike`、`isLength`、`isArguments`、`isTypedArray`。
- `isEmpty`、`isNil`。

### 第 3 章 集合遍历
- `forEach` / `map` / `filter` / `reduce`，同时支持数组和对象。
- 两条路径：数组走 `arrayMap` 这类快速版本，对象走 `baseEach`（由 `createBaseEach` 生成）。
- `keys` 和 `keysIn` 的区别，`arrayLikeKeys` 怎么处理稀疏数组和 arguments。
- `return false` 提前退出循环。

### 第 4 章 路径
- `get` / `set` / `has` / `unset`。
- `stringToPath`：用正则解析 `'a[0].b["c"]'`，并用 `memoizeCapped` 缓存解析结果。
- `castPath`、`isKey`、`toKey`（`-0` 的处理）。
- `baseSet` 创建中间节点时，根据下一个 key 是不是数组下标（`isIndex`）来决定创建数组还是对象。

## 阶段 B：数据结构与深度算法（第 5–8 章）

### 第 5 章 缓存数据结构
- `ListCache`、`Hash`、`MapCache`、`Stack`、`SetCache`。
- 为什么 Lodash 要自己实现这些结构，而不是直接用 `Map`（兼容没有 `Map` 的旧环境，以及按数据量选择不同的存储方式）。
- 后面的 `isEqual`、`cloneDeep`、`uniq` 和 `memoize` 都建立在这一章上。

### 第 6 章 深比较 `isEqual`
- `baseIsEqualDeep` 的分派：`equalArrays`、`equalByTag`、`equalObjects`。
- `eq` 使用 SameValueZero：`NaN` 等于 `NaN`，`+0` 等于 `-0`。
- `equalByTag` 处理 Date、RegExp、Map、Set、TypedArray 和包装对象。
- `equalObjects` 比较 constructor。
- 用 `Stack` 处理循环引用。
- bitmask 标志：`COMPARE_PARTIAL_FLAG`（部分匹配，第 7 章的 `matches` 会用到）、`COMPARE_UNORDERED_FLAG`。

### 第 7 章 Iteratee 简写和集合函数
- `baseIteratee`：函数原样使用；字符串变成 `property`；数组变成 `matchesProperty`；对象变成 `matches`（基于 `baseIsMatch`）。
- 让 `map` / `filter` / `find` 支持简写。
- `groupBy` / `keyBy` / `countBy`，它们共用 `createAggregator`。
- `sortBy`：稳定排序和 `compareAscending`。
- `uniqBy`、`difference`、`intersection`：数组长度超过 200 时改用 `SetCache`（`LARGE_ARRAY_SIZE`）。

### 第 8 章 深拷贝 `cloneDeep` 和 `merge`
- `baseClone` 的 bitmask：`CLONE_DEEP_FLAG`、`CLONE_FLAT_FLAG`、`CLONE_SYMBOLS_FLAG`。
- `initCloneArray` / `initCloneByTag` / `initCloneObject`：保留原型，分别处理 Map、Set、Symbol 和 Buffer。
- 用 `Stack` 处理循环引用。
- 拷贝不了的值（函数、WeakMap、DOM 节点）怎么处理。
- `merge`：`baseMerge`、`assignMergeValue`，以及原型污染防护（`safeGet` 跳过 `__proto__`）。

## 阶段 C：函数工具（第 9–10 章）

### 第 9 章 `memoize`、`debounce` 和 `throttle`
- `memoize`：可替换的 `Cache`，`resolver` 决定缓存的 key。
- `once` / `before` / `after`。
- `debounce`：`leading` / `trailing` / `maxWait`，用 `remainingWait` 重新计算定时器，`cancel` / `flush`。
- `throttle` 其实就是设置了 `maxWait` 的 `debounce`。
- 用 Vitest 的 fake timers 测试和时间有关的代码。

### 第 10 章 `curry`、`partial` 和函数组合
- `createWrap` 和 bitmask：`bind`、`curry`、`partial`、`ary`、`rearg` 共用一个工厂函数。
- 占位符 `_`：`partial(fn, _, 2)`。
- `arity`：`curry` 怎么知道参数收集够了。
- `flow` / `flowRight`。
- 对比：用简单的闭包实现 `curry`，和 Lodash 的通用实现相比差在哪里。

## 阶段 D：链式调用与惰性求值（第 11–12 章）

### 第 11 章 链式调用
- `_(value)` 返回 `LodashWrapper`，`value()` 取出结果。
- 隐式链和显式链（`chain()`）的区别：为什么 `_([1,2]).first()` 直接返回值。
- `mixin`：把所有函数挂到 wrapper 的原型上。
- `__actions__`：链上的每一步怎样记录下来，最后再执行。

### 第 12 章 惰性求值
- `LazyWrapper` 和 shortcut fusion：`_(arr).map(f).filter(g).take(3)` 只遍历到拿够 3 个为止，不生成中间数组。
- `__iteratees__`、`__takeCount__`、`__dir__`（`reverse`）。
- 什么时候启用惰性求值（数组长度 ≥ 200），以及为什么不是所有情况都用。
- 写一个简单的 benchmark 对比两种方式。

## 阶段 E：收尾和深入专题（第 13 章）

### 第 13 章 收尾
- `runInContext`：为什么 Lodash 能创建一个新的、独立的 `_`。
- 模块化发布：`lodash`、`lodash-es`、按函数发布的包，以及 tree shaking。
- 深入专题（选做）：
  - `lodash/fp`：自动 curry、iteratee 放在第一个参数、不修改输入。
  - `_.template`：把模板字符串编译成函数（`Function` 构造器），以及它带来的安全问题。
