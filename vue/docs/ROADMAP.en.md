# Vue 3 learning and build roadmap

Rebuild Vue 3's core from scratch to understand how it works inside and why it is designed the way it is.

- **Language**: TypeScript.
- **Reference source**: `packages/` in the vuejs/core repository at v3.5.46, the latest stable release. The packages we follow are `reactivity`, `runtime-core`, `runtime-dom`, `compiler-core`, `compiler-dom` and `shared`, plus `server-renderer` and `compiler-sfc` in optional chapters. 3.5's reactivity uses linked lists and version counting. Ch. 1–4 build the simpler Set-based design that came before it, and ch. 16 refactors it to 3.5's design.
- **Tests**: Vitest; jsdom from ch. 6 onward.
- **Layout**: subfolders under `src/` that mirror the official packages (`reactivity/`, `runtime-core/`, `runtime-dom/`, `compiler-core/`). Each later folder is added in the chapter that first needs it: `shared/` in ch. 1, `compiler-dom/` in ch. 12, `server-renderer/` and `compiler-sfc/` in optional chapters. They are plain folders, not a monorepo.
- **Order**: by dependency. Each chapter only uses what earlier chapters built.
- **Scope**: chapters and items without a mark are required: the core mechanisms and important features. Those marked (optional) are advanced or extension features. Skipping any of them leaves the rest of the project working.
- **How we work**: each item in a chapter is one small version that runs and is tested. `task-mentor` writes the teaching doc for a chapter or an item (`docs/chNN-<slug>.zh.md` / `.en.md`); the code goes into `src/` when needed.

## Phase A: reactivity (ch. 0–5)

### Ch. 0 Setup
- `package.json`, TypeScript, Vitest, and the subfolder structure above.

### Ch. 1 `reactive` and `effect`
Reference: `reactivity/src/reactive.ts`, `reactivity/src/dep.ts`, `reactivity/src/effect.ts`
- Intercept `get` / `set` with a Proxy: `reactive` wraps the target with `mutableHandlers`.
- How dependencies are stored: `targetMap` (WeakMap) → Map → the effects for each key. We store them in a Set, as Vue did before 3.5.
- `ReactiveEffect`, `effect`, `track`, `trigger`. 3.5 calls the running effect `activeSub`; older versions called it `activeEffect`.
- The first helpers in `shared/`: `isObject`, and `hasChanged`, which uses `Object.is` so that writing `NaN` again doesn't trigger.
- Why Vue 3 uses Proxy while Vue 2 used `Object.defineProperty`, and the limits of each: added properties, array indices, Map and Set.

### Ch. 2 Advanced `effect`
Reference: `reactivity/src/effect.ts`
- Cleaning up stale dependencies when branches switch (`ok ? a : b`). We clear the deps before each run; 3.5's `prepareDeps` / `cleanupDeps` come in ch. 16.
- Nested effects: `ReactiveEffect.run` saves the outer effect in `prevEffect` and restores it afterwards. Vue 3.0 used an effect stack instead.
- Avoiding infinite recursion when an effect changes data it reads (`count++` inside the effect), and the `EffectFlags.ALLOW_RECURSE` exception.
- The `scheduler` option and `stop` (`EffectFlags.ACTIVE`).

### Ch. 3 Complete Proxy traps
Reference: `reactivity/src/baseHandlers.ts`, `reactivity/src/arrayInstrumentations.ts`, `reactivity/src/collectionHandlers.ts`
- `has` / `deleteProperty` / `ownKeys`, and `ITERATE_KEY`: `for...in`, adding and deleting properties, and why `TriggerOpTypes.ADD` and `SET` trigger different keys.
- `Reflect` and `receiver`: why `this` inside a getter must point to the proxy, and how `ReactiveFlags.RAW` stops a proxy on the prototype chain from triggering twice.
- Lazy deep reactivity: convert nested objects only when they are accessed. The same object always returns the same proxy (the `reactiveMap` cache).
- `readonly`, `shallowReactive`, `shallowReadonly`, `toRaw`, `markRaw`: one `BaseReactiveHandler` with the subclasses `MutableReactiveHandler` and `ReadonlyReactiveHandler`.
- Arrays: how `length` and indices affect each other; `includes` / `indexOf` across proxy and raw objects (`searchProxy`); pausing tracking during `push` (`noTracking`, `pauseTracking` / `resetTracking`); iteration methods tracking `ARRAY_ITERATE_KEY`.
- (optional) Map and Set: `mutableCollectionHandlers`, `createInstrumentations`, `MAP_KEY_ITERATE_KEY`, and how `targetTypeMap` picks the handler.

