# 第 1 章 `reactive` 和 `effect`

这一章搭建能工作的最小响应式系统：`reactive()` 用 Proxy 包装一个对象，`effect()` 运行一个函数并记下它读取了哪些属性，写入其中某个属性时，这个函数会再次运行。参考的是 vuejs/core v3.5.46 的 `packages/reactivity/src/reactive.ts`、`baseHandlers.ts`、`dep.ts`、`effect.ts`、`warning.ts`，以及 `packages/shared/src/general.ts`。依赖的存储方式沿用 Vue 3.0 到 3.3 的做法：每个 key 一个 `Set`，我们对照 v3.2.47 的 `packages/reactivity/src/effect.ts` 来读这个设计。（3.4 把 `Set` 换成了 `Map<ReactiveEffect, number>`，3.5 换成了链表，第 16 章做这次重构。）每一项结束时都是一个能运行、测试通过的版本，后一项在前一项的基础上构建。

## 1.1 `reactive`：用 Proxy 拦截 `get` / `set`

### 目标与需求

作为 Vue 的使用者，我希望 `reactive(obj)` 返回一个和 `obj` 表现完全一样的对象，只是每一次读和写都经过 Vue 控制的代码。后面的几项就能在这些读写上挂接依赖追踪。

验收用例：

1. `reactive(raw)` → 一个新对象（`state !== raw`），`state.count` 读到的是 `raw.count`。
2. `state.count = 2` → `raw.count` 为 `2`；接着 `raw.count = 3` → `state.count` 为 `3`。
3. 在没有 `later` 的 `raw` 上执行 `state.later = 1` → `raw.later` 为 `1`。
4. 不可写的属性：`state.fixed = 2` → 抛出 `TypeError`，`raw.fixed` 不变。
5. `reactive([1, 2])` → `Array.isArray` 返回 `true`，`length` 为 `2`。

### 需求理解与分析

**前置知识。** 这一章默认你熟悉下面这些 JavaScript 基础。标「必须」的是读懂本项（1.1）的前提，其中 1.1 直接用到的部分，下面的「概念」段落会从头讲。标「稍后」的，等到所列的项第一次真正用到时再看也来得及，那一项也会讲。MDN 链接用来补课。

| 知识点 | 程度 | 用在哪里 | 参考 |
| --- | --- | --- | --- |
| Proxy：handler、trap、target | 必须 | 1.1 的全部 | [Proxy](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/Proxy) |
| `Reflect` | 必须 | 1.1 两个 trap 的函数体 | [Reflect](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/Reflect) |
| 严格模式；ES module 总是严格模式 | 必须 | 1.1 `set` trap 的返回值（用例 4） | [严格模式](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Strict_mode) |
| 属性描述符：`Object.defineProperty`、`writable`、`configurable` | 必须 | 1.1 用例 4 的测试；1.5 | [Object.defineProperty()](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/Object/defineProperty) |
| getter / setter 语法 | 稍后 | 1.3（`receiver`）、1.5 | [getter](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Functions/get) |
| `this` 的绑定规则、`Function.prototype.bind` | 稍后 | 1.3（`receiver`、runner） | [this](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Operators/this)、[bind()](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/Function/bind) |
| Proxy trap 的 `receiver` 参数 | 稍后 | 1.3 | [handler.get()](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/Proxy/Proxy/get) |
| `WeakMap`、`Map`、`Set` | 稍后 | 1.2 | [WeakMap](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/WeakMap)、[Map](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/Map)、[Set](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/Set) |
| ES module 的导入与 live binding | 稍后 | 1.3 | [import](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Statements/import) |
| 相等比较：`===`、SameValueZero、`Object.is` | 稍后 | 1.4 | [相等性判断](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Equality_comparisons_and_sameness) |

**`reactive` 对 Vue 的使用者意味着什么。** 你写下

```ts
const state = reactive({ count: 0 });
state.count++; // the template that shows `count` updates
```

然后把 `state` 当普通对象用。proxy 是原始对象之上的一层视图，不是副本。两者共享同一份存储，所以通过任何一方写入，另一方都能看到（用例 2 和 3）。但只有通过 proxy 的写入才会经过 Vue 的代码，直接写原始对象，Vue 看不到。所以 Vue 代码保留的是 proxy，原始对象用完就丢开。

这一项只实现「经过 Vue 的代码」这一部分。trap 把每个操作原样转发，所以 proxy 的行为和 target 完全一样。追踪在 1.3 项加入。

**概念：Proxy 和 trap。** 对一个对象的每个操作都会经过它的某个内部方法（internal method）：读属性是 `[[Get]]`，写属性是 `[[Set]]`，`in` 是 `[[HasProperty]]`，等等。Proxy 是这样一种对象：它的内部方法会调用你提供的函数，也就是 *trap*。Proxy 一共有 13 个 trap，每个内部方法对应一个。没有提供 trap 的操作，会直接转发给 *target*：

```ts
const target = { count: 0 };
const proxy = new Proxy(target, {
  get(t, key, receiver) {
    console.log("read", key);
    return Reflect.get(t, key, receiver);
  },
});
proxy.count; // logs "read count", returns 0
proxy.count = 1; // no `set` trap: forwarded, target.count is now 1
```

这一章用到 `get` 和 `set`。第 3 章再加上 `has`、`deleteProperty`、`ownKeys`。

**概念：`Reflect`。** 每个内部方法在 `Reflect` 上都有一个对应函数，执行默认行为，参数和 trap 相同。`Reflect.get(t, key, receiver)` 就是没有 proxy 时一次读取会做的事。`Reflect.set` 用返回 `true` 或 `false` 表示成败，而不是抛异常：

```ts
const frozen = Object.freeze({ a: 1 });
Reflect.set(frozen, "a", 2); // false, no exception
```

所以 `Reflect` 天然适合作为直通 trap 的函数体：把参数转发过去，把结果返回。

**`receiver`：先记住一句话。** `get` 和 `set` 的最后一个参数 `receiver` 是这次访问最初作用的对象，通常就是 proxy 本身。我们和原项目一样，把它原样传给 `Reflect.get` / `Reflect.set`。在这一项里它还不影响任何结果；1.3 项加上追踪之后，它决定 getter 内部的读取能不能被追踪，到时再详细讲。

**概念：`set` trap 的返回值与严格模式。** `set` trap 返回一个布尔值。返回 falsy 值表示赋值失败，在严格模式代码里引擎会抛出 `TypeError: 'set' on proxy: trap returned falsish for property 'fixed'`。ES module 总是严格模式，所以我们的代码、以及所有以 module 形式运行的 Vue 用户代码都会看到这个异常。这从两方面决定了 trap 的写法：

- 必须返回 `Reflect.set` 的结果。无条件返回 `true` 会掩盖真正的失败（用例 4 会抓住这一点）；什么都不返回（`undefined`）则会让每次赋值都抛异常。
- 通过 proxy 的写入失败时，失败方式和直接写原始对象完全一样。这正是透明包装的意义。

**概念：proxy 对 `Array.isArray` 和 `typeof` 是透明的。** 规范规定 `Array.isArray` 会穿透 proxy 去看它的 target，所以 `Array.isArray(reactive([]))` 为 `true`（用例 5）。proxy 的 `typeof` 就是它的 target 的 `typeof`。做类型判断的库面对响应式对象依然能正常工作。

**原项目怎样实现。** `packages/reactivity/src/reactive.ts`（v3.5.46）第 87–99 行和第 262–306 行，有删减：

```ts
export function reactive(target: object) {
  // if trying to observe a readonly proxy, return the readonly version.
  if (isReadonly(target)) {
    return target
  }
  return createReactiveObject(
    target,
    false,
    mutableHandlers,
    mutableCollectionHandlers,
    reactiveMap,
  )
}

function createReactiveObject(target, isReadonly, baseHandlers, collectionHandlers, proxyMap) {
  if (!isObject(target)) { /* dev warning */ return target }
  // target is already a Proxy, return it.
  if (target[ReactiveFlags.RAW] && !(isReadonly && target[ReactiveFlags.IS_REACTIVE])) {
    return target
  }
  // target already has corresponding Proxy
  const existingProxy = proxyMap.get(target)
  if (existingProxy) {
    return existingProxy
  }
  const targetType = targetTypeMap(toRawType(target))
  if (targetType === TargetType.INVALID) {
    return target
  }
  const proxy = new Proxy(
    target,
    targetType === TargetType.COLLECTION ? collectionHandlers : baseHandlers,
  )
  proxyMap.set(target, proxy)
  return proxy
}
```

剥掉所有检查，整个机制只有一行：`new Proxy(target, baseHandlers)`。周围的每个检查都属于后面某一项或某一章：

- `isObject`：1.4 项。
- `ReactiveFlags.RAW`、`proxyMap` 缓存、`readonly`：第 3 章。
- `targetTypeMap` 和处理 Map、Set 的 `collectionHandlers`：第 3 章（选做）。

handler 在 `packages/reactivity/src/baseHandlers.ts`。把 `BaseReactiveHandler.get`（第 55–134 行）和 `MutableReactiveHandler.set`（第 142–192 行）削到只剩骨架，它们是：

```ts
get(target, key, receiver) {
  // ...ReactiveFlags, array instrumentations
  const res = Reflect.get(target, key, isRef(target) ? target : receiver)
  // ...
  if (!isReadonly) {
    track(target, TrackOpTypes.GET, key)
  }
  // ...ref unwrapping, deep conversion
  return res
}

set(target, key, value, receiver) {
  let oldValue = target[key]
  // ...
  const result = Reflect.set(target, key, value, isRef(target) ? target : receiver)
  // ...trigger
  return result
}
```

也就是带 `receiver` 的 `Reflect.get`，以及返回结果的 `Reflect.set`。我们的 1.1 项正是这副骨架，只是还没有 `track` 和 `trigger`。

说一点历史。3.2 的 `baseHandlers.ts` 用工厂函数（`createGetter()`、`createSetter()`，v3.2.47 第 94 行和第 161 行）生成 handler，再放进一个对象字面量（`mutableHandlers`，第 225 行）。从 3.4 开始，handler 是 class 的实例：`BaseReactiveHandler` 持有 `get`，`MutableReactiveHandler` 和 `ReadonlyReactiveHandler` 继承它。推测：一套 class 继承让四种变体（reactive、readonly 及它们的 shallow 版本）共用同一个 `get`，两个标志存成字段，而工厂函数是把它们放在闭包里。

**边界情况与约束。**

- 原始值不能被 proxy：`new Proxy(1, {})` 会抛 `TypeError`。`reactive<T extends object>` 在编译期就排除了它们，但纯 JavaScript 调用方和 `any` 能漏过去，1.4 项加上运行时检查。
- 函数也是对象，所以这一项里 `reactive(fn)` 会 proxy 这个函数。1.4 项的 `isObject` 对函数返回 `false`，从那以后函数会带着警告原样返回，和原项目一致。
- 对同一个 `raw` 调用两次 `reactive`，会得到两个不同的 proxy。第 3 章加上 `reactiveMap` 缓存，让同一个对象总是得到同一个 proxy。
- proxy 必须遵守 target 的不变式（invariant）。比如对一个不可写、不可配置的属性，`get` 必须返回它的真实值。只用 `Reflect` 转发的 trap 自然满足这些要求。

**不在本节范围内。**

- 追踪和触发：1.2 项和 1.3 项。
- `has`、`deleteProperty`、`ownKeys`，以及深层（嵌套）响应：第 3 章。
- proxy 缓存、`readonly`、`shallowReactive`、`toRaw`：第 3 章。
- Map 和 Set：第 3 章（选做）。1.5 项会说明它们为什么需要单独的 handler。

**与当前代码的关系。** 第 0 章把 `src/reactivity/index.ts` 留成一个 `export {}` 占位文件。这一项用第一个真正的导出替换它。

### 设计与实现

**设计决定。**

- **两个文件，和原项目一样。** `reactive.ts` 放 API，并决定用哪个 handler；`baseHandlers.ts` 决定每个操作做什么。第 3 章会再加三种 handler 变体和 `collectionHandlers.ts`，到时这样的拆分能让 `reactive.ts` 保持精简。
- **handler 是 class 的实例，所有 proxy 共用。** `mutableHandlers` 是一个 `MutableReactiveHandler` 对象。它不保存任何与具体对象相关的状态：target 通过 trap 参数传进来，依赖则由 1.2 项存在一张单独的表里。所以一个 handler 可以服务任意多个 proxy，每个 proxy 不需要额外的内存。
- **暂时没有 `createReactiveObject`。** 只有一种变体时，它只是包着一行代码的函数。等第 3 章有四种变体共享这些检查时再抽出来。
- **返回类型是 `T`。** 原项目返回 `Reactive<T>`，这个类型会解包嵌套的 ref。ref 在第 4 章才出现。

