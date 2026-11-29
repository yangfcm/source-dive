# Vue 3 学习与构建路线图

从零实现 Vue 3 的核心，目的是理解它内部怎么工作、为什么这样设计。

- **语言**：TypeScript。
- **参考源码**：vuejs/core 仓库 v3.5.46（最新稳定版）的 `packages/`。我们跟随的 package 是 `reactivity`、`runtime-core`、`runtime-dom`、`compiler-core`、`compiler-dom` 和 `shared`，选做章节还会用到 `server-renderer` 和 `compiler-sfc`。3.5 的响应式系统用链表和版本计数实现。第 1–4 章先实现在它之前的、更简单的基于 Set 的设计，第 16 章再重构成 3.5 的设计。
- **测试**：Vitest；从第 6 章开始用 jsdom。
- **目录结构**：`src/` 下按官方的 package 划分子目录（`reactivity/`、`runtime-core/`、`runtime-dom/`、`compiler-core/`）。后续目录在第一次需要它的章节加入：`shared/` 在第 1 章，`compiler-dom/` 在第 12 章，`server-renderer/` 和 `compiler-sfc/` 在选做章节。它们只是普通目录，不做 monorepo。
- **顺序**：按依赖关系排列，每一章只用到前面已经写好的部分。
- **范围**：没有标记的章节和项是必做的：核心机制和重要功能。标了（选做）的是高级或扩展功能。跳过其中任何一项，项目的其余部分照样能工作。
- **推进方式**：每一章下的每一项是一个能运行、有测试的小版本。用 `task-mentor` 为一章或一项生成教学文档（`docs/chNN-<slug>.zh.md` / `.en.md`），代码在需要时再写进 `src/`。

## 阶段 A：响应式系统（第 0–5 章）

### 第 0 章 工程搭建
- `package.json`、TypeScript、Vitest，按上面的子目录建好结构。

### 第 1 章 `reactive` 和 `effect`
参考：`reactivity/src/reactive.ts`、`reactivity/src/dep.ts`、`reactivity/src/effect.ts`
- 用 Proxy 拦截 `get` / `set`：`reactive` 用 `mutableHandlers` 包装目标对象。
- 依赖怎么存：`targetMap`（WeakMap）→ Map → 每个 key 对应的 effect。我们像 3.5 之前的 Vue 一样，用 Set 存放它们。
- `ReactiveEffect`、`effect`、`track`、`trigger`。3.5 把正在运行的 effect 叫作 `activeSub`，更早的版本叫 `activeEffect`。
- `shared/` 里的第一批工具函数：`isObject`，以及 `hasChanged`。后者用 `Object.is`，这样再次写入 `NaN` 不会触发更新。
- 为什么 Vue 3 用 Proxy 而 Vue 2 用 `Object.defineProperty`，以及两者各自的局限：新增属性、数组下标、Map 和 Set。

### 第 2 章 进阶 `effect`
参考：`reactivity/src/effect.ts`
- 分支切换时清理过期依赖（`ok ? a : b`）。我们在每次运行前清空依赖；3.5 的 `prepareDeps` / `cleanupDeps` 放到第 16 章。
- 嵌套 effect：`ReactiveEffect.run` 把外层 effect 存进 `prevEffect`，运行结束后再恢复。Vue 3.0 用的是 effect 栈。
- effect 修改自己读取的数据时（在 effect 里 `count++`），怎样避免无限递归，以及 `EffectFlags.ALLOW_RECURSE` 这个例外。
- `scheduler` 选项和 `stop`（`EffectFlags.ACTIVE`）。