### Ch. 4 `ref` and `computed`
Reference: `reactivity/src/ref.ts`, `reactivity/src/computed.ts`
- `RefImpl` and `.value`: why primitives need a ref, and why `ref(obj)` makes the object reactive (`toReactive`). `shallowRef` skips that conversion; ch. 10's `useTemplateRef` uses it.
- `isRef`, `unref`, `toRef` / `toRefs` (`ObjectRefImpl`), and `proxyRefs` (`shallowUnwrapHandlers`): how templates unwrap refs automatically.
- `computed` (`ComputedRefImpl`): lazy evaluation and the dirty flag (`EffectFlags.DIRTY`). A computed is an effect itself and also a dependency of other effects.
- (optional) `triggerRef`, and `customRef` with a debounced ref as the example.

### Ch. 5 `watch`, the scheduler, and `effectScope`
Reference: `reactivity/src/watch.ts`, `reactivity/src/effectScope.ts`, `runtime-core/src/apiWatch.ts`, `runtime-core/src/scheduler.ts`
- Watch sources: ref, reactive, getter, array. Since 3.5 the core of `watch` lives in `reactivity`, and runtime-core's `doWatch` adds scheduling on top.
- `deep` (`traverse`), `immediate`, `once`, and cleanup (`onCleanup`, `onWatcherCleanup`) for async races. `watchEffect`.
- The scheduler: `queueJob`, de-duplication (`SchedulerJobFlags.QUEUED`), ordering by id (`findInsertionIndex`), `flushJobs`, and `nextTick` on a Promise microtask.
- `flush: 'pre' | 'post' | 'sync'`: `flushPreFlushCbs`, `queuePostFlushCb`, `flushPostFlushCbs`.
- `effectScope` (`EffectScope`, `onScopeDispose`): collect effects and stop them together. Ch. 9 uses it to stop the watchers a component creates when it unmounts.

After ch. 5 you have a reactivity library that works on its own.

## Phase B: renderer (ch. 6–8)

### Ch. 6 vnodes and mounting
Reference: `runtime-core/src/vnode.ts`, `runtime-core/src/h.ts`, `runtime-core/src/renderer.ts`, `runtime-dom/src/nodeOps.ts`, `runtime-dom/src/patchProp.ts`
- The vnode structure, `h()`, `createVNode`, and `ShapeFlags`: one bitmask records both the vnode's type and its children's type (`normalizeChildren`).
- `createRenderer(options)`: DOM operations (`nodeOps`, `patchProp`) are passed in as parameters, and `baseCreateRenderer` never touches the DOM. This is how custom renderers work.
- Mounting elements (`mountElement`). Props: HTML attributes vs. DOM properties (`shouldSetAsProp`, `patchAttr`, `patchDOMProp`); normalizing class and style (`normalizeClass`, `normalizeStyle`, `patchClass`, `patchStyle`).
- Events (`patchEvent`): invoker caching (`createInvoker`), and how the `attached` timestamp, checked against `_vts` on the event, fixes the timing problem between bubbling and updates.
- (optional) A renderer with no DOM, like Vue's own `runtime-test` package (`serializeInner`): the test renderer Vue's runtime-core tests run on.

### Ch. 7 `patch` updates
Reference: `runtime-core/src/renderer.ts`
- `patch` and `isSameVNodeType` (same type and same key): when a node is updated and when it is replaced.
- Updating props: `patchElement`, `patchProps`.
- `patchChildren`: the 3×3 cases of text, array and empty children.
- `unmount` and `remove`.
- `Fragment`, `Text`, `Comment`: `processFragment`, `processText`, `processCommentNode`.

### Ch. 8 Children diff
Reference: `runtime-core/src/renderer.ts`
- Simple diff → double-ended diff (Vue 2) → fast diff (Vue 3). Build the first two as comparisons; Vue 3's source only has the third.
- `patchKeyedChildren`: handle the common prefix and suffix first, then map keys (`keyToNewIndexMap`, `newIndexToOldIndexMap`) and find which nodes moved.
- `getSequence`: the longest increasing subsequence in O(n log n), which gives the fewest DOM moves.
- `patchUnkeyedChildren`: what happens without keys, and why using the index as the key causes bugs.