**其他方案。**

- **直接在对象自身上定义访问器属性（Vue 2）。** 1.5 项把它和 Proxy 放在一起运行，展示它察觉不到哪些写入。
- **每次调用 `reactive()` 都新建一个 handler 对象，把状态放在它的闭包里。** 每个响应式对象都要多分配一个 handler，却换不来任何东西，因为 trap 本来就会收到 target。推测：Vue 一直使用共享的 handler，3.2 用工厂函数生成，3.4 起用 class 实例。

**与原项目的不同之处。** 没有 `createReactiveObject`，`new Proxy` 之前不做任何检查，返回类型是 `T`。只有一个 `MutableReactiveHandler` class，没有父类 `BaseReactiveHandler`。`Reflect.get` 和 `Reflect.set` 总是收到 `receiver`；原项目在 target 是 ref 时会换成 `target`（第 4 章）。

**容易踩的坑。**

- **trap 里的 `this` 是 handler，不是 proxy。** proxy 把 trap 当作 handler 的方法来调用，所以 class 的方法可以直接充当 trap。这也意味着 trap 里的 `this.something` 指的是 handler 的字段，就像原项目的 `this._isReadonly`。
- **在 trap 里通过 proxy 读取。** 在 `get` 里写 `receiver[key]` 会再次调用 `get`，一直递归到栈溢出。trap 内部请用 `target` 或 `Reflect`。
- **`set` 里写死 `return true`。** 一切看起来都正常，直到有人写入一个冻结的对象，失败就悄无声息了。用例 4 专门测这一点。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>vue/src/reactivity/baseHandlers.ts</code>（新建）</summary>

```ts
class MutableReactiveHandler implements ProxyHandler<object> {
  get(target: object, key: string | symbol, receiver: object): any {
    return Reflect.get(target, key, receiver);
  }

  set(
    target: object,
    key: string | symbol,
    value: unknown,
    receiver: object,
  ): boolean {
    return Reflect.set(target, key, value, receiver);
  }
}

export const mutableHandlers: ProxyHandler<object> =
  new MutableReactiveHandler();
```

两个 trap 都把一切原样转发，所以 proxy 和 target 的行为仍然完全一样。`receiver` 也原样传给 `Reflect`，它的作用在 1.3 项讲。`implements ProxyHandler<object>` 让 `tsc` 用标准库的定义检查 trap 的签名。`key` 是 `string | symbol`，因为引擎在调用 trap 之前会把每个属性 key 都转换掉：`arr[0]` 传进来是 `"0"`。给 `mutableHandlers` 显式标注类型，是为了不暴露这个 class：调用方看到的是一个 `ProxyHandler`，而不是一个可以被继承的 class。

</details>

<details>
<summary><code>vue/src/reactivity/reactive.ts</code>（新建）</summary>

```ts
import { mutableHandlers } from "./baseHandlers";

export function reactive<T extends object>(target: T): T {
  return new Proxy(target, mutableHandlers) as T;
}
```

`as T` 是必须的。`ProxyConstructor` 的声明是 `new <T extends object>(target: T, handler: ProxyHandler<T>) => T`，而 `mutableHandlers` 的类型是 `ProxyHandler<object>`，TypeScript 会把这个 `T` 推断成 `object`。于是 `new Proxy` 返回的是 `object`，去掉类型断言 `tsc` 会报 TS2322。原项目用了另一种方式避免类型断言：对外签名是一个重载 `reactive<T extends object>(target: T): Reactive<T>`，实现签名则是 `reactive(target: object)`。

</details>

<details>
<summary><code>vue/src/reactivity/index.ts</code>（修改）</summary>

```diff
@@ -1 +1 @@
-     export {};
+  1  export { reactive } from "./reactive";
```

第 0 章的占位文件变成这个 package 的公开导出列表。和原项目的 `packages/reactivity/src/index.ts` 一样，用的是显式列表。

</details>

<details>
<summary><code>vue/src/reactivity/__tests__/reactive.spec.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { reactive } from "../reactive";

describe("reactive", () => {
  it("returns a proxy that reads through to the target", () => {
    const raw = { count: 1 };
    const state = reactive(raw);
    expect(state).not.toBe(raw);
    expect(state.count).toBe(1);
  });

  it("writes through to the target in both directions", () => {
    const raw = { count: 1 };
    const state = reactive(raw);
    state.count = 2;
    expect(raw.count).toBe(2);
    raw.count = 3;
    expect(state.count).toBe(3);
  });

  it("adds new properties to the target", () => {
    const raw: Record<string, number> = {};
    const state = reactive(raw);
    state.later = 1;
    expect(raw.later).toBe(1);
  });

  it("keeps a failed write failing", () => {
    const raw = {} as { fixed: number };
    Object.defineProperty(raw, "fixed", { value: 1, writable: false });
    const state = reactive(raw);
    expect(() => {
      state.fixed = 2;
    }).toThrow(TypeError);
    expect(raw.fixed).toBe(1);
  });

  it("keeps an array an array", () => {
    const state = reactive([1, 2]);
    expect(Array.isArray(state)).toBe(true);
    expect(state.length).toBe(2);
  });
});
```

每个验收用例一个测试，顺序一致。第四个测试能抓住无条件返回 `true` 的 `set` trap：那样赋值会悄悄「成功」，`toThrow` 失败，而 `raw.fixed` 仍然是 `1`，证明这次写入根本没有发生。

</details>

运行：

```sh
cd vue
npm test
npm run typecheck
```

预期结果：`Test Files  2 passed (2)` 和 `Tests  8 passed (8)`（第 0 章的 3 个测试加上新增的 5 个）。`npm run typecheck` 退出码为 0。

### 学习要点

- Proxy 把对一个对象的每个操作（`[[Get]]`、`[[Set]]` 及其他内部方法）交给你提供的 trap 处理，没有 trap 的操作则转发给 target。`reactive` 只是 `new Proxy(target, handlers)`，`createReactiveObject` 里其余的部分都是检查。
- `Reflect.get` / `Reflect.set` 执行操作的默认行为，参数和 trap 相同。`Reflect.set` 用 `false` 而不是异常表示失败，所以透明的 trap 只需转发参数、返回结果。
- `set` trap 返回 falsy 值时，赋值在严格模式下会抛 `TypeError`，而 ES module 总是严格模式。应该返回 `Reflect.set` 的结果：不要返回 `true`（会掩盖失败），也不要什么都不返回（每次写入都会抛异常）。
- Vue 让同一类的所有 proxy 共用一个无状态的 handler 对象。target 作为 trap 参数传入，与对象相关的数据存在单独的表里，所以每个 proxy 除了自身之外没有额外的分配。
- `Array.isArray` 和 `typeof` 会穿透 proxy 看到它的 target。这是响应式对象能交给对 Vue 一无所知的代码使用的原因之一。

## 1.2 依赖怎么存：`targetMap` → Map → Set

### 目标与需求

作为 `track` 和 `trigger` 的作者，我需要一个存储结构，把每一对（对象，key）映射到读取过它的 effect。这样写入一个 key 时，正好能找到需要重新运行的 effect；一个对象不再被使用时，它的记录也随之消失。

验收用例：

1. 一个新的 target：`getDepFromReactive(target, "count")` → `undefined`。
2. `getOrCreateDep(target, "count")` → 一个空的 `Set`。再调用一次 → 同一个 `Set`，`getDepFromReactive(target, "count")` 也返回这个 `Set`。
3. 同一个 target 上的 key `a` 和 `b` → 两个不同的 `Set`，放在同一个 `Map` 里：`targetMap.get(target).size` 为 `2`。
4. 两个 target 上的同名 key → 两个不同的 `Set`。
5. symbol 类型的 key → 和字符串 key 一样能存能取。

### 需求理解与分析

**这个存储结构对 Vue 的使用者意味着什么。** 它看不见，但它决定了更新有多精确。假设两个组件读取了 `state.count`，第三个组件读取了 `state.name`。存储结构里是：

```
targetMap: WeakMap
  rawState ──> Map
                 "count" ──> Set { effectA, effectB }
                 "name"  ──> Set { effectC }
  rawUser  ──> Map
                 "id"    ──> Set { effectA }