### 第 3 章 完整的 Proxy 拦截
参考：`reactivity/src/baseHandlers.ts`、`reactivity/src/arrayInstrumentations.ts`、`reactivity/src/collectionHandlers.ts`
- `has` / `deleteProperty` / `ownKeys`，以及 `ITERATE_KEY`：`for...in`、新增和删除属性，以及为什么 `TriggerOpTypes.ADD` 和 `SET` 触发的 key 不同。
- `Reflect` 和 `receiver`：为什么 getter 里的 `this` 必须指向 proxy，以及 `ReactiveFlags.RAW` 怎样防止原型链上的 proxy 重复触发。
- 惰性深层响应：嵌套对象在被访问时才转换。同一个对象总是返回同一个 proxy（`reactiveMap` 缓存）。
- `readonly`、`shallowReactive`、`shallowReadonly`、`toRaw`、`markRaw`：一个 `BaseReactiveHandler`，加上子类 `MutableReactiveHandler` 和 `ReadonlyReactiveHandler`。
- 数组：`length` 和下标怎样互相影响；`includes` / `indexOf` 在 proxy 和原始对象之间的查找（`searchProxy`）；`push` 期间暂停追踪（`noTracking`、`pauseTracking` / `resetTracking`）；遍历方法追踪 `ARRAY_ITERATE_KEY`。
- （选做）Map 和 Set：`mutableCollectionHandlers`、`createInstrumentations`、`MAP_KEY_ITERATE_KEY`，以及 `targetTypeMap` 怎样选择 handler。

### 第 4 章 `ref` 和 `computed`
参考：`reactivity/src/ref.ts`、`reactivity/src/computed.ts`
- `RefImpl` 和 `.value`：为什么原始值需要 ref，以及为什么 `ref(obj)` 会把对象变成响应式（`toReactive`）。`shallowRef` 跳过这一步转换；第 10 章的 `useTemplateRef` 会用到它。
- `isRef`、`unref`、`toRef` / `toRefs`（`ObjectRefImpl`），以及 `proxyRefs`（`shallowUnwrapHandlers`）：模板怎样自动解包 ref。
- `computed`（`ComputedRefImpl`）：惰性求值和 dirty 标记（`EffectFlags.DIRTY`）。computed 本身是一个 effect，同时又是其他 effect 的依赖。
- （选做）`triggerRef`，以及 `customRef`，以防抖 ref 为例。

### 第 5 章 `watch`、调度器和 `effectScope`
参考：`reactivity/src/watch.ts`、`reactivity/src/effectScope.ts`、`runtime-core/src/apiWatch.ts`、`runtime-core/src/scheduler.ts`
- 侦听源：ref、reactive、getter、数组。从 3.5 起，`watch` 的核心在 `reactivity` 里，runtime-core 的 `doWatch` 在它之上加入调度。
- `deep`（`traverse`）、`immediate`、`once`，以及处理异步竞态的清理函数（`onCleanup`、`onWatcherCleanup`）。`watchEffect`。
- 调度器：`queueJob`、去重（`SchedulerJobFlags.QUEUED`）、按 id 排序（`findInsertionIndex`）、`flushJobs`，以及基于 Promise 微任务的 `nextTick`。
- `flush: 'pre' | 'post' | 'sync'`：`flushPreFlushCbs`、`queuePostFlushCb`、`flushPostFlushCbs`。
- `effectScope`（`EffectScope`、`onScopeDispose`）：收集 effect 并一起停止。第 9 章用它在组件卸载时停止组件创建的 watcher。

学完第 5 章，你就有了一个可以独立使用的响应式库。

## 阶段 B：渲染器（第 6–8 章）