## Phase C: components and the app (ch. 9–11)

### Ch. 9 Components
Reference: `runtime-core/src/component.ts`, `runtime-core/src/componentProps.ts`, `runtime-core/src/componentEmits.ts`, `runtime-core/src/componentSlots.ts`, `runtime-core/src/componentRenderUtils.ts`
- Component vnodes and component instances: `mountComponent`, `createComponentInstance`, `setupComponent`.
- `setup` returns state or a render function (`handleSetupResult`). The state is wrapped with `proxyRefs`, and render functions reach it through `PublicInstanceProxyHandlers`.
- Component updates: render runs inside an effect (`setupRenderEffect`, `componentUpdateFn`, `renderComponentRoot`), the scheduler (`queueJob`) batches updates, and `shouldUpdateComponent` skips children whose props didn't change.
- Splitting props and attrs: `initProps`, `updateProps`, `normalizePropsOptions`, attrs falling through to the root element (`inheritAttrs`), and why props are `shallowReactive`.
- `emit`: finding the matching `on…` handler in props (`toHandlerKey`), and `normalizeEmitsOptions`.
- Slots: `initSlots`, `renderSlot`, and why slots are functions: the child calls them during its own render, so the child tracks what they read.

### Ch. 10 Lifecycle, injection and template refs
Reference: `runtime-core/src/apiLifecycle.ts`, `runtime-core/src/apiInject.ts`, `runtime-core/src/rendererTemplateRef.ts`
- Lifecycle hooks registered through `currentInstance` (`setCurrentInstance`, `injectHook`, `createHook`): `onMounted`, `onUpdated`, `onUnmounted` and the rest. Mounted hooks run after the flush (`queuePostFlushCb`), and unmounting stops the component's `EffectScope`.
- `provide` / `inject`: `provides` objects chained with `Object.create(parentProvides)`, so a lookup walks up the component tree.
- Template refs: `setRef` and `useTemplateRef`.
- (optional) Error handling: `callWithErrorHandling`, `callWithAsyncErrorHandling`, `handleError`, `onErrorCaptured`, and `app.config.errorHandler`.

### Ch. 11 `createApp` and directives
Reference: `runtime-core/src/apiCreateApp.ts`, `runtime-core/src/directives.ts`, `runtime-core/src/helpers/resolveAssets.ts`, `runtime-dom/src/directives/`
- `createApp` (`createAppAPI`, `createAppContext`), `mount` (`normalizeContainer`), `unmount`.
- `app.use` and the plugin mechanism; `app.component` / `app.directive` and how `resolveComponent` finds them; `app.provide`; `app.config.globalProperties`.
- Custom directives: `withDirectives`, `invokeDirectiveHook`, and when each hook runs relative to the renderer.
- `vShow`, and `v-model` on form elements: `vModelText` (the `lazy` / `trim` / `number` modifiers, and waiting for IME composition to end), `vModelCheckbox`, `vModelSelect`, `looseEqual`.
- `v-on` modifiers at run time: `withModifiers`, `withKeys`.

After ch. 11 you have a Vue whose components are written with render functions.

## Phase D: compiler (ch. 12–14)

### Ch. 12 parse
Reference: `compiler-core/src/tokenizer.ts`, `compiler-core/src/parser.ts`, `compiler-core/src/ast.ts`, `compiler-dom/src/parserOptions.ts`
- Template → tokens with a state-machine `Tokenizer` (`State`). Vue 3.4 rewrote the parser on a tokenizer adapted from htmlparser2.
- `baseParse` → AST (`NodeTypes`, `createRoot`): elements, attributes, text, `{{ }}` interpolation, and directives with their `:` / `@` / `#` shorthands.
- What the DOM adds in `compiler-dom`: `parserOptions`, `isVoidTag`, namespaces for SVG and MathML.
- Parse errors with source locations (`compiler-core/src/errors.ts`): unclosed tags, missing end tags.

