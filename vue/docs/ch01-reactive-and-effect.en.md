# Chapter 1 `reactive` and `effect`

This chapter builds the smallest reactivity system that works. `reactive()` wraps an object in a Proxy, `effect()` runs a function and records which properties it read, and writing one of those properties runs the function again. It follows `packages/reactivity/src/reactive.ts`, `baseHandlers.ts`, `dep.ts`, `effect.ts` and `warning.ts`, plus `packages/shared/src/general.ts`, from vuejs/core v3.5.46. Dependencies are stored the way Vue stored them from 3.0 to 3.3, in a `Set` per key; we read that design in v3.2.47's `packages/reactivity/src/effect.ts`. (3.4 changed the `Set` to a `Map<ReactiveEffect, number>`, 3.5 to linked lists, and ch. 16 does that refactor.) Each item ends in a version that runs and passes its tests, and each builds on the one before.

## 1.1 `reactive`: Intercepting `get` / `set` With A Proxy

### Goal and Requirements

As a Vue user, I want `reactive(obj)` to give me an object that behaves exactly like `obj`, except that every read and write passes through code Vue controls. Later items then hook dependency tracking into those reads and writes.

Acceptance checks:

1. `reactive(raw)` → a new object (`state !== raw`), and `state.count` reads `raw.count`.
2. `state.count = 2` → `raw.count` is `2`; then `raw.count = 3` → `state.count` is `3`.
3. `state.later = 1` on a `raw` without `later` → `raw.later` is `1`.
4. A non-writable property: `state.fixed = 2` → throws `TypeError`, and `raw.fixed` is unchanged.
5. `reactive([1, 2])` → `Array.isArray` returns `true`, and `length` is `2`.

### Analysis

**Prerequisites.** This chapter assumes the JavaScript basics below. The ones marked "Required" are needed to follow this item (1.1), and the "Concept" paragraphs below explain the parts 1.1 uses directly. The ones marked "Later" can wait until the item listed first relies on them, and that item explains them too. The MDN links are there for catching up.

| Topic | Level | Used in | Reference |
| --- | --- | --- | --- |
| Proxy: handler, traps, target | Required | All of 1.1 | [Proxy](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy) |
| `Reflect` | Required | The bodies of 1.1's two traps | [Reflect](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Reflect) |
| Strict mode; ES modules are always strict | Required | 1.1's `set` trap return value (check 4) | [Strict mode](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Strict_mode) |
| Property descriptors: `Object.defineProperty`, `writable`, `configurable` | Required | The test for 1.1's check 4; 1.5 | [Object.defineProperty()](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/defineProperty) |
| Getter / setter syntax | Later | 1.3 (`receiver`), 1.5 | [get](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/get) |
| How `this` is bound; `Function.prototype.bind` | Later | 1.3 (`receiver`, the runner) | [this](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/this), [bind()](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Function/bind) |
| The `receiver` parameter of Proxy traps | Later | 1.3 | [handler.get()](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy/Proxy/get) |
| `WeakMap`, `Map`, `Set` | Later | 1.2 | [WeakMap](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap), [Map](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map), [Set](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Set) |
| ES module imports and live bindings | Later | 1.3 | [import](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/import) |
| Equality: `===`, SameValueZero, `Object.is` | Later | 1.4 | [Equality comparisons and sameness](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Equality_comparisons_and_sameness) |

**What `reactive` means to someone using Vue.** You write

```ts
const state = reactive({ count: 0 });
state.count++; // the template that shows `count` updates
```

and then use `state` as a normal object. The proxy is a view over the original object, not a copy. The two share the same storage, so a write through either one is visible through the other (checks 2 and 3). Only writes through the proxy go through Vue's code, though. A write to the raw object is invisible to Vue. That is why Vue code keeps a reference to the proxy and discards the raw object.

This item builds only the "goes through Vue's code" part. The traps forward every operation unchanged, so the proxy behaves exactly like the target. Item 1.3 adds the tracking.

**Concept: Proxy and traps.** Every operation on an object goes through one of the object's internal methods: reading a property is `[[Get]]`, writing is `[[Set]]`, `in` is `[[HasProperty]]`, and so on. A Proxy has 13 traps, one for each internal method. A Proxy is an object whose internal methods call functions you supply, the *traps*. Any trap you leave out forwards the operation to the *target*:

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

This chapter uses `get` and `set`. Ch. 3 adds `has`, `deleteProperty` and `ownKeys`.

**Concept: `Reflect`.** For each internal method, `Reflect` has a function that performs the default behavior, with the same parameters as the trap. `Reflect.get(t, key, receiver)` is what a read would do without a proxy. `Reflect.set` returns `true` or `false` instead of throwing:

```ts
const frozen = Object.freeze({ a: 1 });
Reflect.set(frozen, "a", 2); // false, no exception
```

That makes `Reflect` the natural body of a pass-through trap: forward the arguments and return the result.

**`receiver`: one sentence for now.** The last parameter of `get` and `set`, `receiver`, is the object the access started on, usually the proxy itself. We pass it to `Reflect.get` / `Reflect.set` unchanged, as the original does. In this item it doesn't change any result; once item 1.3 adds tracking, it decides whether the reads inside a getter are tracked, and 1.3 explains it in detail.

**Concept: the `set` trap's return value and strict mode.** A `set` trap returns a boolean. If it returns a falsy value, the assignment fails, and in strict-mode code the engine throws `TypeError: 'set' on proxy: trap returned falsish for property 'fixed'`. ES modules are always strict, so all our code and all Vue user code that runs as modules sees the exception. This shapes the trap in two ways:

- It must return `Reflect.set`'s result. Returning `true` unconditionally would hide real failures (check 4 catches this), and returning nothing (`undefined`) makes every assignment throw.
- A failed write through the proxy fails the same way as a failed write to the raw object. That is the point of a transparent wrapper.

**Concept: proxies are transparent to `Array.isArray` and `typeof`.** The spec defines `Array.isArray` to look through proxies to their target, so `Array.isArray(reactive([]))` is `true` (check 5). `typeof` a proxy is the `typeof` of its target. Libraries that check types keep working on reactive objects.

**How the original does it.** `packages/reactivity/src/reactive.ts` (v3.5.46), lines 87–99 and 262–306, trimmed:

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

Underneath all the checks, the whole mechanism is one line: `new Proxy(target, baseHandlers)`. Every check around it belongs to a later item or chapter:

- `isObject`: item 1.4.
- `ReactiveFlags.RAW`, the `proxyMap` cache, `readonly`: ch. 3.
- `targetTypeMap` and `collectionHandlers` for Map and Set: ch. 3 (optional).

The handlers live in `packages/reactivity/src/baseHandlers.ts`. Strip `BaseReactiveHandler.get` (lines 55–134) and `MutableReactiveHandler.set` (lines 142–192) down to their spine and they are:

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

That is `Reflect.get` with `receiver`, and `Reflect.set` whose result is returned. Our item 1.1 is exactly this spine without `track` and `trigger`.

A note on history. In 3.2, `baseHandlers.ts` built the handlers with factory functions (`createGetter()`, `createSetter()`, lines 94 and 161 in v3.2.47) and collected them in an object literal (`mutableHandlers`, line 225). Since 3.4 the handlers are class instances: `BaseReactiveHandler` holds `get`, and `MutableReactiveHandler` and `ReadonlyReactiveHandler` extend it. Inference: one class hierarchy shares `get` across the four variants (reactive, readonly, and their shallow versions) and stores the two flags as fields, where the factories kept them in closures.

**Edge cases and constraints.**

- Primitives can't be proxied: `new Proxy(1, {})` throws `TypeError`. `reactive<T extends object>` rules them out at compile time. Plain JavaScript callers and `any` slip through, and item 1.4 adds the run-time check.
- Functions are objects, so in this item `reactive(fn)` proxies the function. Item 1.4's `isObject` returns `false` for functions, and from then on they are returned unchanged with a warning, as in the original.
- Calling `reactive(raw)` twice creates two different proxies. Ch. 3 adds the `reactiveMap` cache so that one object always gets the same proxy.
- A proxy must obey the target's invariants. For example, `get` must return the real value of a non-writable, non-configurable property. A trap that only forwards through `Reflect` meets them automatically.

**Out of scope.**