### 第 6 章 vnode 与挂载
参考：`runtime-core/src/vnode.ts`、`runtime-core/src/h.ts`、`runtime-core/src/renderer.ts`、`runtime-dom/src/nodeOps.ts`、`runtime-dom/src/patchProp.ts`
- vnode 的结构、`h()`、`createVNode`，以及 `ShapeFlags`：一个位掩码同时记录 vnode 的类型和子节点的类型（`normalizeChildren`）。
- `createRenderer(options)`：DOM 操作（`nodeOps`、`patchProp`）作为参数传入，`baseCreateRenderer` 从不直接接触 DOM。自定义渲染器就是这样实现的。
- 挂载元素（`mountElement`）。props：HTML attribute 和 DOM property 的区别（`shouldSetAsProp`、`patchAttr`、`patchDOMProp`）；class 和 style 的规范化（`normalizeClass`、`normalizeStyle`、`patchClass`、`patchStyle`）。
- 事件（`patchEvent`）：invoker 缓存（`createInvoker`），以及 `attached` 时间戳和事件上的 `_vts` 对比，怎样解决冒泡和更新之间的时序问题。
- （选做）一个不依赖 DOM 的渲染器，类似 Vue 自己的 `runtime-test` package（`serializeInner`）：Vue 的 runtime-core 测试就跑在这个测试渲染器上。

### 第 7 章 `patch` 更新
参考：`runtime-core/src/renderer.ts`
- `patch` 和 `isSameVNodeType`（类型相同且 key 相同）：节点什么时候更新，什么时候替换。
- 更新 props：`patchElement`、`patchProps`。
- `patchChildren`：文本、数组、空三种子节点组合出的 3×3 种情况。
- `unmount` 和 `remove`。
- `Fragment`、`Text`、`Comment`：`processFragment`、`processText`、`processCommentNode`。

### 第 8 章 子节点 diff
参考：`runtime-core/src/renderer.ts`
- 简单 diff → 双端 diff（Vue 2）→ 快速 diff（Vue 3）。前两种作为对照来实现；Vue 3 的源码里只有第三种。
- `patchKeyedChildren`：先处理相同的前缀和后缀，再建立 key 映射（`keyToNewIndexMap`、`newIndexToOldIndexMap`），找出哪些节点移动了。
- `getSequence`：O(n log n) 的最长递增子序列，用它得到最少的 DOM 移动次数。
- `patchUnkeyedChildren`：没有 key 时会发生什么，以及为什么用下标当 key 会出 bug。

## 阶段 C：组件与应用（第 9–11 章）

### 第 9 章 组件
参考：`runtime-core/src/component.ts`、`runtime-core/src/componentProps.ts`、`runtime-core/src/componentEmits.ts`、`runtime-core/src/componentSlots.ts`、`runtime-core/src/componentRenderUtils.ts`
- 组件 vnode 和组件实例：`mountComponent`、`createComponentInstance`、`setupComponent`。
- `setup` 返回状态或渲染函数（`handleSetupResult`）。状态用 `proxyRefs` 包装，渲染函数通过 `PublicInstanceProxyHandlers` 访问它。
- 组件更新：render 在 effect 里运行（`setupRenderEffect`、`componentUpdateFn`、`renderComponentRoot`），调度器（`queueJob`）批量更新，`shouldUpdateComponent` 跳过 props 没变的子组件。
- 区分 props 和 attrs：`initProps`、`updateProps`、`normalizePropsOptions`，attrs 透传到根元素（`inheritAttrs`），以及为什么 props 是 `shallowReactive`。
- `emit`：在 props 里找到对应的 `on…` 处理函数（`toHandlerKey`），以及 `normalizeEmitsOptions`。
- 插槽：`initSlots`、`renderSlot`，以及为什么插槽是函数：子组件在自己的 render 中调用它们，所以由子组件追踪插槽读取的数据。

### 第 10 章 生命周期、依赖注入和模板 ref
参考：`runtime-core/src/apiLifecycle.ts`、`runtime-core/src/apiInject.ts`、`runtime-core/src/rendererTemplateRef.ts`
- 通过 `currentInstance` 注册生命周期钩子（`setCurrentInstance`、`injectHook`、`createHook`）：`onMounted`、`onUpdated`、`onUnmounted` 等。mounted 钩子在 flush 之后运行（`queuePostFlushCb`），卸载时停止组件的 `EffectScope`。
- `provide` / `inject`：`provides` 对象用 `Object.create(parentProvides)` 串成链，查找时沿组件树向上走。
- 模板 ref：`setRef` 和 `useTemplateRef`。
- （选做）错误处理：`callWithErrorHandling`、`callWithAsyncErrorHandling`、`handleError`、`onErrorCaptured`，以及 `app.config.errorHandler`。