```

写入 `state.name` 只会重新运行 `effectC`。依赖按属性记录，而不是按对象，所以组件只在它真正读取过的东西变化时才重新渲染。叶子上的每个 `Set` 叫作一个 *dep*。

**概念：`WeakMap`。** `WeakMap` 只接受对象作为 key（ES2023 起也接受未注册的 symbol），并且对 key 是*弱*引用：一个条目不会让它的 key 保持存活。当再也没有别的地方引用这个 key 对象时，垃圾回收器可以回收它，连同这个条目的 value：

```ts
const wm = new WeakMap<object, string>();
let obj: object | null = {};
wm.set(obj, "metadata");
obj = null; // the object and "metadata" can now both be collected
```

`WeakMap` 不能遍历，也没有 `size`，因为它的内容取决于 GC 什么时候运行。这是弱引用的代价。

这正是顶层该用的类型。组件创建的每个响应式对象都在 `targetMap` 里有一个条目。组件销毁后，如果没有人再引用它的状态对象，这个对象、它的 `Map` 和所有 `Set` 都可以被回收，不需要任何人去删除。如果顶层用普通的 `Map`，`targetMap` 会在页面整个生命周期里持有所有曾经变成响应式的对象。

但下面几层是强引用。每个 `Set` 强引用着它的 effect，所以只要 target 还活着，它列出的每个 effect 也都活着。这就是 effect 需要显式的 `stop`（第 2 章）、组件卸载时要统一停止它的 effect（`effectScope`，第 5 章）的原因。

**概念：每个 target 一个 `Map`，而不是普通对象。** `Map` 接受任何 key：symbol，以及像 `"__proto__"` 这样放在普通对象里会出问题的字符串。它也专为频繁的增加和查找设计。`Map` 用 SameValueZero 比较 key，所以 `1` 和 `"1"` 是不同的 key：

```ts
const m = new Map();
m.set("0", "a");
m.get(0); // undefined: the number 0 is not the string "0"
```

trap 不会遇到这个问题，因为引擎在调用 trap 之前会把每个属性 key 转换成字符串或 symbol（`list[0]` 传进来是 `"0"`）。但手动调用 `track` 或 `trigger` 的人，必须使用和 trap 相同的 key 类型。

**概念：每个 key 一个 `Set`，而不是数组。** `Set` 中每个成员只保存一次，并按插入顺序遍历。一个在一次运行中读取两次 `state.count` 的 effect 只被记录一次：

```ts
effect(() => {
  console.log(state.count, state.count * 2); // two reads, one dependency
});
```

如果用数组，这个 effect 会被 push 两次，每次写入运行两次。`Set` 的 `add`、`has`、`delete` 还都是 O(1)，第 2 章需要用 `delete` 去掉过期的依赖。

**原项目怎样实现。** v3.2.47 的 `packages/reactivity/src/effect.ts` 第 14–19 行声明了这个存储结构：

```ts
// The main WeakMap that stores {target -> key -> dep} connections.
// Conceptually, it's easier to think of a dependency as a Dep class
// which maintains a Set of subscribers, but we simply store them as
// raw Sets to reduce memory overhead.
type KeyToDepMap = Map<any, Dep>
const targetMap = new WeakMap<any, KeyToDepMap>()
```

`track`（第 213–223 行）按需填充它：

```ts
export function track(target: object, type: TrackOpTypes, key: unknown) {
  if (shouldTrack && activeEffect) {
    let depsMap = targetMap.get(target)
    if (!depsMap) {
      targetMap.set(target, (depsMap = new Map()))
    }
    let dep = depsMap.get(key)
    if (!dep) {
      depsMap.set(key, (dep = createDep()))
    }
    // ...add activeEffect to dep
```

注释讲明了这个设计选择。概念上 dep 是一个对象，一个「Dep class」；但直接存一个裸 `Set`，每个 dep 能省下一个对象，而只要有 effect 读过，每一对（对象，key）就有一个 dep。`createDep`（v3.2.47 的 `dep.ts`）就是 `new Set()` 加上两个数字字段 `w` 和 `n`，让 3.2 在 effect 重新运行时跳过多余的工作。第 2 章会讨论它；现在一个裸的 `new Set()` 就够了。

外面两层在 3.x 的各个版本里都没有变过。叶子上放的东西变过：

| 版本 | dep 是 |
| --- | --- |
| 3.0–3.3 | `Set<ReactiveEffect>`（3.2 加了 `w`/`n` 标记） |
| 3.4 | `Map<ReactiveEffect, number>`，数字是追踪 id |
| 3.5 | `Dep` class，指向一条由 `Link` 节点组成的双向链表 |

3.5 的 `dep.ts` 保留了同样的 `targetMap`（第 240 行）和同样结构的 `track`（第 262–284 行），只是把 `new Set()` 换成 `new Dep()`。3.5 还导出了 `getDepFromReactive`（第 391–397 行），一个只读的查找函数，供 `toRef` 的 `ObjectRefImpl` 使用（第 4 章）。我们的测试用它来查看存储结构，而不会创建条目。

**存储结构以原始对象为 key，而不是 proxy。** `get` 和 `set` trap 的第一个参数收到的是原始 `target`，存进 `targetMap` 的就是它。原始对象是唯一稳定的身份：在这一章里，对同一个 `raw` 调用两次 `reactive` 会得到两个 proxy，但它们共享同一组 dep，因为它们共享同一个原始对象。

**边界情况与约束。**

- 条目只增不减。一个变空的 `Set`（第 2 章会把 effect 移出去）会一直留在它的 `Map` 里。3.5 在 dep 的最后一个订阅者离开时把它从 map 中删除（`removeSub`）；我们的设计则一直保留，直到 target 被回收。
- 用户的对象完全看不到这个存储结构。`targetMap` 在 module 里，原始对象不会多出任何属性。

**不在本节范围内。**

- 由正在运行的 effect 写入存储（`track`），以及写入属性时从存储读取（`trigger`）：1.3 项。
- `ITERATE_KEY`，以及用于 `for...in` 和数组方法的其他特殊 key：第 3 章。
- 从 dep 中移除过期的 effect：第 2 章。`Dep` class 和链表：第 16 章。

**与当前代码的关系。** 新文件 `src/reactivity/dep.ts`。暂时没有地方导入它，1.3 项会在 trap 里调用它。

### 设计与实现

**设计决定。**

- **三层结构，每层用最合适的类型。** `WeakMap`：target 的记录随 target 一起消失；`Map`：任意属性 key、频繁增加；`Set`：每个 key 上每个 effect 只记录一次。
- **`getOrCreateDep(target, key)`。** 它是原项目 `track` 的前半段，抽成了单独的函数。这样这一项在 effect 还不存在时就能测试，1.3 项的 `track` 也只剩三行。
- **`getDepFromReactive(target, key)`。** 只读不建，沿用原项目的名字和签名。
- **暂时让 `Dep = Set<unknown>`。** 存储结构不关心存的是什么。等 `ReactiveEffect` 这个 class 存在了，1.3 项再把 `unknown` 收窄成 `ReactiveEffect`，这样就不用导入一个还没写出来的类型。
- **`targetMap` 从 `dep.ts` 导出（和 3.5 一样），但不从 package 的 `index.ts` 导出。** 测试直接从这个 module 导入它。

**其他方案。**

- **把 dep 存在对象自身上**，放在一个隐藏属性里，比如 Vue 2 的 `__ob__`。这会改动用户的对象（这个属性会出现在 `Object.getOwnPropertyNames` 里），在冻结或密封的对象上会失败，还要小心让它不可枚举。外部表则什么都不碰。
- **每个属性一个 dep，放在闭包里**，就像 Vue 2 的 `defineReactive`。只有每个属性都有自己的访问器可以形成闭包时才行得通。Proxy 的一个 handler 服务所有对象的所有属性，不存在每个属性一个的闭包，所以存储只能搬到一张外部表里。1.5 项会把两者放在一起展示。
- **一个扁平的 `Map`，用 `target + key` 作 key。** 对象没法转换成字符串 key，而两层结构还能让 `WeakMap` 一次性丢掉整个 target。
- **顶层用普通 `Map`。** 调试更方便（可以遍历），但会让每个响应式对象永远活着。

**与原项目的不同之处。** `getOrCreateDep` 是我们自己的函数，原项目把它内联在 `track` 里。dep 是一个裸 `Set`，没有 3.2 的 `w`/`n` 标记。

**容易踩的坑。**

- **在读取时创建条目。** 只在有 effect 需要记录时才调用 `getOrCreateDep`（1.3 项的 `track`）。如果每次通过 proxy 读取都调用它，存储结构就会塞满没人依赖的属性对应的空 `Set`。查看存储请用 `getDepFromReactive`。
- **以 proxy 为 key。** 如果一条代码路径调用 `track(receiver, key)`，另一条调用 `trigger(target, key)`，dep 就被分到了两个 key 下面，写入时谁也找不到。始终以原始 target 为 key，也就是 trap 收到的 `target`。
- **想查看整个 `WeakMap`。** `targetMap` 没有 `size`，也没法整体打印。这是有意的设计，一次查一个 target。
- **调用参数里的 `(depsMap = new Map())`。** 原项目在一个表达式里完成赋值并把值传进去。它是正确的，但容易误读成比较。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>vue/src/reactivity/dep.ts</code>（新建）</summary>

```ts
// The effects that depend on one key of one target. Item 1.3 narrows `unknown` to `ReactiveEffect`.
export type Dep = Set<unknown>;

type KeyToDepMap = Map<unknown, Dep>;

// target -> key -> dep
export const targetMap: WeakMap<object, KeyToDepMap> = new WeakMap();

export function getOrCreateDep(target: object, key: unknown): Dep {
  let depsMap = targetMap.get(target);
  if (!depsMap) {
    targetMap.set(target, (depsMap = new Map()));
  }
  let dep = depsMap.get(key);
  if (!dep) {
    depsMap.set(key, (dep = new Set()));
  }
  return dep;
}

export function getDepFromReactive(
  object: object,
  key: string | number | symbol,
): Dep | undefined {
  return targetMap.get(object)?.get(key);
}
```

`getOrCreateDep` 的函数体就是原项目 `track` 在加入 effect 之前的部分。`KeyToDepMap` 的 key 类型是 `unknown`（原项目是 `any`），因为第 3 章会在属性名之外加入 `ITERATE_KEY` 这样的 symbol key。`getDepFromReactive` 保留原项目较窄的 key 类型：它是面向属性 key 的公开查找函数。

</details>

<details>
<summary><code>vue/src/reactivity/__tests__/dep.spec.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { getDepFromReactive, getOrCreateDep, targetMap } from "../dep";

describe("dep storage", () => {
  it("has no dep for a key nobody depends on", () => {
    expect(getDepFromReactive({ count: 0 }, "count")).toBeUndefined();
  });

  it("creates one dep per target and key, then reuses it", () => {
    const target = { count: 0 };
    const dep = getOrCreateDep(target, "count");
    expect(dep).toBeInstanceOf(Set);
    expect(dep.size).toBe(0);
    expect(getOrCreateDep(target, "count")).toBe(dep);
    expect(getDepFromReactive(target, "count")).toBe(dep);
  });

  it("keeps the keys of one target in one map", () => {
    const target = { a: 1, b: 2 };
    const depA = getOrCreateDep(target, "a");
    const depB = getOrCreateDep(target, "b");
    expect(depA).not.toBe(depB);
    expect(targetMap.get(target)?.size).toBe(2);
  });

  it("separates the same key on different targets", () => {
    const one = { count: 0 };
    const two = { count: 0 };
    expect(getOrCreateDep(one, "count")).not.toBe(getOrCreateDep(two, "count"));
  });

  it("accepts symbol keys", () => {
    const key = Symbol("key");
    const target = { [key]: 1 };
    const dep = getOrCreateDep(target, key);
    expect(getDepFromReactive(target, key)).toBe(dep);
  });
});
```

这些测试依次覆盖验收用例 1–5。每个测试都新建自己的 target，所以 module 级共享的 `targetMap` 不会把状态从一个测试带到另一个测试。垃圾回收没有测试：不加 `--expose-gc` 就无法可靠地触发 GC 或掌握它的时机。`WeakMap` 这个类型本身就是保证。

</details>

运行：

```sh
cd vue
npm test
npm run typecheck
```

预期结果：`Test Files  3 passed (3)` 和 `Tests  13 passed (13)`。`npm run typecheck` 退出码为 0。

### 学习要点

- Vue 把依赖存成 `targetMap: WeakMap<target, Map<key, dep>>`，每个 dep 是读取过这个 key 的 effect 的集合。因为按属性追踪，写入 `state.name` 只会重新运行读取过 `name` 的 effect。
- `WeakMap` 弱引用它的 key，所以一个不再被其他地方引用的响应式对象，会和它所有的依赖记录一起被回收。代价是 `WeakMap` 不能遍历，也没有 `size`。
- 只有顶层是弱引用。每个 dep 强引用着它的 effect，所以在 target 仍然存活时，effect 需要显式的 `stop`（或 `effectScope`）才能被释放。
- 每个 key 一个 `Set`：一个 effect 不论读取这个 key 多少次都只记录一次，而且 `delete` 是 O(1)，后面清理过期依赖时要用到。
- `Map` 用 SameValueZero 比较 key，所以 `0` 和 `"0"` 是不同的 key。Proxy 的 trap 收到的 key 总是字符串或 symbol，手动调用 `track`/`trigger` 时也必须用同样的类型。
- Proxy 的 handler 由所有对象的所有属性共享，没有每个属性一个的闭包来存放 dep（Vue 2 的 `defineReactive` 就是这样存的）。这就是 Vue 3 需要一张以原始 target 为 key 的外部表的原因。

## 1.3 `ReactiveEffect`、`effect`、`track` 和 `trigger`

### 目标与需求

作为 Vue 的使用者，我希望 `effect(fn)` 立即运行 `fn`，并在 `fn` 读取过的响应式属性被写入时再次运行。这样，由状态派生出来的东西（DOM、日志、其他值）都能保持同步，而不需要我列出它的依赖。

验收用例：

1. `effect(fn)` → `fn` 立即被调用一次。
2. effect 读取 `state.count`；`state.count = 7` → effect 重新运行，看到 `7`。
3. 写入 effect 没有读取过的 key → effect 不重新运行。
4. 两个 effect 都读取 `state.count`；写入一次 → 两个都重新运行。
5. effect 从两个响应式对象分别读取 `first.name` 和 `last.name` → 写入任意一个都会重新运行。
6. 在任何 effect 之外读取 → 不创建 dep（`getDepFromReactive` 返回 `undefined`）。
7. effect 在 `state.later` 存在之前读取它；`state.later = 1` → effect 重新运行，看到 `1`。
8. `effect` 返回一个 runner：`runner.effect` 是一个 `ReactiveEffect`，`runner()` 重新运行函数并返回它的返回值，这个值反映当前的状态。
9. 函数抛出异常 → 异常从 `effect` 传出来，之后在 effect 之外的读取不会被追踪。
10. effect 读取 getter `state.double`，而 getter 内部通过 `this` 读取 `this.a`；`state.a = 2` → effect 重新运行，看到 `4`。

### 需求理解与分析

**`effect` 对 Vue 的使用者意味着什么。** `effect` 是 Vue 里几乎所有响应式功能底下的基本单元。组件的渲染运行在一个 `ReactiveEffect` 里（`setupRenderEffect`，第 9 章），`watch` 和 `watchEffect` 会创建一个（第 5 章），`computed` 的实现方式也一样（第 4 章）。直接从 `@vue/reactivity` 使用：

```ts
const state = reactive({ count: 0 });
effect(() => {
  console.log(`count is ${state.count}`); // logs "count is 0" right away
});
state.count++; // logs "count is 1"
```

没有人告诉这个 effect 它依赖 `count`，是它在读取的时候自己发现的。这就是 Vue 的核心思想：依赖在运行时自动收集，所以不会像手写的依赖列表那样过时。

**各部分怎样配合。** 整个机制靠一个 module 级变量 `activeEffect`，含义是「正在运行的 effect」：

```
effect(fn)
  └─ e.run()
       activeEffect = e
       fn()
         └─ state.count                  get trap
              └─ track(raw, "count")     targetMap[raw]["count"].add(e)
       activeEffect = undefined

state.count = 7                          set trap
  └─ trigger(raw, "count")
       └─ for each e in targetMap[raw]["count"]: e.run()   → back to the top
```

只有在有 effect 正在运行时，读取才会记录依赖。这就是用例 6：在顶层读取 `state.count` 什么也不会记录。

**概念：为什么一个全局的「当前 effect」是正确的。** JavaScript 在一个线程上一次只运行一段代码，`fn` 从头到尾同步运行。所以在 `fn` 运行期间，每一次 proxy 读取都来自 `fn`，或者来自 `fn` 调用的代码。一个 module 级变量就足以说明是谁在读取。1.3 项一次只处理一个 effect；在一个 effect 里启动另一个 effect（嵌套）需要保存并恢复之前的值，这是第 2 章的内容。

同样的道理也划定了界限：追踪只能看到同步运行期间的读取。

```ts
effect(async () => {
  await fetchSomething();
  state.count; // not tracked: run() returned and reset activeEffect long ago
});
```

Vue 的文档对 `watchEffect` 也是这样说的：它只追踪同步执行期间访问到的依赖。

**概念：ESM 的 live binding。** `effect.ts` 声明了 `export let activeEffect`，`dep.ts` 导入它。ES module 的导入是对导出方变量的实时只读视图，不是一份副本：

```ts
// counter.ts
export let count = 0;
export const inc = () => {
  count++;
};

// main.ts
import { count, inc } from "./counter";
inc();
console.log(count); // 1: the binding is live
count = 5; // TypeError: Assignment to constant variable. Imports are read-only
```

所以 `dep.ts` 里的 `track` 总能看到 `ReactiveEffect.run` 刚刚在 `effect.ts` 里设置的值，不需要 getter 函数，而且只有 `effect.ts` 能修改这个变量。原项目也是这样做的：3.5 是 `export let activeSub`，3.2 是 `export let activeEffect`。

**概念：用 `try` / `finally` 保护全局状态。** `run` 设置了 `activeEffect`，无论发生什么都必须把它清掉。如果 `fn` 抛出异常而跳过了重置，`activeEffect` 就会指向一个已经失败的 effect，之后应用里任何地方的读取都会订阅它。`finally` 在正常返回和抛出异常时都会执行（用例 9）。

**概念：带属性的函数。** `effect` 返回一个 *runner*：一个可以手动调用来重新运行 effect 的函数，它同时带着 effect 对象，即 `runner.effect`。两个细节：

```ts
const e = new ReactiveEffect(fn);
const unbound = e.run;
unbound(); // TypeError: `this` is undefined inside run()
const runner = e.run.bind(e); // `this` fixed to e
```

需要 `bind`，是因为 `run` 用到了 `this`。在 TypeScript 里，带属性的可调用对象用一个带调用签名的 interface 描述：`{ (): T; effect: ReactiveEffect }`。

**概念：TypeScript 的参数属性（parameter property）。** `constructor(public fn: () => T) {}` 一次完成字段的声明和赋值。它是 TypeScript 独有的语法，会生成代码，而不只是类型。Vitest 的转换器能编译它；Node 内置的类型剥离（`--experimental-strip-types`）则会拒绝它。Vue 的源码在同一个位置用了它。

**原项目怎样实现。** v3.2.47 的 `packages/reactivity/src/effect.ts` 就是我们参照的基于 Set 的版本。删减到这一项需要的部分：

```ts
export let activeEffect: ReactiveEffect | undefined         // line 48

export class ReactiveEffect<T = any> {                       // line 53
  constructor(public fn: () => T, public scheduler = null, scope?) { /* ... */ }

  run() {
    // ...
    try {
      this.parent = activeEffect
      activeEffect = this
      // ...
      return this.fn()
    } finally {
      // ...
      activeEffect = this.parent
      // ...
    }
  }
}

export function effect<T = any>(fn: () => T, options?) {   // line 170
  // ...
  const _effect = new ReactiveEffect(fn)
  // ...options
  if (!options || !options.lazy) {
    _effect.run()
  }
  const runner = _effect.run.bind(_effect) as ReactiveEffectRunner
  runner.effect = _effect
  return runner
}

export function triggerEffects(dep, debuggerEventExtraInfo?) {  // line 347
  // spread into array for stabilization
  const effects = isArray(dep) ? dep : [...dep]
  // ...
    triggerEffect(effect, debuggerEventExtraInfo)
}

function triggerEffect(effect, debuggerEventExtraInfo?) {        // line 365
  if (effect !== activeEffect || effect.allowRecurse) {
    // ...
    if (effect.scheduler) {
      effect.scheduler()
    } else {
      effect.run()
    }
  }
}
```

我们省略了什么，以及它们在哪里回来：

- `parent` 及其恢复（嵌套 effect）：第 2 章。3.5 改为把外层 effect 存在局部变量 `prevEffect` 里（`effect.ts` 第 173–188 行）。
- `effect !== activeEffect`（effect 不能触发自己）和 `allowRecurse`：第 2 章。
- `scheduler` 和 `stop`：第 2 章。`lazy`：3.5 的 `effect()` 已经没有 `lazy` 选项，总是立即运行，和我们的一样。
- `trigger` 对 `SET`、`ADD`、`DELETE`、`CLEAR` 几种类型的区分，以及先运行 computed 的 effect：第 3 章和第 4 章。
- `onTrack` / `onTrigger` 调试钩子：不在本路线图内。

3.5 的 `effect()`（第 484–505 行）多做了一件值得注意的事：如果第一次运行抛出异常，它会先调用 `e.stop()` 再重新抛出，这样出错的 effect 不会留在订阅里。我们到第 2 章才有 `stop`，所以抛出异常的 effect 会留在它抛出前已经访问到的 dep 里。

**历史：从函数到 class。** 在 Vue 3.0 里，effect *就是*一个函数。`createReactiveEffect` 为每个 effect 新建一个闭包，并把 `id`、`active`、`deps`、`options` 作为属性挂在它上面（v3.0.11 的 `effect.ts` 第 81–110 行）。3.2 在 commit 87f69fd「perf(reactivity): improve reactive effect memory usage (#4001)」中把它换成了 `ReactiveEffect` class。commit 信息里写着「Use class implementation for `ReactiveEffect`」，并报告「~17% less memory」。原因在于，class 把 `run` 和 `stop` 放在 prototype 上，所有 effect 共享；闭包版本则为每个 effect 新建一个函数和一组属性。

**命名：`activeEffect` 和 `activeSub`。** 3.5 把这个变量改名为 `activeSub`（`effect.ts` 第 39 行）。在 3.5 里，订阅 dep 的东西是一个 `Subscriber` interface，而 `ComputedRefImpl` 实现了它，却不是 `ReactiveEffect`。在我们的 Set 设计里，每个订阅者都是 `ReactiveEffect`，3.2 的 computed 内部也是包着一个 `ReactiveEffect`，所以我们沿用旧名字。

**为什么 `trigger` 先复制 `Set`。** 原项目的注释写着「spread into array for stabilization」。规范规定 `Set` 的遍历是实时的：遍历过程中加入的元素会被访问到，删掉再加回来的元素会被再次访问：

```ts
const set = new Set([1]);
for (const x of set) {
  if (x < 3) set.add(x + 1);
}
// visits 1, 2, 3
```

运行一个 effect 会重新追踪它，也就是往正在被遍历的那个 `Set` 里添加。现在对同一个 effect 来说这次 `add` 什么也不做；但如果一个 effect 创建了另一个读取同一个 key 的新 effect，循环就会访问到这个新 effect。到第 2 章，每次运行前把 effect 从它的 dep 中删掉、运行时再加回来，遍历实时的 `Set` 就永远不会结束。先复制只多花一个数组，却消除了这一整类问题。

**trap 里的顺序。** `get` 先读取，再追踪。`set` 先写入，再触发，因为重新运行的 effect 必须看到新值。如果先触发，每个 effect 都会对着旧状态重新运行。

**概念：`receiver` 与 getter 里的 `this`。** 1.1 项的两个 trap 一直把最后一个参数 `receiver` 原样传给 `Reflect`，有了追踪之后，这一点开始起作用。`receiver` 是这次访问最初作用的对象，通常就是 proxy 本身；`Reflect.get` 把它作为 getter 里的 `this`：

```ts
const state = reactive({
  a: 1,
  get double() {
    return this.a * 2;
  },
});
effect(() => {
  console.log(state.double); // tracks "double", and through `this`, "a" as well
});
state.a = 2; // logs 4
```

读取 `state.double` 时，`get` trap 先追踪 `double`，然后 `Reflect.get` 以 `this === state` 运行 getter，于是 `this.a` 也经过 proxy、被追踪。如果 trap 写成 `target[key]`（或者不传 `receiver`），getter 就以 `this === raw` 运行，`this.a` 绕过了 proxy，effect 只依赖 `double`。之后写入 `state.a` 什么都不会触发，因为 `double` 本身从来没有被写过（用例 10）。`receiver` 的其余部分（原型链上的 proxy、`ReactiveFlags.RAW`）在第 3 章讲。

**边界情况与约束。**

- 写入自己读取的数据的 effect 会无限循环：`effect(() => state.count++)` 读取 `count`（被追踪），写入它（触发），触发又在 effect 内部再次运行它，直到 `RangeError: Maximum call stack size exceeded`。第 2 章解决这个问题。
- 通过原始对象的读取不可见：`raw.count` 不经过 trap。
- 分支切换（`ok ? state.a : state.b`）会把旧分支的 dep 留在原处，所以 effect 在写入它已经不再读取的分支时仍会重新运行。第 2 章。
- 用例 7 能通过，是因为 `get` trap 对尚不存在的 key 也会运行。`state.later` 在值为 `undefined` 时就被追踪了，添加它的那次写入会触发。1.5 项会展示 Vue 2 做不到这一点。

**不在本节范围内。**

- 嵌套 effect、清理过期依赖、递归保护、`scheduler`、`stop`：第 2 章。
- `TrackOpTypes` / `TriggerOpTypes`、`ITERATE_KEY`、`shouldTrack` / `pauseTracking`：第 3 章。
- 把多次写入合并成一次重新运行：第 5 章的调度器，以及第 16 章的 `startBatch` / `endBatch`。

**与当前代码的关系。** 1.1 项的 trap 加上 `track` 和 `trigger` 调用。1.2 项的 `dep.ts` 加上 `track` 和 `trigger`，`Dep` 类型收窄为 `Set<ReactiveEffect>`。`effect.ts` 是新文件。

### 设计与实现

**设计决定。**

- **状态放在哪里。** 「谁在运行」是 `activeEffect`，`effect.ts` 里的一个 module 级变量。「谁依赖什么」是 `dep.ts` 里的 `targetMap`。effect 对象只保存它的 `fn`，还不记录自己的 dep；第 2 章加上这个列表，让 effect 能把自己从 dep 中移除。
- **文件划分和 3.5 一样。** `effect.ts` 负责运行 effect，`dep.ts` 负责存储和触发依赖。3.2 把 `track` 和 `trigger` 放在 `effect.ts` 里，3.5 把它们移到了 `dep.ts`。我们沿用 3.5 的布局，这样第 16 章的重构只改文件内容，不改文件边界。`dep.ts` 从 `effect.ts` 导入，`effect.ts` 暂时不从 `dep.ts` 导入任何东西。第 2 章会加上反方向的导入；这个循环依赖是安全的，因为两个 module 在顶层求值时都不会用到对方的绑定。
- **`track(target, key)` 和 `trigger(target, key)` 不带操作类型。** 原项目传入 `TrackOpTypes` / `TriggerOpTypes`，是因为 `trigger` 对新增和删除有不同的处理（`ITERATE_KEY`、数组的 `length`）。这里用不到，所以第 3 章在第一次用到它时再加这个参数。
- **`run` 把 `activeEffect` 重置为 `undefined`。** 在 effect 不能嵌套时这是正确的。第 2 章把它改成「恢复之前的 effect」。

**其他方案。**

- **显式的依赖列表**，比如 React 的 `useEffect(fn, [a, b])`，或 Vue 2 对字符串路径的 `watch`。它们很明确，但代码改了而没人更新列表时就会过时。自动收集是 Vue 的标志性选择。
- **把当前 effect 作为参数传递，而不是通过全局变量。** 这里做不到：读取是用户代码里的 `state.count`，属性访问没有地方放额外的上下文。module 状态是从 `effect` 通往 trap 的唯一途径。
- **把 effect 实现为带属性的函数（3.0），还是 class（3.2 起）。** 见上面的「历史」：class 更省内存，因为方法放在同一个 prototype 上。

**与原项目的不同之处。** 没有选项（`scheduler`、`onStop` 等），没有 `stop`，不支持嵌套，没有递归保护；第一次运行抛出异常时，effect 仍留在订阅里。`track` / `trigger` 没有操作类型参数。`trigger` 直接运行每个 effect，而不是经过 `triggerEffect` 或 3.5 的 `dep.trigger()` / `notify()`。

**容易踩的坑。**

- **在 `finally` 之外重置 `activeEffect`。** 在第一个异常出现之前一切正常；之后某处无关的读取就会订阅一个已经失败的 effect。用例 9 测试这一点。
- **先触发再写入。** effect 重新运行时看到的是旧值。症状看起来像「更新总是慢一拍」。
- **用 `target[key]` 代替 `Reflect.get(target, key, receiver)`。** 对数据属性两者返回同样的值，所以只读普通属性的测试都能通过。区别只出现在 getter 上：`this` 变成原始对象，getter 内部的读取就逃过了追踪。用例 10 测试这一点。
- **在 `trigger` 里遍历实时的 `Set`。** 这一章看起来没问题，到第 2 章就会卡死。先复制。
- **不 `bind` 就传出 `e.run`。** 只有单独调用 runner 时才会出错，以 `e.run()` 调用时不会。
- **期望 `await` 之后的读取被追踪。** 不会，这是设计如此。
- **写入自己读取的数据的 effect。** 在第 2 章加上保护之前，它会导致栈溢出。如果在 effect 里看到 `RangeError`，先找这个 effect 有没有写入它自己读取的 key。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>vue/src/reactivity/effect.ts</code>（新建）</summary>

```ts
export let activeEffect: ReactiveEffect | undefined;

export class ReactiveEffect<T = any> {
  constructor(public fn: () => T) {}

  run(): T {
    activeEffect = this;
    try {
      return this.fn();
    } finally {
      activeEffect = undefined;
    }
  }
}

export interface ReactiveEffectRunner<T = any> {
  (): T;
  effect: ReactiveEffect;
}

export function effect<T = any>(fn: () => T): ReactiveEffectRunner<T> {
  const e = new ReactiveEffect(fn);
  e.run();
  const runner = e.run.bind(e) as ReactiveEffectRunner<T>;
  runner.effect = e;
  return runner;
}
```

`activeEffect` 声明在作为它类型的 class 之前，这没有问题，因为类型是在整个文件范围内解析的。`run` 返回 `fn` 的返回值，runner 把它传出去（用例 8）；第 4 章的 `computed` 也依赖这个返回值。`effect` 就是去掉选项的 3.5 版本：运行一次，然后把 `run` 包装成 runner。需要 `as ReactiveEffectRunner<T>`，是因为 `bind` 返回的是普通函数类型，没有下一行才加上的 `effect` 属性。

</details>

<details>
<summary><code>vue/src/reactivity/dep.ts</code>（修改）</summary>

```diff
@@ -1,5 +1,7 @@
-     // The effects that depend on one key of one target. Item 1.3 narrows `unknown` to `ReactiveEffect`.
-     export type Dep = Set<unknown>;
+  1  import { activeEffect, type ReactiveEffect } from "./effect";
+  2
+  3  // The effects that depend on one key of one target
+  4  export type Dep = Set<ReactiveEffect>;
   5
   6  type KeyToDepMap = Map<unknown, Dep>;
   7
@@ -24,3 +26,21 @@
  26  ): Dep | undefined {
  27    return targetMap.get(object)?.get(key);
  28  }
+ 29
+ 30  export function track(target: object, key: unknown): void {
+ 31    if (activeEffect) {
+ 32      getOrCreateDep(target, key).add(activeEffect);
+ 33    }
+ 34  }
+ 35
+ 36  export function trigger(target: object, key: unknown): void {
+ 37    const dep = targetMap.get(target)?.get(key);
+ 38    if (!dep) {
+ 39      // never been tracked
+ 40      return;
+ 41    }
+ 42    // copy first: a running effect may add to this same Set
+ 43    for (const effect of [...dep]) {
+ 44      effect.run();
+ 45    }
+ 46  }
```

`track` 只在有 effect 运行时才创建条目，所以顶层的读取不会在存储里留下空 `Set`（用例 6）。`trigger` 读取存储但不创建任何东西：写入一个没人读过的 key 时找不到 dep，直接返回（用例 3）。`[...dep]` 这次复制就是原项目的「spread into array for stabilization」。`type ReactiveEffect` 是仅类型导入，编译时会被擦除；`activeEffect` 则是一个真正的 live binding。

</details>

<details>
<summary><code>vue/src/reactivity/baseHandlers.ts</code>（修改）</summary>

```diff
@@ -1,6 +1,10 @@
+  1  import { track, trigger } from "./dep";
+  2
   3  class MutableReactiveHandler implements ProxyHandler<object> {
   4    get(target: object, key: string | symbol, receiver: object): any {
-         return Reflect.get(target, key, receiver);
+  5      const res = Reflect.get(target, key, receiver);
+  6      track(target, key);
+  7      return res;
   8    }
   9
  10    set(
@@ -9,7 +13,9 @@
  13      value: unknown,
  14      receiver: object,
  15    ): boolean {
-         return Reflect.set(target, key, value, receiver);
+ 16      const result = Reflect.set(target, key, value, receiver);
+ 17      trigger(target, key);
+ 18      return result;
  19    }
  20  }
  21
```

两个 trap 传给 `track` 和 `trigger` 的都是原始的 `target`，从来不是 `receiver`，所以存储结构以原始对象为 key（1.2 项）。`trigger` 在 `Reflect.set` 之后，重新运行的 effect 才能看到新值。这个版本里每次写入都会触发，即使写入的是相同的值，或者写入失败。1.4 项加上条件。

</details>

<details>
<summary><code>vue/src/reactivity/index.ts</code>（修改）</summary>

```diff
@@ -1 +1,3 @@
   1  export { reactive } from "./reactive";
+  2  export { effect, ReactiveEffect, type ReactiveEffectRunner } from "./effect";
+  3  export { track, trigger } from "./dep";
```

和原项目的 `index.ts` 从 `effect.ts`、`dep.ts` 导出的名字相同。`activeEffect`、`targetMap`、`getOrCreateDep` 保持内部使用。

</details>

<details>
<summary><code>vue/src/reactivity/__tests__/effect.spec.ts</code>（新建）</summary>

```ts
import { describe, expect, it, vi } from "vitest";
import { getDepFromReactive } from "../dep";
import { effect, ReactiveEffect } from "../effect";
import { reactive } from "../reactive";

describe("effect", () => {
  it("runs the function once right away", () => {
    const fn = vi.fn();
    effect(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("runs again when a key it read is set", () => {
    const state = reactive({ count: 0 });
    let dummy;
    effect(() => {
      dummy = state.count;
    });
    expect(dummy).toBe(0);
    state.count = 7;
    expect(dummy).toBe(7);
  });

  it("does not run when a key it did not read is set", () => {
    const state = reactive({ count: 0, other: 0 });
    const fn = vi.fn(() => state.count);
    effect(fn);
    state.other = 1;
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("runs every effect that read the key", () => {
    const state = reactive({ count: 0 });
    let a, b;
    effect(() => {
      a = state.count;
    });
    effect(() => {
      b = state.count;
    });
    state.count = 1;
    expect([a, b]).toEqual([1, 1]);
  });

  it("tracks every reactive object it reads", () => {
    const first = reactive({ name: "Ada" });
    const last = reactive({ name: "Lovelace" });
    let full;
    effect(() => {
      full = `${first.name} ${last.name}`;
    });
    first.name = "Augusta";
    expect(full).toBe("Augusta Lovelace");
    last.name = "King";
    expect(full).toBe("Augusta King");
  });

  it("does not track reads outside an effect", () => {
    const raw = { count: 0 };
    const state = reactive(raw);
    void state.count;
    expect(getDepFromReactive(raw, "count")).toBeUndefined();
  });

  it("runs again when a key it read before it existed is added", () => {
    const state = reactive<Record<string, number>>({});
    let dummy;
    effect(() => {
      dummy = state.later;
    });
    expect(dummy).toBeUndefined();
    state.later = 1;
    expect(dummy).toBe(1);
  });

  it("returns a runner that runs the effect and returns its value", () => {
    const state = reactive({ count: 1 });
    const runner = effect(() => state.count * 2);
    expect(runner.effect).toBeInstanceOf(ReactiveEffect);
    expect(runner()).toBe(2);
    state.count = 5;
    expect(runner()).toBe(10);
  });

  it("stops tracking after the function throws", () => {
    const raw = { count: 0, other: 0 };
    const state = reactive(raw);
    expect(() =>
      effect(() => {
        void state.count;
        throw new Error("boom");
      }),
    ).toThrow("boom");
    void state.other;
    expect(getDepFromReactive(raw, "other")).toBeUndefined();
  });

  it("tracks the reads a getter makes through this", () => {
    const state = reactive({
      a: 1,
      get double() {
        return this.a * 2;
      },
    });
    let dummy;
    effect(() => {
      dummy = state.double;
    });
    state.a = 2;
    expect(dummy).toBe(4);
  });
});
```

十个测试依次对应验收用例 1–10。`void state.count` 执行一次读取，测试并不需要它的值，`void` 告诉 linter 这是有意的。用例 6 和 9 用原始对象去存储里查找，这同时也确认了追踪以原始对象为 key，而不是 proxy。在用例 9 中，如果 `run` 里没有 `finally`，`activeEffect` 会一直指向抛出异常的 effect，顶层对 `other` 的读取就会创建一个 dep。用例 10 的 getter 写在对象字面量里，通过 `this` 读取 `a`。把 `baseHandlers.ts` 里的 `Reflect.get(target, key, receiver)` 换成 `target[key]`，这个测试就会失败：`dummy` 停在 `2`。

</details>

运行：

```sh
cd vue
npm test
npm run typecheck
```

预期结果：`Test Files  4 passed (4)` 和 `Tests  22 passed (22)`。`npm run typecheck` 退出码为 0。

### 学习要点

- Vue 自动收集依赖。`ReactiveEffect.run` 设置 module 级的 `activeEffect`，`get` trap 里的 `track` 把这个 effect 加入被读取 key 的 dep，`set` trap 里的 `trigger` 重新运行这个 dep 里的每个 effect。
- 一个全局的「当前 effect」之所以正确，是因为 JavaScript 在一个线程上同步运行 `fn`。也正因如此，effect 里 `await` 之后的读取永远不会被追踪。
- ES module 的 `export let` 对导入方是实时的只读绑定。`dep.ts` 总能看到 `effect.ts` 刚刚设置的 `activeEffect`，而且只有 `effect.ts` 能修改它。
- 在 `finally` 里恢复全局状态。否则一个抛出异常的 effect 会让 `activeEffect` 一直指向它自己，任何地方无关的读取都会开始订阅它。
- `Set` 的遍历是实时的：循环中加入的元素会被访问到。`trigger` 在运行可能往 dep 里添加东西的 effect 之前，先复制一份（`[...dep]`，原项目称之为「for stabilization」）。
- 先写入，再触发；先读取，再追踪。重新运行的 effect 必须看到新的状态。
- `receiver` 参数会成为 getter 和 setter 里的 `this`。把它传给 `Reflect.get`，getter 自己的读取就会留在 proxy 上，从而能被追踪；`target[key]` 会让 getter 悄悄地对着原始对象运行，effect 漏掉 getter 内部的依赖。
- Vue 3.2 把 effect 从每个 effect 一个闭包改成了 `ReactiveEffect` class（#4001），内存减少约 17%，因为方法放在一个共享的 prototype 上，而不是为每个 effect 新建一份。

## 1.4 `shared/` 里的第一批工具函数：`isObject` 和 `hasChanged`

### 目标与需求

作为 Vue 的使用者，我希望 `reactive(1)` 带着清楚的开发警告返回它的参数，而不是崩溃；我还希望给属性写入它已有的值（包括 `NaN`）时，什么都不会重新运行。这样错误能被看到，多余的写入也不产生开销。

验收用例：

1. `isObject` → 对 `{}`、`[]`、`new Map()` 返回 `true`；对 `null`、`1`、`"a"`、`undefined`、`() => {}` 返回 `false`。
2. `hasChanged(1, 1)` → `false`，`(1, 2)` → `true`，`(NaN, NaN)` → `false`，`(0, -0)` → `true`。同一个对象 → `false`；两个不同的 `{}` → `true`。
3. `reactive(1 as any)` → `1`，`console.warn` 收到 `"[Vue warn] value cannot be made reactive: 1"`。`reactive(Symbol("s") as any)` → 原来的 symbol，警告为 `"...: Symbol(s)"`，不抛异常。
4. `state.count` 已经是 `1` 时执行 `state.count = 1` → effect 不重新运行。
5. `state.value` 已经是 `NaN` 时执行 `state.value = NaN` → effect 不重新运行。
6. `state.value` 是 `0` 时执行 `state.value = -0` → effect 重新运行。
7. 写入不可写属性失败 → `TypeError`，effect 不重新运行。
8. 新的 `shared` 目录能作为 module 加载（第 0 章的目录测试把它加进列表）。

### 需求理解与分析

**这两道检查对 Vue 的使用者意味着什么。** 一道检查 `reactive` 的输入，另一道决定一次写入算不算数。

```ts
const state = reactive({ count: 1, price: NaN });
state.count = 1; // same value: no re-render
state.price = Number("abc"); // NaN again: no re-render
reactive(42); // dev: "[Vue warn] value cannot be made reactive: 42", returns 42
```

没有第二道检查，每次写入都会重新运行所有依赖它的 effect，在组件里就是一次重新渲染。在每次输入事件或定时器里赋同样值的代码，会白白渲染。

**概念：`typeof` 告诉我们什么。** `typeof null` 是 `"object"`，这是 JavaScript 第一个版本留下的 bug，永远无法修复。函数的 `typeof` 是 `"function"`，不是 `"object"`。所以原项目的检查是：

```ts
val !== null && typeof val === "object";
// {} [] new Map() → true; null, 1, "a", undefined → false; () => {} → false
```

函数通不过这个检查，所以 Vue 从不把函数变成响应式。返回类型 `val is Record<any, any>` 是一个类型谓词（type predicate）：在 `if (isObject(x))` 之后，TypeScript 把 `x` 当作对象。

**概念：三种相等。**

| 两个值 | `===` | SameValueZero（`Map` 的 key、`includes`） | `Object.is`（SameValue） |
| --- | --- | --- | --- |
| `NaN`、`NaN` | `false` | `true` | `true` |
| `0`、`-0` | `true` | `true` | `false` |
| 同一个对象 | `true` | `true` | `true` |
| 两个 `{}` | `false` | `false` | `false` |

`===` 不适合判断变化，因为 `NaN !== NaN`：在 `NaN` 上再写一次 `NaN` 总会被当作变化。`Object.is` 认为 `NaN` 等于它自己。它还能区分 `0` 和 `-0`，这样做说得通，因为两者可能产生不同的结果：`1 / 0` 是 `Infinity`，`1 / -0` 是 `-Infinity`。三种比较对对象都按引用比较，所以赋一个内容相同的新对象也算变化。

**`hasChanged` 的历史。** Vue 3.0 手写了 NaN 的情况（v3.0.11 的 `packages/shared/src/index.ts` 第 145 行）：

```ts
export const hasChanged = (value: any, oldValue: any): boolean =>
  value !== oldValue && (value === value || oldValue === oldValue)
```

`value === value` 只有对 `NaN` 才为 false，所以这句的意思是「不相等，除非两者都是 `NaN`」。它把 `0` 和 `-0` 视为相同。2021 年 7 月，在 3.2 发布之前，commit 65f82ce9「chore(shared): remove extra NaN logic (#3837)」把它换成了 `!Object.is(value, oldValue)`。这个 commit 标注为 chore，但它也改变了行为：从 `0` 改成 `-0` 开始会触发更新。commit 里没有讨论这一点。推测：维护者认为这无害，或者更正确。Vue 2.7 的 `hasChanged`（`src/shared/util.ts`）是手写的 `Object.is` polyfill，所以现在两个版本的行为一致。

**概念：模板字符串里的 symbol。** 模板字符串用 ToString 转换它的值，而 ToString 遇到 symbol 会抛异常。`String()` 对 symbol 有特殊处理：

```ts
const s = Symbol("s");
`${s}`; // TypeError: Cannot convert a Symbol value to a string
String(s); // "Symbol(s)"
```

这就是原项目的警告写成 `` `value cannot be made reactive: ${String(target)}` `` 的原因。没有 `String()`，一条关于错误参数的开发警告本身就会崩溃。用例 3 专门加了一个 symbol 来抓这个问题。

**概念：`console` 是宿主 API。** ECMAScript 并没有定义 `console`，是浏览器和 Node 按照 WHATWG Console Standard 提供的。TypeScript 的 `lib: ["ES2022"]` 只声明 ECMAScript 的内容，而第 0 章有意不加 `"DOM"`。所以 `warning.ts` 里的 `console.warn` 会让 `tsc` 报 TS2584（"Cannot find name 'console'... try changing the 'lib' compiler option to include 'dom'"）。Vitest 不检查类型，所以测试照样通过，只有 `npm run typecheck` 会报出来。「设计与实现」一节决定怎么修。

**原项目怎样实现。** `packages/shared/src/general.ts`（v3.5.46）第 53–54 行和第 150–151 行：

```ts
export const isObject = (val: unknown): val is Record<any, any> =>
  val !== null && typeof val === 'object'

export const hasChanged = (value: any, oldValue: any): boolean =>
  !Object.is(value, oldValue)
```

`packages/reactivity/src/warning.ts` 全文：

```ts
export function warn(msg: string, ...args: any[]): void {
  console.warn(`[Vue warn] ${msg}`, ...args)
}
```

`runtime-core` 有自己更丰富的 `warn`，会附上组件栈。`reactivity` 用不了它，因为 `reactivity` 不能导入 `runtime-core`（第 0 章的导入方向），所以它自己留了这个小版本。

`createReactiveObject` 首先检查输入（`reactive.ts` 第 269–278 行）：

```ts
if (!isObject(target)) {
  if (__DEV__) {
    warn(`value cannot be made ${isReadonly ? 'readonly' : 'reactive'}: ${String(target)}`)
  }
  return target
}
```

第 0 章的 `__DEV__` 开关意味着这段消息文本会从生产构建中删除。在生产环境里，`reactive(1)` 静默地返回 `1`。

再看 `MutableReactiveHandler.set`（`baseHandlers.ts` 第 148 行和第 174–191 行），删去了后面章节的部分：

```ts
let oldValue = target[key]
// ...toRaw, ref handling
const hadKey = isArrayWithIntegerKey ? Number(key) < target.length : hasOwn(target, key)
const result = Reflect.set(target, key, value, isRef(target) ? target : receiver)
// don't trigger if target is something up in the prototype chain of original
if (target === toRaw(receiver) && result) {
  if (!hadKey) {
    trigger(target, TriggerOpTypes.ADD, key, value)
  } else if (hasChanged(value, oldValue)) {
    trigger(target, TriggerOpTypes.SET, key, value, oldValue)
  }
}
return result
```

我们现在采用其中三点：

1. `oldValue` 在写入*之前*从 `target[key]` 读取。如果在写入之后读，它总是等于新值，什么都不会触发。
2. 从原始 `target` 读取，而不是 `receiver`。通过 proxy 读会经过 `get` trap 并被追踪，于是一个写入某个 key 的 effect，仅仅因为写入就订阅了这个 key。
3. 只有 `result` 为 true 时才触发。写入失败什么都没有改变，就不该重新运行 effect（用例 7）。

另外两点留到第 3 章：`target === toRaw(receiver)`（通过另一个对象的原型链到达这个 proxy 的写入），以及 `hadKey` / `ADD`。

**边界情况与约束。**

- 在这一章里，新增一个值为 `undefined` 的 key 不会触发。`oldValue` 是 `undefined`（key 不存在），`value` 也是，所以 `hasChanged` 认为没有变化，尽管 `"later" in state` 从 `false` 变成了 `true`。原项目用 `hadKey` 处理这种情况：新增 key 总是一次 `ADD`，与值无关。第 3 章加上它。
- 读取 `state.list.length` 的 effect 看不到 `state.list.push(1)`。引擎先设置下标 `0`，这一步已经扩展了 `length`，所以随后对 `length` 的写入看不到变化。第 3 章处理数组（整数 key 上的 `ADD` 会触发 `length`）。
- 用对象替换它自己（`state.obj = state.obj`）不会触发；修改嵌套对象也不算对它父对象的写入。深层响应在第 3 章。

**不在本节范围内。**

- `hadKey`、`TriggerOpTypes.ADD`、`toRaw(receiver)`：第 3 章。
- `createReactiveObject` 里的其他输入检查（已经是 proxy、`ReactiveFlags.SKIP` / `markRaw`、不可扩展的对象、`targetTypeMap`）：第 3 章。

**与当前代码的关系。** 第 0 章说过 `shared/` 会在第 1 章出现，这一项创建 `src/shared/`。1.1 项的 `reactive` 加上输入检查，1.3 项的 `set` trap 加上触发条件。第 0 章的目录测试把 `shared` 加进列表。

### 设计与实现

**设计决定。**

- **`src/shared/index.ts`，一个文件。** 原项目的 `shared` package 把工具函数分散在多个文件里（`general.ts`、`patchFlags.ts` 等），由 `index.ts` re-export。我们先用一个文件，等它变大了再拆。
- **`warn` 放在 `src/reactivity/warning.ts`。** 沿用原项目的文件和文本，包括 `[Vue warn]` 前缀，这样消息和 Vue 用户看到的一样。
- **输入检查放在 `reactive` 里。** 等 `readonly` 和各个 shallow 变体共用它时，第 3 章再把它移进 `createReactiveObject`，也就是原项目放它的地方。
- **`set` 在 `result && hasChanged(value, oldValue)` 时触发。** `oldValue` 在写入之前从原始 target 读取。
- **在 `global.d.ts` 里最小化地声明 `console`。** 新加的是一个只含 `warn` 的 `interface Console`，以及 `declare var console: Console`。

**`console` 类型的其他方案。**

- **在 `lib` 里加上 `"DOM"`。** 只需要一个词，但 `reactivity/` 里的 `document`、`window` 也能通过类型检查了，这正是第 0 章有意避免的。
- **安装 `@types/node`。** Vue 根目录的配置就是这样做的（`"types": [..., "node"]`）。它会增加一个依赖，还会把 `process`、`Buffer` 这样的 Node 全局变量带进同样要在浏览器里运行的代码的类型里。
- **只声明我们用到的（采用）。** 它保留了第 0 章的防线，也不需要安装任何东西。声明成 `interface` 是关键。等第 6 章加上 `"DOM"` 时，lib.dom 自己的 `interface Console` 会和我们的合并（TypeScript 会合并同名的 interface），它的 `declare var console: Console` 类型也完全相同，所以不会冲突。我们用 `tsc` 检查过：加不加 `"DOM"`，`skipLibCheck` 开或关，都没有错误。如果改用内联类型 `declare var console: { warn(...): void }`，就会和 lib.dom 的声明冲突：TS2403，"Subsequent variable declarations must have the same type"。而我们的 `skipLibCheck: true` 会把这个错误藏起来，因为它跳过所有 `.d.ts` 文件的类型检查，包括我们自己的 `global.d.ts`。

**与原项目的不同之处。** `shared` 只有一个文件。输入检查放在 `reactive` 而不是 `createReactiveObject` 里。`set` 没有 `hadKey`/`ADD`，也没有 `toRaw(receiver)` 检查。我们自己声明 `console`，而不是引入 DOM 或 Node 的类型。

**容易踩的坑。**

- **`typeof x === "object"` 而不检查 `x !== null`。** `null` 会通过，而 `new Proxy(null, ...)` 会抛异常。
- **用 `===` 判断变化。** 这样 `NaN` 总被当作变化。
- **在 `Reflect.set` 之后读取 `oldValue`。** `hasChanged` 就总是 false，什么都不会触发。测试能抓住，但调整代码顺序时很容易引入。
- **在警告里用模板字符串拼接任意值。** 在值是 symbol 之前都没问题。用 `String(value)`。
- **spy 了 `console.warn` 却不恢复。** 这个 spy 会泄漏到同一文件后面的测试里。在测试末尾调用 `mockRestore()` 就能解决。
- **类型错误时「测试照样通过」。** Vitest 只剥离类型，要运行 `npm run typecheck`。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>vue/src/shared/index.ts</code>（新建）</summary>

```ts
export const isObject = (val: unknown): val is Record<any, any> =>
  val !== null && typeof val === "object";

// Object.is: NaN is the same as NaN, but +0 and -0 differ
export const hasChanged = (value: any, oldValue: any): boolean =>
  !Object.is(value, oldValue);
```

这两个函数就是原项目的，只是换成了本仓库的引号风格。和 `general.ts` 一样用箭头函数常量。注释标出 `Object.is` 和 `===` 不同的两种情况。

</details>

<details>
<summary><code>vue/src/global.d.ts</code>（修改）</summary>

```diff
@@ -1,3 +1,9 @@
   1  // Compile-time constants, replaced by Vitest's `define` (see vitest.config.ts)
   2  declare var __DEV__: boolean;
   3  declare var __VERSION__: string;
+  4
+  5  // Host API, not part of ES2022. Merges with lib.dom's `Console` once ch. 6 adds "DOM".
+  6  interface Console {
+  7    warn(...data: any[]): void;
+  8  }
+  9  declare var console: Console;
```

这个文件没有 `import` 也没有 `export`，所以这些声明是全局的，第 0 章讲过。`warn(...data: any[])` 原样照抄 lib.dom 的签名，所以合并后的 interface 只有一个 `warn`，而不是两个重载。等代码用到别的方法时再往这里加。这个文件里的错误很容易被漏掉：`skipLibCheck: true` 会跳过所有 `.d.ts` 文件，所以 `tsc` 也不检查它。

</details>

<details>
<summary><code>vue/src/reactivity/warning.ts</code>（新建）</summary>

```ts
export function warn(msg: string, ...args: any[]): void {
  console.warn(`[Vue warn] ${msg}`, ...args);
}
```

原项目的文件，除了引号和分号外没有改动。`...args` 把额外的值作为单独的参数传给 `console.warn`，这样控制台可以把对象显示成可以展开的值，而不是字符串里的 `[object Object]`。

</details>

<details>
<summary><code>vue/src/reactivity/reactive.ts</code>（修改）</summary>

```diff
@@ -1,5 +1,13 @@
+  1  import { isObject } from "../shared";
   2  import { mutableHandlers } from "./baseHandlers";
+  3  import { warn } from "./warning";
   4
   5  export function reactive<T extends object>(target: T): T {
+  6    if (!isObject(target)) {
+  7      if (__DEV__) {
+  8        warn(`value cannot be made reactive: ${String(target)}`);
+  9      }
+ 10      return target;
+ 11    }
  12    return new Proxy(target, mutableHandlers) as T;
  13  }
```

`reactivity` 导入 `shared`，这是第 0 章允许的方向。消息文本和原项目在 `isReadonly` 为 false 时的一样。`return target` 把错误的参数原样交还而不是抛异常，和 Vue 的做法一致，这样一个错误不会搞垮应用的其他部分。

</details>

<details>
<summary><code>vue/src/reactivity/baseHandlers.ts</code>（修改）</summary>

```diff
@@ -1,3 +1,4 @@
+  1  import { hasChanged } from "../shared";
   2  import { track, trigger } from "./dep";
   3
   4  class MutableReactiveHandler implements ProxyHandler<object> {
@@ -8,13 +9,16 @@
   9    }
  10
  11    set(
-         target: object,
+ 12      target: Record<string | symbol, unknown>,
  13      key: string | symbol,
  14      value: unknown,
  15      receiver: object,
  16    ): boolean {
+ 17      const oldValue = target[key];
  18      const result = Reflect.set(target, key, value, receiver);
-         trigger(target, key);
+ 19      if (result && hasChanged(value, oldValue)) {
+ 20        trigger(target, key);
+ 21      }
  22      return result;
  23    }
  24  }
```

`target` 的类型改成 `Record<string | symbol, unknown>`（原项目的类型），这样 `target[key]` 才能通过类型检查。这个 class 仍然满足 `ProxyHandler<object>`，因为 TypeScript 对方法参数做双向协变（bivariant）检查。第 17 行在写入之前从原始对象读取旧值；第 19 行跳过写入失败和值未变的情况。

</details>

<details>
<summary><code>vue/src/shared/__tests__/index.spec.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { hasChanged, isObject } from "..";

describe("isObject", () => {
  it("is true for objects, arrays and collections", () => {
    expect(isObject({})).toBe(true);
    expect(isObject([])).toBe(true);
    expect(isObject(new Map())).toBe(true);
  });

  it("is false for null, primitives and functions", () => {
    expect(isObject(null)).toBe(false);
    expect(isObject(1)).toBe(false);
    expect(isObject("a")).toBe(false);
    expect(isObject(undefined)).toBe(false);
    expect(isObject(() => {})).toBe(false);
  });
});

describe("hasChanged", () => {
  it("compares with Object.is", () => {
    expect(hasChanged(1, 1)).toBe(false);
    expect(hasChanged(1, 2)).toBe(true);
    expect(hasChanged(NaN, NaN)).toBe(false);
    expect(hasChanged(0, -0)).toBe(true);
  });

  it("compares objects by identity", () => {
    const obj = {};
    expect(hasChanged(obj, obj)).toBe(false);
    expect(hasChanged({}, {})).toBe(true);
  });
});
```

验收用例 1 和 2。`".."` 导入的是这个目录的 `index.ts`，和第 0 章的测试导入各个 package 目录的方式一样。

</details>

<details>
<summary><code>vue/src/reactivity/__tests__/reactive.spec.ts</code>（修改）</summary>

```diff
@@ -1,4 +1,4 @@
-     import { describe, expect, it } from "vitest";
+  1  import { describe, expect, it, vi } from "vitest";
   2  import { reactive } from "../reactive";
   3
   4  describe("reactive", () => {
@@ -40,4 +40,18 @@
  40      expect(Array.isArray(state)).toBe(true);
  41      expect(state.length).toBe(2);
  42    });
+ 43
+ 44    it("returns a non-object as it is, with a warning", () => {
+ 45      const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
+ 46      expect(reactive(1 as any)).toBe(1);
+ 47      expect(spy).toHaveBeenCalledWith(
+ 48        "[Vue warn] value cannot be made reactive: 1",
+ 49      );
+ 50      const sym = Symbol("s");
+ 51      expect(reactive(sym as any)).toBe(sym);
+ 52      expect(spy).toHaveBeenLastCalledWith(
+ 53        "[Vue warn] value cannot be made reactive: Symbol(s)",
+ 54      );
+ 55      spy.mockRestore();
+ 56    });
  57  });
```

验收用例 3。`mockImplementation(() => {})` 让预期中的警告不出现在测试输出里，`mockRestore()` 把真正的 `console.warn` 放回去。`as any` 模拟 JavaScript 调用方，因为 TypeScript 会拒绝 `reactive(1)`。如果警告里少了 `String()`，symbol 那一行会在 `reactive` 内部抛异常，测试失败。

</details>

<details>
<summary><code>vue/src/reactivity/__tests__/effect.spec.ts</code>（修改）</summary>

```diff
@@ -95,3 +95,41 @@
  95      expect(getDepFromReactive(raw, "other")).toBeUndefined();
  96    });
  97  });
