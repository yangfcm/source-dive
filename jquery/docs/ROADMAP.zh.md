# jQuery 学习与构建路线图

从零实现 jQuery 的核心，目的是理解它内部怎么工作、为什么这样设计。

- **语言**：TypeScript。动态的地方允许用 `any`，用 interface declaration merging 给每个模块补类型。
- **参考源码**：jQuery 4.x 官方仓库的 `src/`（ES modules）。
- **测试**：Vitest + jsdom。
- **顺序**：按依赖关系排列，每一章只用到前面已经写好的部分。
- **推进方式**：每一章下的每一项是一个能运行、有测试的小版本。用 `task-mentor` 为一章或一项生成教学文档（`docs/chNN-<slug>.zh.md` / `.en.md`），代码在需要时再写进 `src/`。

## 阶段 A：骨架（第 0–4 章）

### 第 0 章 工程搭建
- `package.json`、TypeScript、Vitest + jsdom，入口文件 `src/index.ts`。
- 要学的：为什么在 Node 里测试 DOM 需要 jsdom。

### 第 1 章 核心骨架：`$()` 是怎么来的
参考源码：`core.js`、`core/init.js`
- 不用写 `new` 就能构造对象：`jQuery()` 内部返回 `new jQuery.fn.init()`。
- `jQuery.fn = jQuery.prototype`，再让 `init.prototype = jQuery.fn`。这是整个库最经典的技巧。
- jQuery 对象是一个类数组对象（有 `length` 和数字下标），不是真正的数组。
- `get`、`eq`、`first`、`last`、`toArray`。
- `pushStack` / `end`：链式调用怎么记住上一步的结果。

### 第 2 章 工具函数与插件机制
- `extend`：浅合并、深合并，以及 `isPlainObject` 的判断原理。
- `each` / `map`：怎样同时支持类数组和普通对象，`return false` 怎样中断循环。
- `isArrayLike`、`toType`、`makeArray`、`merge`。
- `jQuery.extend` 和 `jQuery.fn.extend` 的区别。这就是 jQuery 的插件机制：后面每一章的方法都用它挂到原型上。

### 第 3 章 `$()` 的重载与选择器
- `$(selector, context)`、`$(element)`、`$(jQueryObj)`、`$(function)`。最后一种是 ready，先做一个简单版本，第 11 章再重构。
- 选择器用 `querySelectorAll`，包括 context 范围的处理（rooted QSA 的技巧）。
- 讨论 Sizzle 的设计（tokenize → compile），这一部分可以作为深入专题，先不写。
- `$(html)` 解析 HTML 的入口留到第 8 章。

### 第 4 章 遍历 traversing
- `find`；`filter` / `not` / `is`，它们共用 `winnow`。
- `parent` / `parents` / `children` / `siblings` / `next` / `prev`，共用 `dir` 和 `sibling` 这类辅助函数。
- `closest`、`add`。
- `uniqueSort`：去重，并按文档顺序排序。

## 阶段 B：操作 DOM（第 5–8 章）

### 第 5 章 `access` 与属性
- `access()`：用一个函数统一处理 getter/setter 的各种重载：`attr('a')`、`attr('a', v)`、`attr({...})`、`attr('a', fn)`。
- `attr` / `removeAttr`、`prop`、`val`。
- `addClass` / `removeClass` / `toggleClass` / `hasClass`。
- attr 和 prop 的区别，以及 hooks 的思路。

### 第 6 章 CSS
- `css()`：读取用 `getComputedStyle`；写入时把属性名转成 camelCase，数字自动补 `px`（`cssNumber` 里的属性除外）。
- vendor prefix 的处理。
- `show` / `hide` / `toggle`。
- `width` / `height` 和 `box-sizing`。

### 第 7 章 数据存储 Data
- `Data` 类和 expando：为什么不直接把数据挂在 DOM 元素上（旧浏览器的内存泄漏问题）。
- `dataPriv`（内部用，第 9 章的事件就存在这里）和 `dataUser`（用户用）的区别。
- `data()` 读取 `data-*` 属性时的类型转换（`getData`）、`removeData`。

### 第 8 章 DOM 操作 manipulation
- `buildFragment`：把 HTML 字符串解析成节点。`<tr>`、`<td>` 这类标签必须先包一层父元素（`wrapMap`）才能正确解析。
- `domManip`：插入到多个目标时，除了最后一个都要先 clone。
- `append` / `prepend` / `before` / `after`，以及它们的反向版本 `appendTo` 等。
- `remove` / `detach` / `empty`（`cleanData`）、`html` / `text`。
- 补上第 3 章留下的 `$(html)`。

## 阶段 C：事件（第 9 章）

### 第 9 章 事件系统
- `jQuery.event.add` / `remove` / `dispatch` / `trigger`。
- 每个元素的每种事件类型只绑一个原生 listener，handler 列表存在 `dataPriv` 里。
- `jQuery.Event` 包装对象：抹平浏览器差异，提供 `isDefaultPrevented` 等方法。
- 事件委托：handler 带的 selector，以及 `delegateCount` 让委托 handler 排在前面。
- 命名空间（`click.myPlugin`）、`one`。
- `trigger` 怎样沿 DOM 路径模拟冒泡。
- `clone(true)` 复制数据和事件。
- 深入专题：`mouseenter` / `mouseleave` 这类 special events。

第 9 章做完时，就有了一个日常够用的 jQuery。后面的章节可以按兴趣挑着深入。

## 阶段 D：异步基础（第 10–12 章）

### 第 10 章 Callbacks
- 四个 flag：`once`、`memory`、`unique`、`stopOnFalse`。
- 它是后面 Deferred、队列和 Ajax 的地基。

### 第 11 章 Deferred
- 基于 Callbacks 实现 `resolve` / `reject` / `notify`。
- `then` 和 Promises/A+ 的兼容，`jQuery.when`。
- 和原生 Promise 对比：为什么 jQuery 3 要改 `then` 的行为。
- 用 Deferred 重构第 3 章的 ready。

### 第 12 章 队列 queue
- `queue` / `dequeue` / `delay`。
- 用 `"inprogress"` 标记表示队列正在执行。
- `promise()` 等待队列清空。

## 阶段 E：高级模块（第 13–15 章）

### 第 13 章 动画 effects
- `Tween`、`Animation`。
- 全局定时器 `jQuery.fx`，基于 `requestAnimationFrame`。
- easing。
- `animate` / `stop` / `finish`，以及 `fadeIn`、`slideUp` 等快捷方法。

### 第 14 章 Ajax
- `jQuery.ajax` 的架构：prefilters → transports → converters。
- `jqXHR` 本身就是一个 Deferred。
- 实现 XHR transport，以及 `get` / `post` / `getJSON`、`serialize`。
- JSONP 可以作为选做。

### 第 15 章 收尾
- `noConflict`。
- 写一个小插件来验证插件机制。
- 打包输出 ESM / UMD。
- 画出整个库的模块依赖图作为复盘。