### 第 11 章 `createApp` 和指令
参考：`runtime-core/src/apiCreateApp.ts`、`runtime-core/src/directives.ts`、`runtime-core/src/helpers/resolveAssets.ts`、`runtime-dom/src/directives/`
- `createApp`（`createAppAPI`、`createAppContext`）、`mount`（`normalizeContainer`）、`unmount`。
- `app.use` 和插件机制；`app.component` / `app.directive`，以及 `resolveComponent` 怎样找到它们；`app.provide`；`app.config.globalProperties`。
- 自定义指令：`withDirectives`、`invokeDirectiveHook`，以及每个钩子相对于渲染器在什么时候运行。
- `vShow`，以及表单元素上的 `v-model`：`vModelText`（`lazy` / `trim` / `number` 修饰符，以及等待输入法组合输入结束）、`vModelCheckbox`、`vModelSelect`、`looseEqual`。
- 运行时的 `v-on` 修饰符：`withModifiers`、`withKeys`。

学完第 11 章，你就有了一个用渲染函数写组件的 Vue。

## 阶段 D：编译器（第 12–14 章）

### 第 12 章 parse
参考：`compiler-core/src/tokenizer.ts`、`compiler-core/src/parser.ts`、`compiler-core/src/ast.ts`、`compiler-dom/src/parserOptions.ts`
- 用状态机 `Tokenizer`（`State`）把模板切成 token。Vue 3.4 基于改编自 htmlparser2 的 tokenizer 重写了 parser。
- `baseParse` → AST（`NodeTypes`、`createRoot`）：元素、属性、文本、`{{ }}` 插值，以及指令和它们的 `:` / `@` / `#` 简写。
- `compiler-dom` 为 DOM 增加的部分：`parserOptions`、`isVoidTag`、SVG 和 MathML 的命名空间。
- 带源码位置的解析错误（`compiler-core/src/errors.ts`）：未闭合的标签、缺少结束标签。

### 第 13 章 transform
参考：`compiler-core/src/transform.ts`、`compiler-core/src/transforms/`、`compiler-dom/src/transforms/`
- 插件式的 transform：`transform`、`createTransformContext`、`traverseNode`、`nodeTransforms`、`directiveTransforms`，以及在子节点处理完之后才运行的退出函数。
- `transformElement` 生成 `codegenNode`（`createVNodeCall`）；`transformText` 合并相邻文本；`transformExpression`（`processExpression`、`prefixIdentifiers`）把 `count` 改写成 `_ctx.count`。
- `v-if`（`transformIf`）和 `v-for`（`transformFor`，运行时配合 `renderList`）。
- `v-on`（`transformOn`）、`v-bind`（`transformBind`）、`v-model`（compiler-core 和 compiler-dom 各有一个 `transformModel`）、`v-show`（`transformShow`）、`v-html` / `v-text`。
- `v-slot` 和插槽：`buildSlots`、`withCtx`，以及处理 `<slot>` 的 `transformSlotOutlet`。
- 收集代码需要的运行时 helper（`context.helper`、`helperNameMap`）。

### 第 14 章 codegen 与运行时编译
参考：`compiler-core/src/codegen.ts`、`compiler-core/src/compile.ts`、`vue/src/index.ts`
- `generate` 和 `createCodegenContext`：生成渲染函数的源码字符串。生成的代码以带 `_` 前缀的别名调用 `createElementVNode`（`CREATE_ELEMENT_VNODE`）、`toDisplayString`（`TO_DISPLAY_STRING`）等运行时 helper。
- 访问组件状态的两种方式：`_ctx.` 前缀（开启 `prefixIdentifiers` 时）和 `with (_ctx)` 代码块（浏览器构建中），以及两者之间的取舍。
- `baseCompile` 和 `getBaseTransformPreset`；compiler-dom 的 `compile` 加入 `DOMNodeTransforms`。
- 运行时编译：`compileToFunction` 用 `new Function` 编译并缓存结果，`registerRuntimeCompiler` 把它接到 `finishComponentSetup` 里的 `template` 选项上。