+ 98
+ 99  describe("set trap: when to trigger", () => {
+100    it("does not run effects when the value is the same", () => {
+101      const state = reactive({ count: 1 });
+102      const fn = vi.fn(() => state.count);
+103      effect(fn);
+104      state.count = 1;
+105      expect(fn).toHaveBeenCalledTimes(1);
+106    });
+107
+108    it("does not run effects when NaN is written again", () => {
+109      const state = reactive({ value: NaN });
+110      const fn = vi.fn(() => state.value);
+111      effect(fn);
+112      state.value = NaN;
+113      expect(fn).toHaveBeenCalledTimes(1);
+114    });
+115
+116    it("runs effects when 0 becomes -0", () => {
+117      const state = reactive({ value: 0 });
+118      const fn = vi.fn(() => state.value);
+119      effect(fn);
+120      state.value = -0;
+121      expect(fn).toHaveBeenCalledTimes(2);
+122    });
+123
+124    it("does not run effects when the write fails", () => {
+125      const raw = {} as { fixed: number };
+126      Object.defineProperty(raw, "fixed", { value: 1, writable: false });
+127      const state = reactive(raw);
+128      const fn = vi.fn(() => state.fixed);
+129      effect(fn);
+130      expect(() => {
+131        state.fixed = 2;
+132      }).toThrow(TypeError);
+133      expect(fn).toHaveBeenCalledTimes(1);
+134    });
+135  });
```

验收用例 4–7。每个测试用 `vi.fn` 计数运行次数：`1` 表示只有最初那一次。在 1.3 项无条件 `trigger` 的版本下，第一、第二和第四个测试都会数到 `2`。`-0` 的测试把 `Object.is` 引入的行为固定下来，如果有人改回 `===`，就会被发现。

</details>

<details>
<summary><code>vue/src/__tests__/index.spec.ts</code>（修改）</summary>

```diff
@@ -5,6 +5,7 @@
   5  import * as reactivity from "../reactivity";
   6  import * as runtimeCore from "../runtime-core";
   7  import * as runtimeDom from "../runtime-dom";