- Tracking and triggering: items 1.2 and 1.3.
- `has`, `deleteProperty`, `ownKeys`, and deep (nested) reactivity: ch. 3.
- The proxy cache, `readonly`, `shallowReactive`, `toRaw`: ch. 3.
- Map and Set: ch. 3 (optional). Item 1.5 shows why they need separate handlers.

**How it relates to the current code.** Ch. 0 left `src/reactivity/index.ts` as an `export {}` placeholder. This item replaces it with the first real export.

### Design and Implementation

**Decisions.**

- **Two files, as in the original.** `reactive.ts` holds the API and decides which handler to use. `baseHandlers.ts` decides what each operation does. Ch. 3 adds three more handler variants and `collectionHandlers.ts`, and this split keeps `reactive.ts` small when that happens.
- **The handler is a class instance, shared by every proxy.** `mutableHandlers` is one `MutableReactiveHandler` object. It holds no per-object state: the target arrives as a trap argument, and item 1.2 keeps dependencies in a separate map. So one handler serves any number of proxies, at no memory cost per proxy.
- **No `createReactiveObject` yet.** With one variant, it would be a function wrapping one line. Ch. 3 extracts it once four variants share the checks.
- **The return type is `T`.** The original returns `Reactive<T>`, a type that unwraps nested refs. Refs arrive in ch. 4.

**Alternatives.**

- **Accessor properties on the object itself (Vue 2).** Item 1.5 runs this side by side with the Proxy and shows what it can't detect.
- **A new handler object per `reactive()` call, keeping state in its closure.** This costs a handler allocation per reactive object and buys nothing, because the trap already receives the target. Inference: Vue has always used shared handlers, factory-built in 3.2 and class instances since 3.4.

**Where we depart from the original.** No `createReactiveObject`, no checks before `new Proxy`, and a `T` return type. One `MutableReactiveHandler` class without the `BaseReactiveHandler` parent. `Reflect.get` and `Reflect.set` always receive `receiver`; the original swaps in `target` when the target is a ref (ch. 4).

**Things to watch out for.**

- **`this` inside a trap is the handler, not the proxy.** Proxies call traps as methods of the handler, which is why class methods work as traps. It also means `this.something` in a trap refers to handler fields, as in the original's `this._isReadonly`.
- **Reading through the proxy inside its own trap.** `receiver[key]` inside `get` calls `get` again and recurses until the stack overflows. Inside traps, use `target` or `Reflect`.
- **Returning a hard-coded `true` from `set`.** Everything looks fine until someone writes to a frozen object, and then the failure is silent. Check 4 tests for it.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>vue/src/reactivity/baseHandlers.ts</code> (new)</summary>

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

Both traps forward everything, so the proxy is still exactly the target. `receiver` is passed to `Reflect` unchanged; item 1.3 shows what it does. `implements ProxyHandler<object>` makes `tsc` check the trap signatures against the standard library's. `key` is `string | symbol` because the engine converts every property key before calling a trap: `arr[0]` arrives as `"0"`. The explicit type on `mutableHandlers` keeps the class private: callers see a `ProxyHandler`, not a class they could extend.

</details>

<details>
<summary><code>vue/src/reactivity/reactive.ts</code> (new)</summary>

```ts
import { mutableHandlers } from "./baseHandlers";

export function reactive<T extends object>(target: T): T {
  return new Proxy(target, mutableHandlers) as T;
}
```

The `as T` is needed. `ProxyConstructor` is declared as `new <T extends object>(target: T, handler: ProxyHandler<T>) => T`, and since `mutableHandlers` is a `ProxyHandler<object>`, TypeScript infers that `T` as `object`. So `new Proxy` returns `object`, and without the cast `tsc` reports TS2322. The original avoids the cast differently: its public signature is an overload, `reactive<T extends object>(target: T): Reactive<T>`, over an implementation typed `reactive(target: object)`.

</details>

<details>
<summary><code>vue/src/reactivity/index.ts</code> (changed)</summary>

```diff
@@ -1 +1 @@
-     export {};
+  1  export { reactive } from "./reactive";
```

The placeholder from ch. 0 becomes the package's public list, an explicit list like the original's `packages/reactivity/src/index.ts`.

</details>

<details>
<summary><code>vue/src/reactivity/__tests__/reactive.spec.ts</code> (new)</summary>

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

One test per acceptance check, in order. The fourth test is the one that catches a `set` trap returning `true` unconditionally: the assignment would then succeed silently, `toThrow` would fail, and `raw.fixed` would still be `1`, which proves the write never happened.

</details>

Run it:

```sh
cd vue
npm test
npm run typecheck
```

Expected: `Test Files  2 passed (2)` and `Tests  8 passed (8)` (the 3 tests from ch. 0 plus 5 new ones). `npm run typecheck` exits with code 0.

### What Learnt

- A Proxy routes each operation on an object (`[[Get]]`, `[[Set]]` and the other internal methods) through a trap you supply, and forwards any operation that has no trap to the target. `reactive` is only `new Proxy(target, handlers)`. Everything else in `createReactiveObject` is checks.
- `Reflect.get` / `Reflect.set` perform the default behavior of an operation, with the same parameters as the trap. `Reflect.set` reports failure as `false` rather than an exception, so a transparent trap forwards its arguments and returns its result.
- A `set` trap that returns a falsy value makes the assignment throw `TypeError` in strict mode, and ES modules are always strict. Return `Reflect.set`'s result: not `true` (it hides failures), and not nothing (every write throws).
- Vue shares one stateless handler object among all proxies of a kind. The target arrives as a trap argument and per-object data lives in separate maps, so a proxy costs no extra allocation beyond itself.
- `Array.isArray` and `typeof` see through a proxy to its target, which is part of why reactive objects can be passed to code that knows nothing about Vue.

## 1.2 Storing Dependencies: `targetMap` → Map → Set

### Goal and Requirements

As the author of `track` and `trigger`, I want a store that maps each (object, key) pair to the effects that read it. A write to one key should then find exactly the effects to rerun, and an object that is no longer used should take its records with it.

Acceptance checks:

1. A fresh target: `getDepFromReactive(target, "count")` → `undefined`.
2. `getOrCreateDep(target, "count")` → an empty `Set`. A second call → the same `Set`, and `getDepFromReactive(target, "count")` → that `Set` too.
3. Keys `a` and `b` on one target → two different `Set`s, held in one `Map`: `targetMap.get(target).size` is `2`.
4. The same key on two targets → two different `Set`s.
5. A symbol key → stored and found like a string key.

### Analysis

**What the store means to someone using Vue.** It is invisible, but it decides how precise updates are. Suppose two components read `state.count` and a third reads `state.name`. The store holds:

```
targetMap: WeakMap
  rawState ──> Map
                 "count" ──> Set { effectA, effectB }
                 "name"  ──> Set { effectC }
  rawUser  ──> Map
                 "id"    ──> Set { effectA }
```

Writing `state.name` reruns only `effectC`. Dependencies are recorded per property, not per object, so a component re-renders only when something it actually read has changed. Each `Set` at the leaves is called a *dep*.

**Concept: `WeakMap`.** A `WeakMap` only accepts objects as keys (and, since ES2023, non-registered symbols), and it holds them *weakly*. An entry doesn't keep its key alive. When nothing else references the key object, the garbage collector can reclaim it, and the entry's value along with it:

```ts
const wm = new WeakMap<object, string>();
let obj: object | null = {};
wm.set(obj, "metadata");
obj = null; // the object and "metadata" can now both be collected
```

A `WeakMap` can't be iterated and has no `size`, because its contents depend on when the GC runs. That is the price of weakness.

This is the right type for the top level. Each reactive object a component creates gets an entry in `targetMap`. When the component is gone and nothing references its state object, the object, its `Map` and all its `Set`s can be collected, without anyone having to delete them. With a plain `Map` at the top, `targetMap` would hold every object ever made reactive for the lifetime of the page.

The lower levels are strong, though. Each `Set` holds its effects strongly, so as long as a target is alive, every effect it lists stays alive too. That is why effects need an explicit `stop` (ch. 2) and why components stop their effects together when they unmount (`effectScope`, ch. 5).

**Concept: a `Map` per target, not a plain object.** A `Map` accepts any key: symbols, and strings like `"__proto__"` that would be dangerous as plain-object keys. It is also built for frequent adds and lookups. `Map` compares keys with SameValueZero, so `1` and `"1"` are different keys:

```ts
const m = new Map();
m.set("0", "a");
m.get(0); // undefined: the number 0 is not the string "0"
```

The traps never hit this, because the engine turns every property key into a string or symbol before calling a trap (`list[0]` arrives as `"0"`). But anyone calling `track` or `trigger` by hand has to pass the same key type the traps use.

**Concept: a `Set` per key, not an array.** A `Set` keeps each member once and iterates in insertion order. An effect that reads `state.count` twice in one run is recorded once:

```ts
effect(() => {
  console.log(state.count, state.count * 2); // two reads, one dependency
});
```

With an array, the effect would be pushed twice and run twice per write. A `Set` also gives O(1) `add`, `has` and `delete`, and ch. 2 needs `delete` to drop stale dependencies.

**How the original does it.** v3.2.47's `packages/reactivity/src/effect.ts`, lines 14–19, declares the store:

```ts
// The main WeakMap that stores {target -> key -> dep} connections.
// Conceptually, it's easier to think of a dependency as a Dep class
// which maintains a Set of subscribers, but we simply store them as
// raw Sets to reduce memory overhead.
type KeyToDepMap = Map<any, Dep>
const targetMap = new WeakMap<any, KeyToDepMap>()
```

and `track`, lines 213–223, fills it on demand:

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

The comment states the design choice. Conceptually a dep is an object, a "Dep class", but storing a raw `Set` saves an object per dep, and there is one dep per (object, key) pair that any effect has read. `createDep` (v3.2.47 `dep.ts`) is `new Set()` plus two number fields, `w` and `n`, which let 3.2 skip redundant work when an effect reruns. Ch. 2 discusses that; for now a bare `new Set()` is the same thing.

The two outer levels have not changed in any 3.x version. What sits at the leaf has:

| Version | A dep is |
| --- | --- |
| 3.0–3.3 | `Set<ReactiveEffect>` (3.2 adds the `w`/`n` markers) |
| 3.4 | `Map<ReactiveEffect, number>`, where the number is a tracking id |
| 3.5 | a `Dep` class heading a doubly linked list of `Link` nodes |

3.5's `dep.ts` keeps the same `targetMap` (line 240) and the same `track` shape (lines 262–284), with `new Dep()` in place of `new Set()`. 3.5 also exports `getDepFromReactive` (lines 391–397), a read-only lookup used by `toRef`'s `ObjectRefImpl` (ch. 4). Our tests use it to inspect the store without creating entries.

**The store is keyed by the raw object, not the proxy.** The `get` and `set` traps receive the raw `target` as their first argument, and that is what goes into `targetMap`. The raw object is the one stable identity: in this chapter, two `reactive(raw)` calls create two proxies, but both proxies share one set of deps because they share one raw object.

**Edge cases and constraints.**

- Entries are only ever added. A `Set` that becomes empty (ch. 2 removes effects) stays in its `Map`. 3.5 deletes a dep from its map when its last subscriber leaves (`removeSub`); our design keeps it until the target is collected.
- Nothing about this store is visible to the user's object. `targetMap` lives in the module, so the raw object gains no properties.

**Out of scope.**

- Writing to the store from a running effect (`track`) and reading from it on writes (`trigger`): item 1.3.
- `ITERATE_KEY` and the other special keys for `for...in` and array methods: ch. 3.
- Removing stale effects from deps: ch. 2. The `Dep` class and linked lists: ch. 16.

**How it relates to the current code.** A new file, `src/reactivity/dep.ts`. Nothing imports it yet; item 1.3 calls it from the traps.

### Design and Implementation

**Decisions.**

- **Three levels, each with the type that fits it.** `WeakMap` so a target's records die with the target; `Map` for any property key and frequent adds; `Set` so each effect is recorded once per key.
- **`getOrCreateDep(target, key)`.** It is the first half of the original's `track`, pulled into its own function. That lets this item be tested before effects exist, and it leaves item 1.3's `track` at three lines.
- **`getDepFromReactive(target, key)`.** It reads without creating, using the original's name and signature.
- **`Dep = Set<unknown>` for now.** The store doesn't care what it stores. Item 1.3 narrows `unknown` to `ReactiveEffect` once that class exists, which avoids importing a type that isn't written yet.
- **`targetMap` is exported from `dep.ts`, as in 3.5, but not from the package's `index.ts`.** Tests import it directly from the module.

**Alternatives.**

- **Store the deps on the object itself**, in a hidden property such as Vue 2's `__ob__`. This changes the user's object (the property shows up in `Object.getOwnPropertyNames`), fails on frozen or sealed objects, and needs care to stay non-enumerable. A side table touches nothing.
- **One dep per property, kept in a closure**, as Vue 2's `defineReactive` does. That only works when every property has its own accessor to close over. A Proxy has one handler for all properties of all objects, so there is no per-property closure, and the store has to move out into a table. Item 1.5 shows this side by side.
- **A flat `Map` keyed by `target + key`.** Objects can't be turned into string keys, and a two-level structure lets the `WeakMap` drop a whole target at once.
- **A plain `Map` at the top.** It is simpler to debug (you can iterate it), but it keeps every reactive object alive forever.

**Where we depart from the original.** `getOrCreateDep` is our own function: the original inlines it in `track`. A dep is a bare `Set`, without 3.2's `w`/`n` markers.

**Things to watch out for.**