## 阶段 E：收尾（第 15 章）

### 第 15 章 收尾
- 用自己的 Vue 写一个 todo 应用：模板、组件、props 和 `emit`、`v-for` / `v-if` / `v-model`、`watch`，以及 `provide` / `inject`。
- 画一张模块依赖图作为复习。

学完第 15 章，必做部分就完成了：一个能在运行时编译模板、在浏览器中挂载和更新组件的 Vue。下面的选做章节可以按任意顺序完成。

## 阶段 F：响应式内部实现（选做，第 16 章）

### 第 16 章 Vue 3.5 的响应式重构（选做）
参考：`reactivity/src/dep.ts`、`reactivity/src/effect.ts`、`reactivity/src/computed.ts`
- `Dep`、`Link`、`Subscriber`：双向链表取代第 1 章的 Set。每个 `Link` 节点连接一个 dep 和一个订阅者。
- 版本计数：每个 dep 的 `version` 和 `globalVersion`，以及 `prepareDeps` / `cleanupDeps` 怎样在不于每次运行前清空全部依赖的情况下去掉过期依赖。
- 批处理：`startBatch`、`endBatch`、`batch`。
- 3.5 的 computed（`refreshComputed`）：没有人读取的 computed 会取消对依赖的订阅，因此可以被垃圾回收。
- 和第 1–4 章基于 Set 的设计做 benchmark 对比，看这次重构解决了哪些性能问题。

## 阶段 G：编译优化（选做，第 17 章）

### 第 17 章 编译器辅助的更新（选做）
参考：`shared/src/patchFlags.ts`、`compiler-core/src/transforms/cacheStatic.ts`、`runtime-core/src/renderer.ts`
- `PatchFlags`：编译器标记哪些部分会变，`patchElement` 对文本、class、style 和 `dynamicProps` 走快速路径。
- block tree：`openBlock`、`createBlock`、`blockStack`、`setupBlock`、`dynamicChildren`、`patchBlockChildren`；为什么 `v-if` 和 `v-for` 必须开启自己的 block。
- 静态内容：`cacheStatic`、`getConstantType`、`ConstantTypes`。3.5 把静态节点提升改成了按组件实例缓存（changelog：#11067）。
- `v-once`（`transformOnce`）和 `v-memo`（`transformMemo`、`withMemo`）。
- compiler-dom 的 `stringifyStatic`：大块静态子树变成一个 HTML 字符串。
- 和第 8 章的完整 diff 做 benchmark 对比。

## 阶段 H：内置组件（选做，第 18–20 章）

### 第 18 章 `KeepAlive` 和 `Teleport`（选做）
参考：`runtime-core/src/components/KeepAlive.ts`、`runtime-core/src/components/Teleport.ts`
- `KeepAliveImpl`：缓存组件 vnode，支持 `include` / `exclude` / `max`（LRU，`pruneCacheEntry`）。
- 渲染器怎样配合：`ShapeFlags.COMPONENT_SHOULD_KEEP_ALIVE` / `COMPONENT_KEPT_ALIVE`，`sharedContext` 上的 `activate` / `deactivate`，以及 `onActivated` / `onDeactivated`。
- `TeleportImpl`：把子节点渲染到另一个容器（`to`、`disabled`），`process` 和 `move` 由渲染器的内部方法驱动。