+  8  import * as shared from "../shared";
   9
  10  describe("project setup", () => {
  11    it("replaces __DEV__ with true under test", () => {
@@ -17,7 +18,13 @@
  18    });
  19
  20    it("has one loadable folder per official package", () => {
-         for (const mod of [reactivity, runtimeCore, runtimeDom, compilerCore]) {
+ 21      for (const mod of [
+ 22        shared,
+ 23        reactivity,
+ 24        runtimeCore,
+ 25        runtimeDom,
+ 26        compilerCore,
+ 27      ]) {
  28        expect(mod).toBeTypeOf("object");
  29      }
  30    });
```

验收用例 8。`shared` 加入第 0 章开始的这个列表，按依赖顺序从底层排起。数组在一行里放不下了，所以 Prettier 把它拆成了多行。

</details>

运行：

```sh
cd vue
npm test
npm run typecheck
```

预期结果：`Test Files  5 passed (5)` 和 `Tests  31 passed (31)`。`npm run typecheck` 退出码为 0。如果 `global.d.ts` 里没有 `console` 的声明，测试照样通过，只有 `tsc` 会报 TS2584。

### 学习要点

- `isObject` 是 `val !== null && typeof val === "object"`。检查 `null` 是为了绕开 JavaScript `typeof null === "object"` 的 bug；函数被排除，因为它的 `typeof` 是 `"function"`，所以 Vue 从不把函数变成响应式。
- Vue 用 `hasChanged = !Object.is(value, oldValue)` 判断一次写入算不算数。在 `NaN` 上再写 `NaN` 不会重新运行任何东西，而 `0` → `-0` 会。Vue 3.0 手写的 NaN 判断在 #3837 中被 `Object.is` 替换，这也让 ±0 开始被当作变化。
- `===` 认为 `NaN` 永远不等于自己；SameValueZero（`Map`、`includes`）认为 `NaN` 相等、`±0` 相等；`Object.is` 认为 `NaN` 相等、`±0` 不等。选用哪种比较要有意识地决定。
- 在 `set` trap 里，要在 `Reflect.set` 之前从原始 `target` 读取旧值，并且只在写入成功且值有变化时才触发。在写入之后读，什么都不会触发；通过 proxy 读，写入者会订阅自己写的 key。
- 模板字符串遇到 symbol 会抛异常，而 `String(symbol)` 没问题。格式化任意值的代码（比如警告）应该用 `String()`。
- `console` 是宿主 API，不属于 ECMAScript，所以 `lib: ["ES2022"]` 里没有它。只声明 `interface Console { warn }` 能把 DOM 类型挡在外面，而且之后能和 lib.dom 干净地合并，因为同名 interface 会合并。
- Vue 的开发警告放在 `__DEV__` 后面。在生产环境里 `reactive(1)` 静默返回 `1`，消息文本甚至不会出现在 bundle 里。

## 1.5 为什么 Vue 3 用 Proxy：`Object.defineProperty` 的局限

### 目标与需求

作为学习者，我想把 Vue 2 的 getter/setter 方案和我们的 Proxy 放在一起，用同样的 effect 运行，看清各自能察觉哪些写入，以及 Vue 3 为什么换掉了它。

验收用例：

1. 对象变成响应式时就已存在的 key：写入它 → 两个版本都重新运行各自的 effect。
2. 之后才添加的 key：写入它 → getter/setter 版本不重新运行；Proxy 版本重新运行。
3. `observe(obj)` 之后，自有属性 `count` 带有 `get` 访问器；`reactive(raw)` 之后，`raw.count` 仍是普通的数据属性 `{ value: 0, writable: true, enumerable: true, configurable: true }`。
4. `Object.defineProperty([], "length", { get })` → 抛出 `TypeError`。一个 `reactive` 数组：写入 `list[0]` → 读取 `list[0]` 的 effect 重新运行。
5. `Object.keys(new Map([["a", 1]]))` → `[]`。`new Proxy(new Map(...), {}).get("a")` → 抛出 `TypeError`。

### 需求理解与分析

**这次切换对 Vue 的使用者意味着什么。** Vue 2 的文档里有一节叫「检测变化的注意事项」（Change Detection Caveats），列出了 Vue 2 看不到的情况，以及绕过的办法：

```js
// Vue 2
this.user.age = 30; // not reactive if `age` wasn't in data() from the start
this.$set(this.user, "age", 30); // the workaround
this.items[0] = "x"; // not reactive
this.$set(this.items, 0, "x"); // or this.items.splice(0, 1, "x")
this.items.length = 0; // not reactive
```

在 Vue 3 里，这些都只是普通的赋值，`$set` / `Vue.set` 也不复存在了。这一项展示背后的机制原因。

**概念：访问器属性。** `Object.defineProperty` 把一个属性的值替换成一对 `get`/`set`：

```ts
const obj = { count: 0 };
let val = obj.count;
Object.defineProperty(obj, "count", {
  get() {
    console.log("read");
    return val;
  },
  set(v) {
    console.log("write");
    val = v;
  },
});
obj.count; // "read"
obj.count = 1; // "write"
obj.later = 1; // nothing: `later` is a new, ordinary data property
```

getter 和 setter 属于*某一个已经存在的属性*。还不存在的属性没有访问器，所以写入它不会运行任何 Vue 代码。上面那张清单里的每一条注意事项，根源都在这里。

**Vue 2 怎样实现。** vuejs/vue v2.7.16 的 `src/core/observer/index.ts`，`defineReactive`，第 128–210 行，有删减：

```ts
export function defineReactive(obj: object, key: string, val?: any, ...) {
  const dep = new Dep()
  const property = Object.getOwnPropertyDescriptor(obj, key)
  if (property && property.configurable === false) {
    return
  }
  // ...
  let childOb = shallow ? val && val.__ob__ : observe(val, false, mock)
  Object.defineProperty(obj, key, {
    enumerable: true,
    configurable: true,
    get: function reactiveGetter() {
      const value = getter ? getter.call(obj) : val
      if (Dep.target) {
        dep.depend()
        // ...childOb.dep.depend()
      }
      return value
    },
    set: function reactiveSetter(newVal) {
      const value = getter ? getter.call(obj) : val
      if (!hasChanged(value, newVal)) {
        return
      }
      // ...
      val = newVal
      childOb = shallow ? newVal && newVal.__ob__ : observe(newVal, false, mock)
      dep.notify()
    }
  })
}
```

和 1.2 项、1.3 项对比：

- **闭包里的 `const dep = new Dep()`。** 每个属性都有自己的一对访问器，所以每个属性都能把自己的 dep 放在一个局部变量里，不需要 `targetMap`。
- **`Dep.target`** 就是 Vue 2 的 `activeEffect`：当前正在运行的 watcher。
- **`hasChanged`** 守住写入，和 1.4 项一样。
- **`observe(val)`** 在定义属性时就急切地递归进入嵌套对象。创建响应式数据时会把整棵树预先走一遍。
- **`configurable === false` → 直接返回。** 无法重新定义的属性根本无法变成响应式。

新增 key 的绕行办法是同一个文件里的 `set` 函数（第 221 行）：它用 `defineReactive` 定义新属性，再通知存放在对象 `__ob__`（它的 `Observer`）上的第二个 dep。

数组在 `src/core/observer/array.ts` 里被特殊处理。Vue 2 不在下标上定义访问器，而是在数组和 `Array.prototype` 之间插入一个对象，它的七个变更方法（`push`、`pop`、`shift`、`unshift`、`splice`、`sort`、`reverse`）先调用真正的方法，再发出通知。所以 `items.push(x)` 是响应式的，`items[0] = x` 不是。推测：在每个下标上定义访问器，每个元素都要付出一对 getter/setter 的代价，而之后新增的下标依然不可见。

**概念：为什么 `length` 无法拦截。** 数组的 `length` 是一个不可配置的自有属性，所以无法被重新定义：

```ts
Object.defineProperty([], "length", { get: () => 0 });
// TypeError: Cannot redefine property: length
```

任何基于 `defineProperty` 的库都看不到 `arr.length = 0`。Proxy 把它看作一次普通的 `set`，key 是 `"length"`。

**概念：内部槽（internal slot）。** `Map` 把条目存在内部槽 `[[MapData]]` 里，而不是属性里。`Object.keys(map)` 是 `[]`，`defineProperty` 无处下手。Vue 2 对 `Map` 和 `Set` 完全没有响应式支持。

Proxy 能拦截方法*调用*，但单靠它解决不了问题。`proxy.get("a")` 通过 `get` trap 找到 `Map.prototype.get`，然后以 `this === proxy` 调用它。proxy 没有 `[[MapData]]` 槽，所以方法会抛异常：

```ts
const proxy = new Proxy(new Map([["a", 1]]), {});
proxy.get("a"); // TypeError: Method Map.prototype.get called on incompatible receiver #<Map>
```

这就是 Vue 3 有单独的 `collectionHandlers` 的原因：它们返回包装过的方法，在原始 map 上调用真正的方法，并在调用前后追踪或触发（第 3 章，选做）。

**概念：Proxy 拦截的是什么。** Proxy 拦截的是*对整个对象的操作*，而不是*属性*。一个 `set` trap 能看到每个 key，包括尚不存在的 key（用例 2）、下标（用例 4）和 `length`。加上更多 trap（第 3 章），它还能看到 `in`、`delete` 和 key 的枚举，这些都是访问器看不到的。而且因为 proxy 是一个单独的对象，原始对象保持原样（用例 3）：不会被装上访问器，也不会被加上 `__ob__`。

**Proxy 的代价。**

- **身份。** `reactive(raw) !== raw`。比较对象、或把对象用作 `Set` 成员或 `WeakMap` key 的代码，必须始终如一地使用同一个。第 3 章加上 `toRaw`，以及会同时查找两者的数组方法如 `includes`（`searchProxy`）。
- **无法 polyfill。** Proxy 无法用更早的语言特性模拟，所以 Vue 3 不支持没有 Proxy 的 IE11。
- **写原始对象不可见。** 对 `raw` 的写入绕过了 trap。Vue 2 的访问器装在对象自身上，所以通过任何引用的每一次写入都能被看到。

**边界情况与约束。** 我们的 Proxy 版本也还不完整。`delete`、`in`、`for...in`，以及 `push` 对 `length` 的影响，都要等到第 3 章。这一项要说明的是每种机制完整实现后*能*看到什么：访问器永远看不到新 key、`length` 或 Map 的条目，而第 3 章会让 Proxy 三者都能看到。

**不在本节范围内。** 完整的 Vue 2 observer：`__ob__`、`Vue.set` / `Vue.delete`、数组方法补丁、嵌套的 `observe`。Map 和 Set 的 handler：第 3 章（选做）。

**与当前代码的关系。** 这一项不添加源码，只添加一个测试文件。Vue 2 风格的版本复用了我们的 `ReactiveEffect`、`effect` 和 `activeEffect`，所以两边唯一的区别就是拦截机制。

### 设计与实现

**设计决定。**

- **在测试文件里写一个精简的 `defineReactive` 和 `observe`。** 大约 20 行。它们属于测试而不是 `src/`，因为它们是在演示一个被放弃的设计，而不是要发布的代码。
- **两边使用同一套 effect 机制。** Vue 2 风格的 getter 把 `activeEffect` 加入闭包里的 `Set`，setter 运行它的一份副本，和 1.3 项的 `track`、`trigger` 一样。两边用同一个 `hasChanged`。其他一切都相同，每个用例的区别只在于写入是怎样被拦截的。
- **dep 放在 getter 的闭包里，和 Vue 2 一样。** 这是和 1.2 项的对照。每个属性一对访问器，dep 自然就有了归宿；共享的 Proxy handler 则迫使我们用 `targetMap` 这张外部表。
- **平台事实直接测试。** `length` 不可配置、Map 没有自有 key，这些是 JavaScript 的性质，不是我们代码的性质，所以测试直接断言它们，不经过任何一种实现。

**与原项目的不同之处。** Vue 2 这一边省略了嵌套的 `observe`、`__ob__`、`Vue.set`、数组方法补丁，以及对已有 getter 和 setter 的支持（`property.get` / `property.set`）。这些都不改变访问器能察觉哪些写入。

**容易踩的坑。**

- **得出「Proxy 全面更好」的结论。** 它是用一组盲区换来了身份问题，而且无法 polyfill。Vue 3 为此付出了 `toRaw`、`markRaw` 和数组查找方法的改写（第 3 章）。
- **用一个裸 Proxy 测试 Map 支持，然后以为没问题。** `new Proxy(map, {})` 在第一次方法调用时就会抛异常。集合需要自己的 handler。
- **写原始对象还期望触发更新。** 用访问器时可以，用 Proxy 时不行。留着 proxy，丢开原始对象。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>vue/src/reactivity/__tests__/proxyVsDefineProperty.spec.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { hasChanged } from "../../shared";
import { activeEffect, effect, type ReactiveEffect } from "../effect";
import { reactive } from "../reactive";

// Vue 2's approach, cut down: a getter/setter per existing key, its dep kept in the closure
function defineReactive(obj: Record<string, any>, key: string): void {
  const dep = new Set<ReactiveEffect>();
  let val = obj[key];
  Object.defineProperty(obj, key, {
    enumerable: true,
    configurable: true,
    get() {
      if (activeEffect) dep.add(activeEffect);
      return val;
    },
    set(newVal) {
      if (!hasChanged(newVal, val)) return;
      val = newVal;
      for (const e of [...dep]) e.run();
    },
  });
}

function observe<T extends Record<string, any>>(obj: T): T {
  for (const key of Object.keys(obj)) {
    defineReactive(obj, key);
  }
  return obj;
}
```

`defineReactive` 保持了 Vue 2 的结构：`dep` 和 `val` 在闭包里，getter 记录正在运行的 effect，setter 检查 `hasChanged`、保存新值，然后运行 dep 的一份副本。`observe` 只遍历调用时已经存在的 key，新 key 恰恰就漏在这次遍历之外。

```ts
describe("Object.defineProperty vs. Proxy", () => {
  it("both see a write to a key that existed at the start", () => {
    const old = observe({ count: 0 });
    const proxied = reactive({ count: 0 });
    let a, b;
    effect(() => {
      a = old.count;
    });
    effect(() => {
      b = proxied.count;
    });
    old.count = 1;
    proxied.count = 1;
    expect([a, b]).toEqual([1, 1]);
  });

  it("only Proxy sees a property added later", () => {
    const old = observe<Record<string, number>>({});
    const proxied = reactive<Record<string, number>>({});
    let a, b;
    effect(() => {
      a = old.later;
    });
    effect(() => {
      b = proxied.later;
    });
    old.later = 1;
    proxied.later = 1;
    expect(a).toBeUndefined();
    expect(b).toBe(1);
  });

  it("defineProperty rewrites the object, Proxy leaves it alone", () => {
    const old = observe({ count: 0 });
    const raw = { count: 0 };
    reactive(raw);
    expect(Object.getOwnPropertyDescriptor(old, "count")).toHaveProperty("get");
    expect(Object.getOwnPropertyDescriptor(raw, "count")).toEqual({
      value: 0,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  });

  it("defineProperty cannot intercept an array's length; Proxy sees indices", () => {
    expect(() => Object.defineProperty([], "length", { get: () => 0 })).toThrow(
      TypeError,
    );

    const list = reactive([1, 2, 3]);
    let first;
    effect(() => {
      first = list[0];
    });
    list[0] = 10;
    expect(first).toBe(10);
  });

  it("Map entries are not properties, and Map methods need the raw Map", () => {
    const map = new Map([["a", 1]]);
    expect(Object.keys(map)).toEqual([]);

    const proxied = new Proxy(map, {});
    expect(() => proxied.get("a")).toThrow(TypeError);
  });
});
```

五个测试对应验收用例 1–5。第一个测试是对照组：它表明 Vue 2 这一边对已知的 key 是正常工作的，所以第二个测试的失败是因为新 key，而不是辅助函数写坏了。在第二个测试里，`old.later = 1` 创建的是一个普通数据属性，所以尽管 effect 运行过一次、读取过 `later`，`a` 仍然是 `undefined`。最后一个测试用的是裸的 `new Proxy(map, {})` 而不是 `reactive`，所以第 3 章给 `reactive` 加上集合 handler 之后，它依然成立。

</details>

运行：

```sh
cd vue
npm test
npm run typecheck
```

预期结果：`Test Files  6 passed (6)` 和 `Tests  36 passed (36)`。`npm run typecheck` 退出码为 0。

### 学习要点

- `Object.defineProperty` 通过 getter/setter 拦截某一个*已经存在的*属性。之后新增的属性是普通属性，不可见，这就是 Vue 2 需要 `Vue.set` / `this.$set` 的原因。
- 数组的 `length` 不可配置，`Map` 的条目存放在内部槽 `[[MapData]]` 里，所以两者都无法用访问器拦截。Proxy 把 `length` 看作一次普通的 `set`。
- Proxy 拦截的是对整个对象的操作，所以一个 `set` trap 能看到每个 key，包括新 key 和数组下标，而原始对象保持原样。
- 通过裸 Proxy 调用 Map 和 Set 的方法会抛出「incompatible receiver」，因为 proxy 没有那个内部槽。Vue 3 需要单独的集合 handler，在原始对象上调用这些方法。
- Vue 2 把每个属性的 dep 放在它的访问器的闭包里。Proxy 的 handler 由所有对象的所有属性共享，所以 Vue 3 把 dep 移到了 `targetMap` 这张外部表里。
- Proxy 也有代价：`proxy !== raw` 带来的身份问题，写原始对象不会被察觉，而且无法 polyfill（Vue 3 因此放弃了 IE11）。
- Vue 2 在创建时就遍历并转换整棵对象树（`observe` 递归）。Vue 3 的 Proxy 使「嵌套对象在被读取时才转换」成为可能（第 3 章）。
