# Vue 3 学习与构建路线图

从零实现 Vue 3 的核心，目的是理解它内部怎么工作、为什么这样设计。

- **语言**：TypeScript。
- **参考源码**：vuejs/core 仓库的 `packages/`：`reactivity`、`runtime-core`、`runtime-dom`、`compiler-core`。
- **测试**：Vitest；从渲染器开始用 jsdom。
- **目录**：`src/` 下按官方的包划分子目录（`reactivity/`、`runtime-core/`、`runtime-dom/`、`compiler-core/`），只是普通目录，不做 monorepo。
- **顺序**：按依赖关系排列，每一章只用到前面已经写好的部分。
- **推进方式**：每一章下的每一项是一个能运行、有测试的小版本。用 `task-mentor` 为一章或一项生成教学文档（`docs/chNN-<slug>.zh.md` / `.en.md`），代码在需要时再写进 `src/`。

## 阶段 A：响应式系统（第 0–6 章，`reactivity`）

### 第 0 章 工程搭建
- `package.json`、TypeScript、Vitest，按上面的子目录建好结构。

### 第 1 章 `reactive` 和 `effect`
- 用 Proxy 拦截 `get` / `set`。
- 依赖的存储结构：`targetMap`（WeakMap）→ Map → Set。
- `activeEffect`、`track`、`trigger`。
- 为什么 Vue 3 用 Proxy，而 Vue 2 用 `Object.defineProperty`，两者各有什么限制。

### 第 2 章 `effect` 进阶
- 分支切换时清理旧的依赖（cleanup）。
- 嵌套 effect：用栈或 parent 指针恢复外层的 `activeEffect`。
- 避免 effect 在自己内部修改数据时无限递归。
- `scheduler` 选项和 `stop`。

### 第 3 章 完整的 Proxy 拦截
- `has` / `deleteProperty` / `ownKeys`，以及 `ITERATE_KEY`（`for...in` 和新增、删除属性）。
- `Reflect` 和 `receiver`：为什么 getter 里的 `this` 必须指向 proxy。
- 惰性的深层响应式：访问到才转换。同一个对象始终返回同一个 proxy（`reactiveMap` 缓存）。
- `readonly`、`shallowReactive`、`shallowReadonly`、`toRaw`、`markRaw`。
- 数组：`length` 和下标的联动；`includes` / `indexOf` 在 proxy 和原始对象之间的身份问题；`push` 时暂停追踪（`pauseTracking`）。
- Map / Set 的 collection handlers。

### 第 4 章 `ref` 和 `computed`
- `RefImpl` 和 `.value`：为什么基本类型需要 ref。
- `toRef` / `toRefs`；`proxyRefs`：模板里怎样自动解包 ref。
- `computed`：惰性计算、dirty 标记；它自己既是 effect，也是别人的依赖。

### 第 5 章 `watch` 和调度器
- watch 的各种数据源：ref、reactive、getter、数组。
- `deep`（`traverse`）、`immediate`、`onCleanup`（处理异步竞态）。
- `flush: 'pre' | 'post' | 'sync'`。
- 调度器：`queueJob`、去重、按 id 排序；`nextTick` 基于 Promise 微任务。

第 5 章做完时，就有了一个可以单独使用的响应式库。

### 第 6 章 深入专题（选做）
- `effectScope`：批量收集和停止 effect。
- Vue 3.5 的响应式重构：版本计数和双向链表（`Dep`、`Link`、`Subscriber`），和第 1–4 章基于 Set 的经典实现做对比，看它解决了什么性能问题。

## 阶段 B：渲染器（第 7–11 章，`runtime-core` / `runtime-dom`）

### 第 7 章 vnode 和挂载
- vnode 的结构、`h()`、`shapeFlag`。
- `createRenderer(options)`：把 DOM 操作（`nodeOps`、`patchProp`）作为参数传入，这就是自定义渲染器的原理。
- 挂载元素；props 的处理：HTML attribute 和 DOM property 的区别，class / style 的规范化。
- 事件：invoker 缓存，以及用时间戳解决事件冒泡和更新时机的问题。

### 第 8 章 `patch` 更新
- 更新 props。
- 子节点的 3×3 种情况：文本、数组、空。
- `unmount`。
- `Fragment`、`Text`、`Comment`。

### 第 9 章 子节点 diff
- 简单 diff → 双端 diff（Vue 2）→ 快速 diff（Vue 3）。
- 快速 diff：先处理相同的前缀和后缀，再用 key map 和最长递增子序列（LIS）求出最少的移动。

### 第 10 章 组件
- 组件 vnode 和组件实例。
- `setup` 返回状态或者 render 函数。
- props 和 attrs 的拆分，`emit`，slots。
- 组件更新：render 包在 effect 里，用调度器（`queueJob`）合并更新。
- 生命周期钩子：通过 `currentInstance` 注册（`onMounted` 等）。
- `provide` / `inject`。

### 第 11 章 `createApp`
- `createApp`、`mount`，`app.use` / `app.component` / 插件机制。

第 11 章做完时，就有了一个用 render 函数写组件的 Vue。

## 阶段 C：编译器（第 12–15 章，`compiler-core`）

### 第 12 章 parse
- 模板 → AST：用状态机实现 tokenizer（Vue 3.4 重写过 parser，tokenizer 基于 htmlparser2）。
- 元素、属性、文本、插值 `{{ }}`、指令。

### 第 13 章 transform
- 插件式的 transform：`nodeTransforms`、`directiveTransforms`。
- `v-if`、`v-for`、`v-on`、`v-bind`。
- 生成 `codegenNode`，收集需要用到的 runtime helpers。

### 第 14 章 codegen
- 生成 render 函数的代码字符串（`_createElementVNode`、`_toDisplayString` 等）。
- 用 `new Function` 编译，接到组件的 `template` 选项上（运行时编译）。

### 第 15 章 编译优化
- 静态提升（hoisting）、patch flags、block tree（`dynamicChildren`）。
- 运行时怎样利用这些信息跳过 diff。这一章把编译器和渲染器连起来。

## 阶段 D：收尾（第 16 章）

### 第 16 章 收尾
- 用自己的 Vue 写一个 todo 应用，把所有部分串起来。
- 画出整个库的模块依赖图作为复盘。
- 深入专题（选做）：`KeepAlive`、`Teleport`、`Transition`、异步组件。
