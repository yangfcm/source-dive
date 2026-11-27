# Vue 3 learning and build roadmap

Rebuild Vue 3's core from scratch to understand how it works inside and why it is designed the way it is.

- **Language**: TypeScript.
- **Reference source**: `packages/` in the vuejs/core repository: `reactivity`, `runtime-core`, `runtime-dom`, `compiler-core`.
- **Tests**: Vitest; jsdom from the renderer onward.
- **Layout**: subfolders under `src/` that mirror the official packages (`reactivity/`, `runtime-core/`, `runtime-dom/`, `compiler-core/`). They are plain folders, not a monorepo.
- **Order**: by dependency. Each chapter only uses what earlier chapters built.
- **How we work**: each item in a chapter is one small version that runs and is tested. `task-mentor` writes the teaching doc for a chapter or an item (`docs/chNN-<slug>.zh.md` / `.en.md`); the code goes into `src/` when needed.

## Phase A: reactivity (ch. 0–6, `reactivity`)

### Ch. 0 Setup
- `package.json`, TypeScript, Vitest, and the subfolder structure above.

### Ch. 1 `reactive` and `effect`
- Intercept `get` / `set` with a Proxy.
- How dependencies are stored: `targetMap` (WeakMap) → Map → Set.
- `activeEffect`, `track`, `trigger`.
- Why Vue 3 uses Proxy while Vue 2 used `Object.defineProperty`, and the limits of each.

### Ch. 2 Advanced `effect`
- Cleaning up stale dependencies when branches switch (cleanup).
- Nested effects: restore the outer `activeEffect` with a stack or parent pointer.
- Avoiding infinite recursion when an effect changes data it reads.
- The `scheduler` option and `stop`.

### Ch. 3 Complete Proxy traps
- `has` / `deleteProperty` / `ownKeys`, and `ITERATE_KEY` (`for...in`, adding and deleting properties).
- `Reflect` and `receiver`: why `this` inside a getter must point to the proxy.
- Lazy deep reactivity: convert nested objects only when accessed. The same object always returns the same proxy (the `reactiveMap` cache).
- `readonly`, `shallowReactive`, `shallowReadonly`, `toRaw`, `markRaw`.
- Arrays: how `length` and indices affect each other; the identity problem of `includes` / `indexOf` between proxy and raw objects; pausing tracking during `push` (`pauseTracking`).
- Collection handlers for Map / Set.

### Ch. 4 `ref` and `computed`
- `RefImpl` and `.value`: why primitives need a ref.
- `toRef` / `toRefs`; `proxyRefs`: how templates unwrap refs automatically.
- `computed`: lazy evaluation and the dirty flag. It is an effect itself and also a dependency of others.

### Ch. 5 `watch` and the scheduler
- Watch sources: ref, reactive, getter, array.
- `deep` (`traverse`), `immediate`, `onCleanup` (handling async races).
- `flush: 'pre' | 'post' | 'sync'`.
- The scheduler: `queueJob`, de-duplication, ordering by id; `nextTick` on Promise microtasks.

After ch. 5 you have a reactivity library that works on its own.

### Ch. 6 Deep dives (optional)
- `effectScope`: collecting and stopping effects in bulk.
- Vue 3.5's reactivity refactor: version counting and doubly linked lists (`Dep`, `Link`, `Subscriber`). Compare it with the classic Set-based design from ch. 1–4 to see which performance problems it solves.

## Phase B: renderer (ch. 7–11, `runtime-core` / `runtime-dom`)

### Ch. 7 vnodes and mounting
- The vnode structure, `h()`, `shapeFlag`.
- `createRenderer(options)`: DOM operations (`nodeOps`, `patchProp`) are passed in as parameters. This is how custom renderers work.
- Mounting elements; props: HTML attributes vs. DOM properties, normalizing class / style.
- Events: invoker caching, and using timestamps to fix the timing problem between bubbling and updates.

### Ch. 8 `patch` updates
- Updating props.
- The 3×3 children cases: text, array, empty.
- `unmount`.
- `Fragment`, `Text`, `Comment`.

### Ch. 9 Children diff
- Simple diff → double-ended diff (Vue 2) → fast diff (Vue 3).
- Fast diff: handle the common prefix and suffix first, then use a key map and the longest increasing subsequence (LIS) to find the fewest moves.

### Ch. 10 Components
- Component vnodes and component instances.
- `setup` returns state or a render function.
- Splitting props and attrs, `emit`, slots.
- Component updates: render runs inside an effect, and the scheduler (`queueJob`) batches updates.
- Lifecycle hooks registered through `currentInstance` (`onMounted` and so on).
- `provide` / `inject`.

### Ch. 11 `createApp`
- `createApp`, `mount`, `app.use` / `app.component` and the plugin mechanism.

After ch. 11 you have a Vue whose components are written with render functions.

## Phase C: compiler (ch. 12–15, `compiler-core`)

### Ch. 12 parse
- Template → AST with a state-machine tokenizer (Vue 3.4 rewrote the parser on a tokenizer based on htmlparser2's).
- Elements, attributes, text, `{{ }}` interpolation, directives.

### Ch. 13 transform
- Plugin-style transforms: `nodeTransforms`, `directiveTransforms`.
- `v-if`, `v-for`, `v-on`, `v-bind`.
- Building `codegenNode` and collecting the runtime helpers it needs.

### Ch. 14 codegen
- Generate the render function's source string (`_createElementVNode`, `_toDisplayString` and so on).
- Compile it with `new Function` and hook it up to the component `template` option (runtime compilation).

### Ch. 15 Compiler optimizations
- Static hoisting, patch flags, the block tree (`dynamicChildren`).
- How the runtime uses this information to skip diffing. This chapter connects the compiler and the renderer.

## Phase D: wrap-up (ch. 16)

### Ch. 16 Wrap-up
- Build a todo app with your own Vue to tie every part together.
- A module dependency diagram as a review.
- Deep dives (optional): `KeepAlive`, `Teleport`, `Transition`, async components.