### 第 19 章 过渡动画（选做）
参考：`runtime-core/src/components/BaseTransition.ts`、`runtime-dom/src/components/Transition.ts`、`runtime-dom/src/components/TransitionGroup.ts`
- `BaseTransition`：runtime-core 里不含 DOM 代码的进入和离开钩子，以及 `mode: 'out-in'`。
- `Transition` 和 `resolveTransitionProps`：逐帧添加 CSS class（`nextFrame`），过渡结束时移除。
- `TransitionGroup`：用 FLIP 技术移动列表项。
- 用 fake timers 测试动画代码。

### 第 20 章 异步组件和 `Suspense`（选做）
参考：`runtime-core/src/apiAsyncComponent.ts`、`runtime-core/src/components/Suspense.ts`
- `defineAsyncComponent`：`loader`、`loadingComponent`、`delay`、`timeout`，出错后重试。
- `SuspenseImpl`：在屏幕外渲染 pending 分支，等待异步 `setup`（`registerDep`），然后换上 resolve 后的分支。

## 阶段 I：编写和运行 Vue 的其他方式（选做，第 21–23 章）

### 第 21 章 Options API（选做）
参考：`runtime-core/src/componentOptions.ts`、`runtime-core/src/componentPublicInstance.ts`
- `applyOptions`：`data`、`computed`、`methods`、`watch` 和生命周期选项，建立在前面章节的 Composition API 之上。
- 选项里的 `this`：`PublicInstanceProxyHandlers` 的查找顺序和它的 `accessCache`。
- `mixins` 和 `extends`：`resolveMergedOptions`、`mergeOptions`。
- `__FEATURE_OPTIONS_API__` 标志：为什么不用 Options API 的应用可以在构建时去掉它。

### 第 22 章 服务端渲染与 hydration（选做）
参考：`server-renderer/src/render.ts`、`server-renderer/src/renderToString.ts`、`runtime-core/src/hydration.ts`
- `renderToString`：`renderComponentVNode` 和 `renderVNode` 遍历 vnode 树，生成 HTML 字符串；`ssrRenderAttrs` 和 `escapeHtml` 保证输出安全。
- `createSSRApp` 和 `createHydrationFunctions`：把已有的 DOM 关联到 vnode 上（`hydrateNode`），而不是重新创建。
- hydration 不匹配：怎样检测，怎样恢复。

### 第 23 章 单文件组件（选做）
参考：`compiler-sfc/src/parse.ts`、`compiler-sfc/src/compileTemplate.ts`、`compiler-sfc/src/compileStyle.ts`
- `parse`：把 `.vue` 文件拆成 `SFCDescriptor`（template、script、styles）。
- `compileTemplate`：用第 12–14 章的编译器编译 template 块。
- scoped CSS：`compileStyle` 配合 `pluginScoped` 改写选择器，渲染器给元素加上对应的属性（`scopeId`、`setScopeId`）。
- `<script setup>`（`compileScript`）：讨论设计，现在不实现。它需要一个完整的 JavaScript parser。

## 不涉及的内容

- `vue-compat`：Vue 2 迁移构建，是覆盖在已废弃 API 之上的兼容层。
- `compiler-ssr`：它为 SSR 生成字符串拼接代码。第 22 章改为把 vnode 渲染成字符串，codegen 的思路在第 14 章已经讲过。
- `defineCustomElement`：把组件包装成 Web Component。它更多是 DOM 胶水代码，不是新的 Vue 机制。
- Devtools 和 HMR（`devtools.ts`、`hmr.ts`）：工具集成。
- 只关乎 TypeScript 的 API（`defineComponent` 的类型推导、`PropType`、工具类型）：类型层面的工作。运行时的 `defineComponent` 基本上只是返回它的参数。
- JSX：由外部的 Babel 或 TypeScript 插件编译成 `h()` 调用，第 6 章已经讲过 `h()`。
- Vapor mode 和 3.6 的响应式重写：仍处于 release candidate 阶段，不在 3.5 的参考源码里。
- 构建格式（Rollup，esm-bundler 和 global 构建的区别）：构建工具。编译期标志的思路在第 0 章讲过。