### Ch. 13 transform
Reference: `compiler-core/src/transform.ts`, `compiler-core/src/transforms/`, `compiler-dom/src/transforms/`
- Plugin-style transforms: `transform`, `createTransformContext`, `traverseNode`, `nodeTransforms`, `directiveTransforms`, and exit functions that run after the children are done.
- `transformElement` builds `codegenNode` (`createVNodeCall`); `transformText` merges adjacent text; `transformExpression` (`processExpression`, `prefixIdentifiers`) rewrites `count` to `_ctx.count`.
- `v-if` (`transformIf`) and `v-for` (`transformFor`, with `renderList` at run time).
- `v-on` (`transformOn`), `v-bind` (`transformBind`), `v-model` (`transformModel` in both compiler-core and compiler-dom), `v-show` (`transformShow`), `v-html` / `v-text`.
- `v-slot` and slots: `buildSlots`, `withCtx`, and `transformSlotOutlet` for `<slot>`.
- Collecting the runtime helpers the code needs (`context.helper`, `helperNameMap`).

### Ch. 14 codegen and runtime compilation
Reference: `compiler-core/src/codegen.ts`, `compiler-core/src/compile.ts`, `vue/src/index.ts`
- `generate` and `createCodegenContext`: produce the render function's source string. It calls runtime helpers such as `createElementVNode` (`CREATE_ELEMENT_VNODE`) and `toDisplayString` (`TO_DISPLAY_STRING`) under `_`-prefixed aliases.
- Two ways to reach component state: `_ctx.` prefixes (when `prefixIdentifiers` is on) vs. a `with (_ctx)` block (in browser builds), and the tradeoff between them.
- `baseCompile` and `getBaseTransformPreset`; compiler-dom's `compile` adds `DOMNodeTransforms`.
- Runtime compilation: `compileToFunction` with `new Function`, its compile cache, and `registerRuntimeCompiler`, which hooks it into the `template` option in `finishComponentSetup`.

## Phase E: wrap-up (ch. 15)

### Ch. 15 Wrap-up
- Build a todo app with your own Vue: templates, components, props and `emit`, `v-for` / `v-if` / `v-model`, `watch`, and `provide` / `inject`.
- A module dependency diagram as a review.

After ch. 15 the required part is complete: a Vue that compiles templates at run time, and mounts and updates components in the browser. The optional chapters below can be done in any order.

## Phase F: reactivity internals (optional, ch. 16)

### Ch. 16 Vue 3.5's reactivity refactor (optional)
Reference: `reactivity/src/dep.ts`, `reactivity/src/effect.ts`, `reactivity/src/computed.ts`
- `Dep`, `Link`, `Subscriber`: doubly linked lists replace the Sets from ch. 1. Each `Link` node joins one dep and one subscriber.
- Version counting: each dep's `version` and the `globalVersion`, and how `prepareDeps` / `cleanupDeps` drop stale dependencies without clearing everything before each run.
- Batching: `startBatch`, `endBatch`, `batch`.
- Computed in 3.5 (`refreshComputed`): a computed that nobody reads unsubscribes from its deps, so it can be garbage-collected.
- A benchmark against the Set-based design from ch. 1–4, to see which performance problems the refactor solves.

## Phase G: compiler optimizations (optional, ch. 17)