- **Creating entries on reads.** Call `getOrCreateDep` only when there is an effect to record (item 1.3's `track`). Calling it from every proxy read would fill the store with empty `Set`s for properties nobody depends on. Inspection goes through `getDepFromReactive`.
- **Keying by the proxy.** If one code path calls `track(receiver, key)` and another calls `trigger(target, key)`, the deps are split between two keys and the write finds nobody. Always key by the raw target, which is what the traps receive as `target`.
- **Expecting to inspect a `WeakMap`.** `targetMap` has no `size` and can't be logged as a whole. That is by design; look up one target at a time.
- **`(depsMap = new Map())` inside the call.** The original assigns and passes the value in one expression. It is correct, but easy to misread as a comparison.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>vue/src/reactivity/dep.ts</code> (new)</summary>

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

The body of `getOrCreateDep` is the original's `track` up to the point where it adds the effect. The `KeyToDepMap` key type is `unknown`, as the original's is `any`, because ch. 3 adds symbol keys like `ITERATE_KEY` alongside property names. `getDepFromReactive` keeps the original's narrower key type: it is a public lookup for property keys.

</details>

<details>
<summary><code>vue/src/reactivity/__tests__/dep.spec.ts</code> (new)</summary>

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

The tests cover acceptance checks 1–5 in order. Each test makes fresh targets, so the shared module-level `targetMap` never carries state from one test into another. Garbage collection is not tested: it can't be forced or timed reliably without `--expose-gc`. The `WeakMap` type is the guarantee.

</details>

Run it:

```sh
cd vue
npm test
npm run typecheck
```

Expected: `Test Files  3 passed (3)` and `Tests  13 passed (13)`. `npm run typecheck` exits with code 0.

### What Learnt

- Vue stores dependencies as `targetMap: WeakMap<target, Map<key, dep>>`, with each dep being the set of effects that read that key. Because they are tracked per property, writing `state.name` reruns only the effects that read `name`.
- A `WeakMap` holds its keys weakly, so a reactive object that nothing else references is collected together with all its dependency records. The trade-off is that a `WeakMap` can't be iterated and has no `size`.
- Only the top level is weak. Each dep holds its effects strongly, so effects need an explicit `stop` (or an `effectScope`) to be released while their target lives on.
- A `Set` per key records an effect once however many times it reads the key, and gives O(1) `delete`, which later stale-dependency cleanup needs.
- `Map` compares keys with SameValueZero, so `0` and `"0"` are different keys. Proxy traps always deliver string or symbol keys, and any manual `track`/`trigger` call must use the same.
- A Proxy handler is shared by all properties of all objects, so it has no per-property closure to keep a dep in, the way Vue 2's `defineReactive` did. That is why Vue 3 needs a side table keyed by the raw target.

## 1.3 `ReactiveEffect`, `effect`, `track` and `trigger`

### Goal and Requirements

As a Vue user, I want `effect(fn)` to run `fn` right away and again whenever a reactive property that `fn` read is written. Then anything derived from state (DOM, logs, other values) stays in sync, without me listing its dependencies.

Acceptance checks:

1. `effect(fn)` → `fn` is called once, immediately.
2. An effect reads `state.count`; `state.count = 7` → the effect reruns and sees `7`.
3. Writing a key the effect did not read → the effect does not rerun.
4. Two effects read `state.count`; one write → both rerun.
5. An effect reads `first.name` and `last.name` from two reactive objects → it reruns on a write to either.
6. A read outside any effect → no dep is created (`getDepFromReactive` returns `undefined`).
7. An effect reads `state.later` before it exists; `state.later = 1` → the effect reruns and sees `1`.
8. `effect` returns a runner: `runner.effect` is a `ReactiveEffect`, `runner()` reruns the function and returns its value, and that value reflects the current state.
9. The function throws → the error propagates out of `effect`, and reads made outside any effect afterwards are not tracked.
10. An effect reads the getter `state.double`, which reads `this.a` inside; `state.a = 2` → the effect reruns and sees `4`.

### Analysis

**What `effect` means to someone using Vue.** `effect` is the primitive under nearly everything reactive in Vue. A component's render runs inside a `ReactiveEffect` (`setupRenderEffect`, ch. 9), `watch` and `watchEffect` create one (ch. 5), and `computed` is built the same way (ch. 4). Used directly, from `@vue/reactivity`:

```ts
const state = reactive({ count: 0 });
effect(() => {
  console.log(`count is ${state.count}`); // logs "count is 0" right away
});
state.count++; // logs "count is 1"
```

Nobody told the effect it depends on `count`. It found out by reading. That is Vue's whole idea: dependencies are collected automatically at run time, so they can't go out of date the way a hand-written dependency list can.

**How the pieces fit.** The mechanism is one module-level variable, `activeEffect`, meaning "the effect running right now":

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

A read only records a dependency when an effect is running. That's check 6: reading `state.count` at the top level records nothing.

**Concept: why a global "current effect" is correct.** JavaScript runs one piece of code at a time on a thread, and `fn` runs synchronously from start to end. So while `fn` runs, every proxy read comes from `fn`, or from something `fn` called. A module-level variable is enough to say who is reading. Item 1.3 handles one effect at a time; an effect that starts another effect inside itself (nesting) needs the previous value saved and restored, which is ch. 2.

The same reasoning sets the limit. Tracking only sees reads made during the synchronous run:

```ts
effect(async () => {
  await fetchSomething();
  state.count; // not tracked: run() returned and reset activeEffect long ago
});
```

Vue's docs say the same about `watchEffect`: it only tracks dependencies accessed during its synchronous execution.

**Concept: ESM live bindings.** `effect.ts` declares `export let activeEffect`, and `dep.ts` imports it. An ES module import is a live, read-only view of the exporter's variable, not a copy:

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

So `track` in `dep.ts` always sees the value that `ReactiveEffect.run` just set in `effect.ts`, without a getter function. Only `effect.ts` can change the variable. The original does the same with `export let activeSub` (3.5) and `export let activeEffect` (3.2).

**Concept: `try` / `finally` around global state.** `run` sets `activeEffect` and must clear it whatever happens. If `fn` throws and the reset is skipped, `activeEffect` points at a dead effect, and every later read anywhere in the app subscribes that effect. `finally` runs on both a normal return and a throw (check 9).

**Concept: a function with a property.** `effect` returns a *runner*: a function you can call to rerun the effect by hand, which also carries the effect object as `runner.effect`. Two details:

```ts
const e = new ReactiveEffect(fn);
const unbound = e.run;
unbound(); // TypeError: `this` is undefined inside run()
const runner = e.run.bind(e); // `this` fixed to e
```

`bind` is needed because `run` uses `this`. TypeScript describes a callable object with a property as an interface with a call signature, `{ (): T; effect: ReactiveEffect }`.

**Concept: TypeScript parameter properties.** `constructor(public fn: () => T) {}` declares a field and assigns it in one go. It is TypeScript-only syntax that generates code, not just types. Vitest's transformer compiles it; Node's built-in type stripping (`--experimental-strip-types`) would reject it. Vue's source uses it in the same place.

**How the original does it.** v3.2.47's `packages/reactivity/src/effect.ts` is the Set-based version we follow. Trimmed to what this item needs:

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

What we leave out, and where it comes back:

- `parent` and restoring it (nested effects): ch. 2. 3.5 keeps the outer effect in a local `prevEffect` instead (`effect.ts`, lines 173–188).
- `effect !== activeEffect` (an effect must not retrigger itself) and `allowRecurse`: ch. 2.
- `scheduler` and `stop`: ch. 2. `lazy`: 3.5's `effect()` has no `lazy` option at all, and always runs right away, like ours.
- `trigger`'s split of the types `SET`, `ADD`, `DELETE` and `CLEAR`, and running computed effects first: ch. 3 and ch. 4.
- `onTrack` / `onTrigger` debug hooks: not on this roadmap.

The 3.5 `effect()` (lines 484–505) adds one thing worth noting. If the first run throws, it calls `e.stop()` before rethrowing, so a broken effect doesn't stay subscribed. We have no `stop` until ch. 2. Our thrown effect remains in the deps it reached before the throw.

**History: from function to class.** In Vue 3.0 an effect *was* a function. `createReactiveEffect` built a new closure per effect and attached `id`, `active`, `deps` and `options` to it as properties (v3.0.11 `effect.ts`, lines 81–110). 3.2 replaced it with the `ReactiveEffect` class in commit 87f69fd, "perf(reactivity): improve reactive effect memory usage (#4001)". The commit message lists "Use class implementation for `ReactiveEffect`" and reports "~17% less memory". The reason is that a class puts `run` and `stop` on the prototype, shared by all effects, while the closure version made a new function and a set of properties per effect.

**Naming: `activeEffect` vs. `activeSub`.** 3.5 renamed the variable `activeSub` (`effect.ts`, line 39). In 3.5 the thing that subscribes to deps is a `Subscriber` interface, and `ComputedRefImpl` implements it without being a `ReactiveEffect`. In our Set design every subscriber is a `ReactiveEffect`, and 3.2's computed wraps one, so we keep the older name.

**Why `trigger` copies the `Set` first.** The original's comment says "spread into array for stabilization". The spec defines `Set` iteration as live: an element added during the loop is visited, and an element deleted and re-added is visited again:

```ts
const set = new Set([1]);
for (const x of set) {
  if (x < 3) set.add(x + 1);
}
// visits 1, 2, 3
```

Running an effect re-tracks it, which adds to the very `Set` being looped over. Today that `add` is a no-op for the same effect, but an effect that creates a new effect reading the same key would make the loop visit it. Once ch. 2 deletes an effect from its deps before each run and re-adds it during the run, iterating the live `Set` never ends. Copying first costs one array per trigger and removes the whole class of problems.

**Order inside the traps.** `get` reads first and then tracks. `set` writes first and then triggers, because the effects that run must see the new value. Trigger first, and every effect reruns against the old state.

**Concept: `receiver` and `this` inside a getter.** Item 1.1's traps have always passed their last parameter, `receiver`, to `Reflect` unchanged, and with tracking in place that starts to matter. `receiver` is the object the access started on, usually the proxy itself, and `Reflect.get` makes it the `this` of a getter:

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

Reading `state.double` makes the `get` trap track `double`, then `Reflect.get` runs the getter with `this === state`, so `this.a` also goes through the proxy and is tracked. If the trap used `target[key]` (or left out `receiver`), the getter would run with `this === raw`, `this.a` would bypass the proxy, and the effect would depend on `double` only. A later write to `state.a` would then trigger nothing, because `double` itself is never written (check 10). Ch. 3 covers the rest of `receiver`'s story (proxies on the prototype chain, `ReactiveFlags.RAW`).

**Edge cases and constraints.**

- An effect that writes what it reads loops forever: `effect(() => state.count++)` reads `count` (tracked), writes it (trigger), which runs the effect again from inside itself, until `RangeError: Maximum call stack size exceeded`. Ch. 2 fixes this.
- Reads through the raw object are invisible: `raw.count` doesn't pass through a trap.
- Branches that switch (`ok ? state.a : state.b`) leave the old branch's deps in place, so the effect still reruns on writes to the branch it no longer reads. Ch. 2.
- Check 7 works because the `get` trap runs for keys that don't exist yet. `state.later` is tracked while it is `undefined`, and the write that adds it triggers. Item 1.5 shows that Vue 2 couldn't do this.

**Out of scope.**

- Nested effects, stale-dependency cleanup, recursion protection, `scheduler`, `stop`: ch. 2.
- `TrackOpTypes` / `TriggerOpTypes`, `ITERATE_KEY`, and `shouldTrack` / `pauseTracking`: ch. 3.
- Batching several writes into one rerun: ch. 5's scheduler, and ch. 16's `startBatch` / `endBatch`.

**How it relates to the current code.** The traps from item 1.1 gain a `track` and a `trigger` call. `dep.ts` from item 1.2 gains `track` and `trigger`, and its `Dep` type narrows to `Set<ReactiveEffect>`. `effect.ts` is new.

### Design and Implementation

**Decisions.**

- **Where state lives.** "Who is running" is `activeEffect`, a module-level variable in `effect.ts`. "Who depends on what" is `targetMap` in `dep.ts`. An effect object holds only its `fn`. It doesn't record its own deps yet; ch. 2 adds that list so an effect can remove itself from its deps.
- **File split as in 3.5.** `effect.ts` runs effects; `dep.ts` stores and fires dependencies. 3.2 kept `track` and `trigger` in `effect.ts`; 3.5 moved them into `dep.ts`. We follow the 3.5 layout so ch. 16's refactor only changes file contents, not file boundaries. `dep.ts` imports from `effect.ts`, and `effect.ts` imports nothing from `dep.ts` yet. Ch. 2 adds the reverse import; that cycle is safe because neither module uses the other's bindings during its top-level evaluation.
- **`track(target, key)` and `trigger(target, key)` without the operation type.** The original passes `TrackOpTypes` / `TriggerOpTypes` because `trigger` treats adds and deletes differently (`ITERATE_KEY`, array `length`). Nothing here needs it, so ch. 3 adds the parameter together with its first use.
- **`run` resets `activeEffect` to `undefined`.** That is correct while effects can't nest. Ch. 2 turns it into "restore the previous effect".

**Alternatives.**

- **Explicit dependency lists**, like React's `useEffect(fn, [a, b])` or Vue 2's `watch` on a string path. They are explicit, but they go stale when the code changes and nobody updates the list. Automatic collection is Vue's defining choice.
- **Pass the current effect as an argument rather than through a global.** This is impossible here: the read is `state.count` in user code, and a property access has no slot for extra context. Module state is the only channel from `effect` to the trap.
- **Effects as functions with properties (3.0) vs. a class (3.2 onward).** See History above: the class saves memory because the methods live on one prototype.

**Where we depart from the original.** No options (`scheduler`, `onStop`, ...), no `stop`, no nesting, no recursion guard; a thrown first run leaves the effect subscribed. `track` / `trigger` have no operation-type parameter. `trigger` runs each effect directly instead of going through `triggerEffect` or 3.5's `dep.trigger()` / `notify()`.

**Things to watch out for.**

- **Resetting `activeEffect` outside `finally`.** It works until the first exception, and then an unrelated read somewhere subscribes a dead effect. Check 9 tests for it.
- **Triggering before writing.** Effects rerun and see the old value. The bug looks like "updates lag one write behind".
- **`target[key]` instead of `Reflect.get(target, key, receiver)`.** The two return the same value for data properties, so tests that only read plain properties pass. They differ only for getters, where `this` becomes the raw object and the getter's own reads escape tracking. Check 10 tests for it.
- **Iterating the live `Set` in `trigger`.** It seems fine in this chapter and hangs in ch. 2. Copy first.
- **Passing `e.run` without `bind`.** It fails only when the runner is called on its own, not when called as `e.run()`.
- **Expecting reads after `await` to be tracked.** They aren't, by design.
- **An effect that writes what it reads.** It overflows the stack until ch. 2 adds the guard. If you see `RangeError` in an effect, look for a write to a key the same effect reads.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>vue/src/reactivity/effect.ts</code> (new)</summary>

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

`activeEffect` is declared before the class that is its type; that is fine, because types are resolved for the whole file. `run` returns `fn`'s value, which the runner passes on (check 8). In ch. 4 `computed` relies on the same return value. `effect` is 3.5's version without options: run once, then wrap `run` as the runner. The `as ReactiveEffectRunner<T>` is needed because `bind` returns a plain function type, without the `effect` property that the next line adds.

</details>

<details>
<summary><code>vue/src/reactivity/dep.ts</code> (changed)</summary>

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

`track` creates entries only when an effect is running, which is what keeps the store free of empty `Set`s from top-level reads (check 6). `trigger` reads the store without creating anything: a write to a key nobody read finds no dep and returns (check 3). The `[...dep]` copy is the original's "spread into array for stabilization". `type ReactiveEffect` is a type-only import, erased at compile time, while `activeEffect` is a real live binding.

</details>

<details>
<summary><code>vue/src/reactivity/baseHandlers.ts</code> (changed)</summary>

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

Both traps pass the raw `target`, never `receiver`, to `track` and `trigger`, so the store is keyed by the raw object (item 1.2). `trigger` comes after `Reflect.set` so rerun effects see the new value. In this version every write triggers, even a write of the same value or a failed one. Item 1.4 adds the condition.

</details>

<details>
<summary><code>vue/src/reactivity/index.ts</code> (changed)</summary>

```diff
@@ -1 +1,3 @@
   1  export { reactive } from "./reactive";
+  2  export { effect, ReactiveEffect, type ReactiveEffectRunner } from "./effect";
+  3  export { track, trigger } from "./dep";
```

The same names the original's `index.ts` exports from `effect.ts` and `dep.ts`. `activeEffect`, `targetMap` and `getOrCreateDep` stay internal.

</details>

<details>
<summary><code>vue/src/reactivity/__tests__/effect.spec.ts</code> (new)</summary>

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

The ten tests are acceptance checks 1–10 in order. `void state.count` performs a read whose value the test doesn't need, and `void` tells the linter that is intended. Checks 6 and 9 look in the store with the raw object, which also confirms that tracking is keyed by the raw object and not the proxy. In check 9, without the `finally` in `run`, `activeEffect` would still point at the thrown effect, and the top-level read of `other` would create a dep.

</details>

Run it:

```sh
cd vue
npm test
npm run typecheck
```

Expected: `Test Files  4 passed (4)` and `Tests  22 passed (22)`. `npm run typecheck` exits with code 0.

### What Learnt

- Vue collects dependencies automatically. `ReactiveEffect.run` sets the module-level `activeEffect`, the `get` trap's `track` adds that effect to the dep of the key being read, and the `set` trap's `trigger` reruns every effect in that dep.
- A single global "current effect" is correct because JavaScript runs `fn` synchronously on one thread. For the same reason, reads after an `await` inside an effect are never tracked.
- An ES module `export let` is a live, read-only binding for importers. `dep.ts` always sees the `activeEffect` that `effect.ts` just set, and only `effect.ts` can change it.
- Restore global state in `finally`. Without it, an effect that throws leaves `activeEffect` pointing at itself, and unrelated reads anywhere start subscribing it.
- `Set` iteration is live: elements added during the loop are visited. `trigger` copies the dep (`[...dep]`, "for stabilization" in the original) before running effects that may add to it.
- Write first, then trigger; read first, then track. Effects that rerun must see the new state.
- The `receiver` argument becomes `this` for getters and setters. Passing it to `Reflect.get` keeps a getter's own reads on the proxy, where they can be tracked. `target[key]` silently runs the getter against the raw object, and the effect misses the getter's dependencies.
- Vue 3.2 turned effects from per-effect closures into the `ReactiveEffect` class (#4001) for about 17% less memory, because the methods live on one shared prototype instead of being created for each effect.

## 1.4 The First Helpers In `shared/`: `isObject` and `hasChanged`

### Goal and Requirements

As a Vue user, I want `reactive(1)` to return its argument with a clear dev warning instead of crashing, and I want writing a value a property already has (including `NaN`) to rerun nothing. Mistakes become visible, and redundant writes cost nothing.

Acceptance checks:

1. `isObject` → `true` for `{}`, `[]` and `new Map()`; `false` for `null`, `1`, `"a"`, `undefined` and `() => {}`.
2. `hasChanged(1, 1)` → `false`, `(1, 2)` → `true`, `(NaN, NaN)` → `false`, `(0, -0)` → `true`. The same object → `false`; two different `{}` → `true`.
3. `reactive(1 as any)` → `1`, and `console.warn` receives `"[Vue warn] value cannot be made reactive: 1"`. `reactive(Symbol("s") as any)` → the same symbol, with `"...: Symbol(s)"`, and no exception.
4. `state.count = 1` when it is already `1` → effects don't rerun.
5. `state.value = NaN` when it is already `NaN` → effects don't rerun.
6. `state.value = -0` when it is `0` → effects rerun.
7. A failed write to a non-writable property → `TypeError`, and effects don't rerun.
8. The new `shared` folder loads as a module (ch. 0's folder test includes it).

### Analysis

**What the two guards mean to someone using Vue.** One guards the input to `reactive`, and the other decides when a write counts.

```ts
const state = reactive({ count: 1, price: NaN });
state.count = 1; // same value: no re-render
state.price = Number("abc"); // NaN again: no re-render
reactive(42); // dev: "[Vue warn] value cannot be made reactive: 42", returns 42
```

Without the second guard, every write reruns every dependent effect, and in a component that means a re-render. Code that assigns the same value on every input event or on a timer would render for nothing.

**Concept: what `typeof` says.** `typeof null` is `"object"`, a bug from JavaScript's first version that can never be fixed. `typeof` a function is `"function"`, not `"object"`. So the original's check is:

```ts
val !== null && typeof val === "object";
// {} [] new Map() → true; null, 1, "a", undefined → false; () => {} → false
```

Functions fail the check, so Vue never makes a function reactive. The return type `val is Record<any, any>` is a *type predicate*: after `if (isObject(x))`, TypeScript treats `x` as an object.

**Concept: three kinds of equality.**

| Pair | `===` | SameValueZero (`Map` keys, `includes`) | `Object.is` (SameValue) |
| --- | --- | --- | --- |
| `NaN`, `NaN` | `false` | `true` | `true` |
| `0`, `-0` | `true` | `true` | `false` |
| same object | `true` | `true` | `true` |
| two `{}` | `false` | `false` | `false` |

`===` is wrong for change detection because `NaN !== NaN`: writing `NaN` over `NaN` would always count as a change. `Object.is` treats `NaN` as equal to itself. It also tells `0` and `-0` apart, and that is defensible, because the two can produce different output: `1 / 0` is `Infinity` and `1 / -0` is `-Infinity`. Objects compare by identity in all three, so assigning a new object with the same contents counts as a change.

**History of `hasChanged`.** Vue 3.0 wrote the NaN case by hand (v3.0.11 `packages/shared/src/index.ts`, line 145):

```ts
export const hasChanged = (value: any, oldValue: any): boolean =>
  value !== oldValue && (value === value || oldValue === oldValue)
```

`value === value` is false only for `NaN`, so this means "different, unless both are `NaN`". It treats `0` and `-0` as the same. Commit 65f82ce9, "chore(shared): remove extra NaN logic (#3837)", replaced it with `!Object.is(value, oldValue)` in July 2021, before 3.2. The commit is labeled a chore, but it also changed behavior: `0` → `-0` started to trigger. The commit doesn't discuss that. Inference: it was judged harmless or more correct. Vue 2.7's `hasChanged` (`src/shared/util.ts`) is a hand-written polyfill of `Object.is`, so the two versions now agree.

**Concept: symbols in template literals.** A template literal converts its values with ToString, and ToString throws for symbols. `String()` has a special case for them:

```ts
const s = Symbol("s");
`${s}`; // TypeError: Cannot convert a Symbol value to a string
String(s); // "Symbol(s)"
```

That's why the original's warning is `` `value cannot be made reactive: ${String(target)}` ``. Without `String()`, a dev warning about a bad argument would itself crash. Check 3 includes a symbol to catch exactly this.

**Concept: `console` is a host API.** ECMAScript doesn't define `console`. Browsers and Node provide it, following the WHATWG Console Standard. TypeScript's `lib: ["ES2022"]` declares only ECMAScript, and Ch. 0 left out `"DOM"` on purpose. So `console.warn` in `warning.ts` fails `tsc` with TS2584 ("Cannot find name 'console'... try changing the 'lib' compiler option to include 'dom'"). Vitest doesn't check types, so the tests pass anyway. Only `npm run typecheck` reports it. The Design and Implementation section picks the fix.

**How the original does it.** `packages/shared/src/general.ts` (v3.5.46), lines 53–54 and 150–151:

```ts
export const isObject = (val: unknown): val is Record<any, any> =>
  val !== null && typeof val === 'object'

export const hasChanged = (value: any, oldValue: any): boolean =>
  !Object.is(value, oldValue)
```

`packages/reactivity/src/warning.ts` in full:

```ts
export function warn(msg: string, ...args: any[]): void {
  console.warn(`[Vue warn] ${msg}`, ...args)
}
```

`runtime-core` has its own, richer `warn` that appends the component stack. `reactivity` can't use it, because `reactivity` must not import `runtime-core` (ch. 0's import direction), so it keeps this small one.

`createReactiveObject` checks the input first (`reactive.ts`, lines 269–278):

```ts
if (!isObject(target)) {
  if (__DEV__) {
    warn(`value cannot be made ${isReadonly ? 'readonly' : 'reactive'}: ${String(target)}`)
  }
  return target
}
```

The `__DEV__` gate from ch. 0 means the message text is deleted from production builds. In production, `reactive(1)` returns `1` silently.

And `MutableReactiveHandler.set` (`baseHandlers.ts`, lines 148 and 174–191), with the parts for later chapters cut:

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

Three things we take now:

1. `oldValue` is read from `target[key]` *before* the write. Read afterwards, it would always equal the new value, and nothing would ever trigger.
2. It is read from the raw `target`, not `receiver`. A read through the proxy would go through the `get` trap and track, so an effect that writes a key would subscribe to that key just by writing it.
3. Nothing triggers unless `result` is true. A failed write changes nothing, so it must not rerun effects (check 7).

Two things we leave for ch. 3: `target === toRaw(receiver)` (a write that reached this proxy through the prototype chain of another object), and `hadKey` / `ADD`.

**Edge cases and constraints.**

- Adding a new key with the value `undefined` doesn't trigger in this chapter. `oldValue` is `undefined` (the key was missing) and so is `value`, so `hasChanged` says nothing changed, although `"later" in state` went from `false` to `true`. The original handles this with `hadKey`: adding a key is always an `ADD`, whatever the value. Ch. 3 adds that.
- `state.list.push(1)` is not seen by an effect that reads `state.list.length`. The engine sets index `0` first, which already extends `length`, so the later `length` write sees no change. Ch. 3 handles arrays (`ADD` on an integer key triggers `length`).
- Replacing an object with itself (`state.obj = state.obj`) doesn't trigger, and mutating a nested object isn't a write to its parent. Deep reactivity is ch. 3.

**Out of scope.**

- `hadKey`, `TriggerOpTypes.ADD`, `toRaw(receiver)`: ch. 3.
- The other input checks in `createReactiveObject` (already a proxy, `ReactiveFlags.SKIP` / `markRaw`, non-extensible objects, `targetTypeMap`): ch. 3.

**How it relates to the current code.** Ch. 0 said `shared/` would arrive in ch. 1; this item creates `src/shared/`. `reactive` from item 1.1 gains the input check, and the `set` trap from item 1.3 gains its condition. Ch. 0's folder test adds `shared` to its list.

### Design and Implementation

**Decisions.**

- **`src/shared/index.ts`, one file.** The original's `shared` package splits helpers across files (`general.ts`, `patchFlags.ts`, ...), and its `index.ts` re-exports them. We use one file until it grows.
- **`warn` in `src/reactivity/warning.ts`,** the original's file and text, `[Vue warn]` prefix included, so messages match the ones Vue users see.
- **The input check goes in `reactive`.** Ch. 3 moves it into `createReactiveObject`, where the original has it, once `readonly` and the shallow variants share it.
- **`set` triggers when `result && hasChanged(value, oldValue)`.** It reads `oldValue` from the raw target, before the write.
- **`console` is declared in `global.d.ts`, minimally.** The new lines are an `interface Console` with only `warn`, and `declare var console: Console`.

**Alternatives for the `console` type.**

- **Add `"DOM"` to `lib`.** It is one word, but `document` and `window` then type-check inside `reactivity/`, which ch. 0 deliberately prevented.
- **Install `@types/node`.** This is what Vue's root config does (`"types": [..., "node"]`). It adds a dependency, and it puts Node globals like `process` and `Buffer` into the types of code that also runs in browsers.
- **Declare only what we use (chosen).** It keeps ch. 0's guard and adds nothing to install. Declaring it as an `interface` matters. When ch. 6 adds `"DOM"`, lib.dom's own `interface Console` merges with ours (TypeScript merges interfaces with the same name), and its `declare var console: Console` has the identical type, so nothing conflicts. This was checked with `tsc` with and without `"DOM"`, and with `skipLibCheck` both on and off. An inline type, `declare var console: { warn(...): void }`, would instead clash with lib.dom's declaration: TS2403, "Subsequent variable declarations must have the same type". Our `skipLibCheck: true` would hide that error, because it skips type-checking every `.d.ts` file, our own `global.d.ts` included.

**Where we depart from the original.** `shared` is one file. The input check sits in `reactive` rather than `createReactiveObject`. `set` has no `hadKey`/`ADD` and no `toRaw(receiver)` check. We declare `console` ourselves rather than pulling in DOM or Node types.

**Things to watch out for.**

- **`typeof x === "object"` without `x !== null`.** `null` passes, and `new Proxy(null, ...)` throws.
- **`===` for change detection.** `NaN` then always counts as changed.
- **Reading `oldValue` after `Reflect.set`.** `hasChanged` is then always false, and nothing ever triggers. The tests catch it, but it is easy to introduce when reordering code.
- **A template literal with an arbitrary value in a warning.** It is fine until the value is a symbol. Use `String(value)`.
- **Spying on `console.warn` without restoring it.** The spy leaks into later tests in the same file. `mockRestore()` at the end of the test fixes that.
- **"Tests pass" with a `console` type error.** Vitest only strips types. Run `npm run typecheck`.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>vue/src/shared/index.ts</code> (new)</summary>

```ts
export const isObject = (val: unknown): val is Record<any, any> =>
  val !== null && typeof val === "object";

// Object.is: NaN is the same as NaN, but +0 and -0 differ
export const hasChanged = (value: any, oldValue: any): boolean =>
  !Object.is(value, oldValue);
```

The two functions are the original's, in this repo's quote style. Arrow-function constants, as in `general.ts`. The comment marks the two cases where `Object.is` differs from `===`.

</details>

<details>
<summary><code>vue/src/global.d.ts</code> (changed)</summary>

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

This file has no `import` or `export`, so the declarations are global, as ch. 0 explains. `warn(...data: any[])` copies lib.dom's signature exactly, so the merged interface ends up with one `warn`, not two overloads. Add a method here only when code starts to use it. Errors in this file are easy to miss: `skipLibCheck: true` skips all `.d.ts` files, so `tsc` doesn't check this one either.

</details>

<details>
<summary><code>vue/src/reactivity/warning.ts</code> (new)</summary>

```ts
export function warn(msg: string, ...args: any[]): void {
  console.warn(`[Vue warn] ${msg}`, ...args);
}
```

The original file, unchanged apart from quotes and semicolons. `...args` passes extra values to `console.warn` as separate arguments, so the console can show an object as an expandable value rather than as `[object Object]` in the string.

</details>

<details>
<summary><code>vue/src/reactivity/reactive.ts</code> (changed)</summary>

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

`reactivity` imports `shared`, which is the direction ch. 0 allows. The message text matches the original's with `isReadonly` false. `return target` hands back the bad argument instead of throwing, as Vue does, so a mistake doesn't break the rest of the app.

</details>

<details>
<summary><code>vue/src/reactivity/baseHandlers.ts</code> (changed)</summary>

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

`target` is retyped to `Record<string | symbol, unknown>` (the original's type) so that `target[key]` type-checks. The class still satisfies `ProxyHandler<object>`, because TypeScript checks method parameters bivariantly. Line 17 reads the old value from the raw object, before the write; line 19 skips both failed writes and unchanged values.

</details>

<details>
<summary><code>vue/src/shared/__tests__/index.spec.ts</code> (new)</summary>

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

Acceptance checks 1 and 2. `".."` imports the folder's `index.ts`, the way ch. 0's test imports each package folder.

</details>

<details>
<summary><code>vue/src/reactivity/__tests__/reactive.spec.ts</code> (changed)</summary>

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

Acceptance check 3. `mockImplementation(() => {})` keeps the expected warnings out of the test output, and `mockRestore()` puts the real `console.warn` back. `as any` stands in for a JavaScript caller, since TypeScript would reject `reactive(1)`. If `String()` were missing from the warning, the symbol line would throw inside `reactive` and fail the test.

</details>

<details>
<summary><code>vue/src/reactivity/__tests__/effect.spec.ts</code> (changed)</summary>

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

Acceptance checks 4–7. Each test counts runs with `vi.fn`: `1` means only the initial run. Under item 1.3's unconditional `trigger`, the first, second and fourth tests would each count `2`. The `-0` test pins the behavior that `Object.is` introduced, so a switch back to `===` would show up.

</details>

<details>
<summary><code>vue/src/__tests__/index.spec.ts</code> (changed)</summary>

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

Acceptance check 8. `shared` joins the list ch. 0 started, in dependency order from the bottom. Prettier wraps the array onto separate lines because it no longer fits on one.

</details>

Run it:

```sh
cd vue
npm test
npm run typecheck
```

Expected: `Test Files  5 passed (5)` and `Tests  31 passed (31)`. `npm run typecheck` exits with code 0. Without the `console` declaration in `global.d.ts`, the tests would still pass and only `tsc` would report TS2584.

### What Learnt

- `isObject` is `val !== null && typeof val === "object"`. The `null` check covers JavaScript's `typeof null === "object"` bug, and functions are excluded because their `typeof` is `"function"`, so Vue never makes a function reactive.
- Vue decides whether a write counts with `hasChanged = !Object.is(value, oldValue)`. Writing `NaN` over `NaN` reruns nothing, while `0` → `-0` does. Vue 3.0's hand-written NaN check was replaced by `Object.is` in #3837, which also made ±0 count as a change.
- `===` treats `NaN` as never equal to itself, SameValueZero (`Map`, `includes`) treats `NaN` as equal and `±0` as equal, and `Object.is` treats `NaN` as equal and `±0` as different. Pick the comparison on purpose.
- In a `set` trap, read the old value from the raw `target` before `Reflect.set`, and trigger only if the write succeeded and the value changed. Read after the write, and nothing ever triggers. Read through the proxy, and the write subscribes the writer.
- A template literal throws on a symbol, while `String(symbol)` works. Code that formats arbitrary values, such as warnings, should use `String()`.
- `console` is a host API, not ECMAScript, so `lib: ["ES2022"]` doesn't declare it. Declaring just `interface Console { warn }` keeps DOM types out, and it merges cleanly with lib.dom later because interfaces with the same name merge.
- Vue's dev warnings sit behind `__DEV__`. In production `reactive(1)` returns `1` silently, and the message text isn't even in the bundle.

## 1.5 Why Vue 3 Uses Proxy: The Limits Of `Object.defineProperty`

### Goal and Requirements

As a learner, I want to run Vue 2's getter/setter approach and our Proxy side by side on the same effects, so that I can see which writes each one detects and why Vue 3 switched.

Acceptance checks:

1. A key that existed when the object was made reactive: writing it → both versions rerun their effect.
2. A key added later: writing it → the getter/setter version doesn't rerun; the Proxy version does.
3. After `observe(obj)`, the own property `count` has a `get` accessor; after `reactive(raw)`, `raw.count` is still a plain data property `{ value: 0, writable: true, enumerable: true, configurable: true }`.
4. `Object.defineProperty([], "length", { get })` → throws `TypeError`. A `reactive` array: writing `list[0]` → the effect that reads `list[0]` reruns.
5. `Object.keys(new Map([["a", 1]]))` → `[]`. `new Proxy(new Map(...), {}).get("a")` → throws `TypeError`.

### Analysis

**What the switch means to someone using Vue.** Vue 2's docs had a page section called "Change Detection Caveats". It listed what Vue 2 couldn't see, and the workarounds:

```js
// Vue 2
this.user.age = 30; // not reactive if `age` wasn't in data() from the start
this.$set(this.user, "age", 30); // the workaround
this.items[0] = "x"; // not reactive
this.$set(this.items, 0, "x"); // or this.items.splice(0, 1, "x")
this.items.length = 0; // not reactive
```

In Vue 3, all of these are plain assignments, and `$set` / `Vue.set` no longer exist. This item shows the mechanical reason.

**Concept: accessor properties.** `Object.defineProperty` replaces a property's value with a `get`/`set` pair:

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

The getter and setter belong to *one existing property*. A property that doesn't exist yet has no accessor, so writing it runs no Vue code. That is the root of every caveat in the list above.

**How Vue 2 does it.** `src/core/observer/index.ts` in vuejs/vue v2.7.16, `defineReactive`, lines 128–210, trimmed:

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

Compare this with items 1.2 and 1.3:

- **`const dep = new Dep()` in the closure.** Each property gets its own accessor pair, so each can keep its own dep in a local variable. There's no `targetMap`.
- **`Dep.target`** is Vue 2's `activeEffect`: the watcher currently running.
- **`hasChanged`** guards the write, as in item 1.4.
- **`observe(val)`** recurses eagerly into nested objects when the property is defined. Creating reactive data walks the whole tree up front.
- **`configurable === false` → return.** A property that can't be redefined can't be made reactive at all.

The workaround for new keys is the `set` function in the same file (line 221): it defines the new property with `defineReactive`, then notifies a second dep kept on the object's `__ob__` (its `Observer`).

Arrays get special treatment in `src/core/observer/array.ts`. Vue 2 doesn't define accessors on indices. Instead it puts an object between the array and `Array.prototype` whose seven mutating methods (`push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`) call the real method and then notify. So `items.push(x)` is reactive and `items[0] = x` is not. Inference: accessors on every index would cost one getter/setter pair per element, and indices added later would still be invisible.

**Concept: why `length` can't be intercepted.** An array's `length` is an own property that is non-configurable, so it can't be redefined:

```ts
Object.defineProperty([], "length", { get: () => 0 });
// TypeError: Cannot redefine property: length
```

No library built on `defineProperty` can see `arr.length = 0`. A Proxy sees it as an ordinary `set` with the key `"length"`.

**Concept: internal slots.** A `Map` keeps its entries in an internal slot, `[[MapData]]`, not in properties. `Object.keys(map)` is `[]`, and there is nothing for `defineProperty` to wrap. Vue 2 had no reactivity for `Map` or `Set` at all.

A Proxy can intercept the method *calls*, but it doesn't solve the problem by itself. `proxy.get("a")` finds `Map.prototype.get` through the `get` trap, then calls it with `this === proxy`. The proxy has no `[[MapData]]` slot, so the method throws:

```ts
const proxy = new Proxy(new Map([["a", 1]]), {});
proxy.get("a"); // TypeError: Method Map.prototype.get called on incompatible receiver #<Map>
```

That is why Vue 3 has separate `collectionHandlers`: they return wrapped methods that call the real method on the raw map and track or trigger around the call (ch. 3, optional).

**Concept: what a Proxy intercepts.** A Proxy intercepts *operations on an object*, not *properties*. One `set` trap sees every key, including keys that don't exist yet (check 2), indices (check 4) and `length`. With more traps (ch. 3) it also sees `in`, `delete` and key enumeration, none of which an accessor can see. And because the proxy is a separate object, the raw object stays untouched (check 3): no accessors installed, no `__ob__` added.

**What Proxy costs.**

- **Identity.** `reactive(raw) !== raw`. Code that compares objects, or uses them as `Set` members or `WeakMap` keys, has to be consistent about which one it holds. Ch. 3 adds `toRaw`, and array methods like `includes` that search for both (`searchProxy`).
- **No polyfill.** A Proxy can't be emulated with older language features, so Vue 3 doesn't support IE11, which lacks Proxy.
- **Raw writes are invisible.** A write to `raw` skips the trap. Vue 2's accessors sat on the object itself, so every write through any reference was seen.

**Edge cases and constraints.** Our Proxy version isn't complete yet either. `delete`, `in`, `for...in` and `push`'s effect on `length` need ch. 3. The point of this item is what each mechanism *can* see once fully built: an accessor can never see a new key, `length`, or a Map entry, while ch. 3 gives the Proxy all three.

**Out of scope.** The full Vue 2 observer: `__ob__`, `Vue.set` / `Vue.delete`, array method patching, nested `observe`. Map and Set handlers: ch. 3 (optional).

**How it relates to the current code.** This item adds no source code, only a test file. It reuses our `ReactiveEffect`, `effect` and `activeEffect` for the Vue 2-style version, so the only difference between the two sides is the interception mechanism.

### Design and Implementation

**Decisions.**

- **A cut-down `defineReactive` and `observe` inside the test file.** They are about 20 lines. They belong in a test, not `src/`, because they demonstrate a rejected design rather than ship one.
- **The same effect machinery on both sides.** The Vue 2-style getter adds `activeEffect` to a closure `Set`, and the setter runs a copy of it, just as item 1.3's `track` and `trigger` do. Both sides use the same `hasChanged`. With everything else equal, each check differs only in how the write is intercepted.
- **The dep lives in the getter's closure, as in Vue 2.** This is the contrast with item 1.2. An accessor per property gives each dep a natural home, while a shared Proxy handler forces the `targetMap` side table.
- **Platform facts are tested directly.** `length` is non-configurable and a Map has no own keys; these are properties of JavaScript, not of our code, so the tests assert them without either implementation.

**Where we depart from the original.** The Vue 2 side omits nested `observe`, `__ob__`, `Vue.set`, the array method patches, and support for existing getters and setters (`property.get` / `property.set`). None of these changes which writes an accessor can detect.

**Things to watch out for.**

- **Concluding "Proxy is strictly better".** It trades a set of blind spots for an identity problem, and it can't be polyfilled. Vue 3 pays for this with `toRaw`, `markRaw` and the array search instruments (ch. 3).
- **Testing Map support with a bare Proxy and concluding it works.** `new Proxy(map, {})` throws on the first method call. Collections need their own handlers.
- **Writing to the raw object and expecting updates.** With accessors that worked; with a Proxy it doesn't. Keep the proxy, drop the raw.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>vue/src/reactivity/__tests__/proxyVsDefineProperty.spec.ts</code> (new)</summary>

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

`defineReactive` keeps the shape of Vue 2's: `dep` and `val` live in the closure, the getter records the running effect, and the setter checks `hasChanged`, stores the value, and reruns a copy of the dep. `observe` walks only the keys that exist when it is called. That walk is exactly what new keys miss.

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

The five tests are acceptance checks 1–5. The first test is the control: it shows the Vue 2 side works for keys it knows about, so the failure in the second test is about new keys, not a broken helper. In the second test, `old.later = 1` creates an ordinary data property, so `a` stays `undefined` even though the effect ran once and read `later`. The last test uses a bare `new Proxy(map, {})`, not `reactive`, so it stays true after ch. 3 gives `reactive` collection handlers.

</details>

Run it:

```sh
cd vue
npm test
npm run typecheck
```

Expected: `Test Files  6 passed (6)` and `Tests  36 passed (36)`. `npm run typecheck` exits with code 0.

### What Learnt

- `Object.defineProperty` intercepts one *existing* property through its getter/setter. A property added later is ordinary and invisible, which is why Vue 2 needed `Vue.set` / `this.$set`.
- An array's `length` is non-configurable and a `Map`'s entries live in the internal `[[MapData]]` slot, so neither can be intercepted with accessors. A Proxy sees `length` as an ordinary `set`.
- A Proxy intercepts operations on the whole object, so one `set` trap sees every key, including new keys and array indices, and the raw object is left untouched.
- Map and Set methods called through a bare Proxy throw "incompatible receiver", because the proxy lacks the internal slot. Vue 3 needs separate collection handlers that call the methods on the raw object.
- Vue 2 kept each property's dep in its accessor's closure. A Proxy's handler is shared by all properties of all objects, so Vue 3 moved the deps into the `targetMap` side table.
- Proxy costs something: `proxy !== raw` identity issues, writes to the raw object going unseen, and no possible polyfill (Vue 3 dropped IE11).
- Vue 2 walked and converted whole object trees up front (`observe` recursion). Vue 3's Proxy makes it possible to convert nested objects only when they are read (ch. 3).