### Ch. 17 Compiler-informed updates (optional)
Reference: `shared/src/patchFlags.ts`, `compiler-core/src/transforms/cacheStatic.ts`, `runtime-core/src/renderer.ts`
- `PatchFlags`: the compiler marks what can change, and `patchElement` takes fast paths for text, class, style and `dynamicProps`.
- The block tree: `openBlock`, `createBlock`, `blockStack`, `setupBlock`, `dynamicChildren`, `patchBlockChildren`; why `v-if` and `v-for` must open their own blocks.
- Static content: `cacheStatic`, `getConstantType`, `ConstantTypes`. 3.5 changed hoisting static nodes to caching them per instance (changelog: #11067).
- `v-once` (`transformOnce`) and `v-memo` (`transformMemo`, `withMemo`).
- `stringifyStatic` in compiler-dom: large static subtrees become one HTML string.
- A benchmark against the full diff from ch. 8.

## Phase H: built-in components (optional, ch. 18–20)

### Ch. 18 `KeepAlive` and `Teleport` (optional)
Reference: `runtime-core/src/components/KeepAlive.ts`, `runtime-core/src/components/Teleport.ts`
- `KeepAliveImpl`: a cache of component vnodes with `include` / `exclude` / `max` (LRU, `pruneCacheEntry`).
- How the renderer cooperates: `ShapeFlags.COMPONENT_SHOULD_KEEP_ALIVE` / `COMPONENT_KEPT_ALIVE`, `activate` / `deactivate` on `sharedContext`, and `onActivated` / `onDeactivated`.
- `TeleportImpl`: render children into another container (`to`, `disabled`), with `process` and `move` driven by the renderer's internals.

### Ch. 19 Transitions (optional)
Reference: `runtime-core/src/components/BaseTransition.ts`, `runtime-dom/src/components/Transition.ts`, `runtime-dom/src/components/TransitionGroup.ts`
- `BaseTransition`: enter and leave hooks in runtime-core with no DOM code, and `mode: 'out-in'`.
- `Transition` and `resolveTransitionProps`: CSS classes added frame by frame (`nextFrame`) and removed when the transition ends.
- `TransitionGroup`: moving list items with the FLIP technique.
- Testing animation code with fake timers.

### Ch. 20 Async components and `Suspense` (optional)
Reference: `runtime-core/src/apiAsyncComponent.ts`, `runtime-core/src/components/Suspense.ts`
- `defineAsyncComponent`: `loader`, `loadingComponent`, `delay`, `timeout`, retrying after an error.
- `SuspenseImpl`: render the pending branch offscreen, wait for async `setup` (`registerDep`), then swap in the resolved branch.

## Phase I: other ways to write and run Vue (optional, ch. 21–23)

### Ch. 21 Options API (optional)
Reference: `runtime-core/src/componentOptions.ts`, `runtime-core/src/componentPublicInstance.ts`
- `applyOptions`: `data`, `computed`, `methods`, `watch` and the lifecycle options, built on the Composition API from earlier chapters.
- `this` in options: the lookup order in `PublicInstanceProxyHandlers` and its `accessCache`.
- `mixins` and `extends`: `resolveMergedOptions`, `mergeOptions`.
- The `__FEATURE_OPTIONS_API__` flag: why apps that don't use the Options API can drop it at build time.

### Ch. 22 Server-side rendering and hydration (optional)
Reference: `server-renderer/src/render.ts`, `server-renderer/src/renderToString.ts`, `runtime-core/src/hydration.ts`
- `renderToString`: `renderComponentVNode` and `renderVNode` walk the vnode tree into an HTML string; `ssrRenderAttrs` and `escapeHtml` keep it safe.
- `createSSRApp` and `createHydrationFunctions`: attach the existing DOM to vnodes (`hydrateNode`) instead of creating it again.
- Hydration mismatches: how they are detected and recovered from.

### Ch. 23 Single-file components (optional)
Reference: `compiler-sfc/src/parse.ts`, `compiler-sfc/src/compileTemplate.ts`, `compiler-sfc/src/compileStyle.ts`
- `parse`: split a `.vue` file into an `SFCDescriptor` (template, script, styles).
- `compileTemplate`: compile the template block with the compiler from ch. 12–14.
- Scoped CSS: `compileStyle` with `pluginScoped` rewrites selectors, and the renderer adds the attribute (`scopeId`, `setScopeId`).
- `<script setup>` (`compileScript`): discuss the design, not built now. It needs a full JavaScript parser.

## Not covered

- `vue-compat`: the Vue 2 migration build, a compatibility layer over deprecated APIs.
- `compiler-ssr`: it generates string-concatenation code for SSR. Ch. 22 renders vnodes to strings instead, and ch. 14 covers the codegen ideas.
- `defineCustomElement`: wraps a component as a Web Component. It is DOM glue rather than a new Vue mechanism.
- Devtools and HMR (`devtools.ts`, `hmr.ts`): tooling integration.
- TypeScript-only APIs (`defineComponent` typing, `PropType`, utility types): type-level work. At run time, `defineComponent` mostly returns its argument.
- JSX: compiled by an external Babel or TypeScript plugin into the `h()` calls that ch. 6 already covers.
- Vapor mode and the reactivity rewrite in 3.6: still at release candidate, and not in the 3.5 reference source.
- Build formats (Rollup, esm-bundler vs. global builds): build tooling. Ch. 0 covers the compile-time flag idea.
