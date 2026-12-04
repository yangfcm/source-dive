# 第 0 章 工程搭建

这一章搭建项目脚手架：`package.json`、TypeScript 配置、Vitest，以及和 Vue 各个 package 一一对应的 `src/` 子目录。

这一章不涉及 Vue 的具体功能。单靠文件涉及 vuejs/core 仓库根目录的配置文件（`vitest.config.ts`、`tsconfig.json`、`packages/global.d.ts`、`rollup.config.js`），以及 `packages/runtime-core`、`packages/runtime-dom`、`packages/vue` 的入口文件。

## 0.1 `package.json`、TypeScript、Vitest，以及子目录结构

### 目标与需求

作为一个从零重写 Vue 3 的学习者，我想要一个 TypeScript 项目：`src/` 下的目录和 Vue 的 package 对应，并且能像 Vue 那样写只在开发环境运行的代码。

验收用例：

1. `npm install` 之后运行 `npm test` → Vitest 找到 `src/__tests__/index.spec.ts`，报告 3 个测试通过。
2. `npm run typecheck` → 退出码为 0，不报任何类型错误。
3. 在测试中读取 `__DEV__` → `true`。
4. `import { version } from "../index"` → 等于 `package.json` 里的 `version`。这个值定义在 `runtime-core`，经过 `runtime-dom` 传到入口。
5. 分别导入 `../reactivity`、`../runtime-core`、`../runtime-dom`、`../compiler-core` → 每一个都能作为 module 加载。

### 需求理解与分析

**工程搭建对 Vue 的使用者意味着什么。** 大多数人看不到 Vue 的各个 package。他们写 `import { ref, createApp } from "vue"`，仅此而已。但 `vue` 这个 package 只是一层很薄的入口，下面是几个更小的 package，有些人会直接使用它们：

```ts
// Reactivity alone, no components, no DOM
import { reactive, effect } from "@vue/reactivity";

const state = reactive({ count: 0 });
effect(() => console.log(state.count)); // logs 0
state.count++; // logs 1
```

`@vue/reactivity` 可以在没有 DOM 的 Node 里运行。`@vue/runtime-core` 通过 `createRenderer` 让你为 DOM 以外的目标（canvas、终端）写 renderer。我们在工程搭建这一章决定在重写中保留这些边界，因为整个 roadmap 都沿着这些边界走：第 1–6 章在 `reactivity`，第 7–11 章在 `runtime-core`/`runtime-dom`，第 12–15 章在 `compiler-core`。

**原项目怎样拆分 package。** vuejs/core 是一个 pnpm monorepo。`packages/` 下的每个目录都是一个独立的 npm package，有自己的 `src/` 和 `__tests__/`。我们 roadmap 涉及的这几个 package 之间只有一个导入方向：

```
vue ──┬──> runtime-dom ──> runtime-core ──> reactivity ──> shared
      └──> compiler-dom ──> compiler-core ─────────────────> shared
```

下层 package 从不导入上层 package。`reactivity` 不知道组件的存在，`runtime-core` 不知道 DOM 的存在，runtime 也从不导入 compiler。正是这个方向让拆分有意义：

- **单独使用 reactivity。** 一个项目可以只用 `@vue/reactivity`，不要 renderer。比如 petite-vue 就建立在它之上。
- **自定义 renderer。** `runtime-core` 把 DOM 操作当作参数传入（第 7 章），所以 `runtime-dom` 只是可能的多个 renderer 之一。
- **runtime-only 构建。** 如果构建工具提前编译了模板（`@vitejs/plugin-vue` 编译 `.vue` 文件），浏览器就不需要 compiler。Vue 的文档介绍了不带 `compiler-*` 的 “runtime-only” 构建，它发布的代码更少。

再看入口之间怎样串起来。`packages/runtime-dom/src/index.ts` 的结尾是：

```ts
export * from '@vue/runtime-core'
```

`packages/vue/src/index.ts`，也就是完整构建的入口：

```ts
// This entry is the "full-build" that includes both the runtime
// and the compiler, and supports on-the-fly compilation of the template option.
...
export * from '@vue/runtime-dom'
```

所以 `runtime-core` 导出的所有东西都会从 `runtime-dom` 出来，再从 `vue` 出来。`runtime-core` 自己也会 re-export reactivity 的 API，但它用的是显式列表，而不是 `export *`。这是 `packages/runtime-core/src/index.ts` 的开头：

```ts
export const version: string = __VERSION__
export {
  // core
  reactive,
  ref,
  readonly,
  ...
} from '@vue/reactivity'
```

注意两点。第一，`version` 在 `runtime-core` 里，而不在 `vue` 里；它通过 `export *` 这条链到达使用者。我们完全照搬这一点，验收用例 4 测的就是它。第二，`__VERSION__` 不是源码里任何地方定义的变量。它是一个编译期常量，这是下一个概念。

**概念：编译期常量和 dead-code elimination。** Vue 的源码里到处都是只在开发环境运行的分支：

```ts
if (__DEV__) {
  warn(`value cannot be made reactive: ${String(target)}`);
}
```

源码从来不给 `__DEV__` 赋值。构建工具在代码运行之前把这个标识符替换成一个值，就像 C 预处理器替换 `#define` 一样。在生产构建中，上面的代码变成 `if (false) { ... }`，minifier 会删掉整个分支，警告文本根本不会进入用户的浏览器。这就是 dead-code elimination，也是 Vue 能有详细的开发警告、又不给生产环境增加任何开销的原因。

替换表在 `rollup.config.js` 的 `resolveDefine()` 函数里。摘一小段：

```js
const replacements = {
  __VERSION__: `"${masterVersion}"`,
  // this is only used during Vue's internal tests
  __TEST__: `false`,
  ...
}

if (!isBundlerESMBuild) {
  // hard coded dev/prod builds
  replacements.__DEV__ = String(!isProductionBuild)
}
```

看这个 `if`。对于直接在浏览器里运行的构建（`vue.global.js`、`vue.esm-browser.prod.js`），`__DEV__` 被写死为 `true` 或 `false`，所以 Vue 分别发布开发版和生产版文件。对于 `esm-bundler` 构建，也就是 Vite 和 webpack 用户拿到的那个，`__DEV__` 不在这张表里。另一个步骤（`resolveReplace()`）把它变成 `!!(process.env.NODE_ENV !== 'production')`，用户自己的 bundler 在构建应用时再替换 `process.env.NODE_ENV`。决定权从 Vue 的构建转移到了用户的构建。浏览器里没有 `process`，所以对于不经打包、直接在浏览器运行的文件，写死的值是唯一的选择。

TypeScript 不知道这些常量，所以 Vue 在 `packages/global.d.ts` 里声明它们：

```ts
// Global compile-time constants
declare var __DEV__: boolean
declare var __TEST__: boolean
...
declare var __VERSION__: string
```

`declare var` 告诉类型检查器“运行时存在一个这种类型的全局变量”，并且不生成任何代码。它是一个承诺，由构建工具来兑现。

```ts
declare var __DEV__: boolean;
const n: number = __DEV__; // tsc: error TS2322, boolean is not a number
// Without the declare line: error TS2304, Cannot find name '__DEV__'
```

**原项目怎样测试。** Vue 根目录的 `vitest.config.ts` 给同样的常量赋上测试用的值：

```ts
define: {
  __DEV__: true,
  __TEST__: true,
  __VERSION__: '"test"',
  ...
},
```

测试运行时 `__DEV__` 是 `true`，所以测试可以检查开发警告有没有触发。同一个文件还用 Vitest 的 `projects` 把测试分组：`unit` 组在 Node 里运行，排除 `{vue,vue-compat,runtime-dom}`；`unit-jsdom` 组正好只运行这几个目录，并设置 `environment: "jsdom"`。只有接触 DOM 的代码才需要承担模拟 DOM 的开销。测试文件放在各自 package 旁边，命名为 `packages/<name>/__tests__/*.spec.ts`。

package 之间通过 alias 互相找到。`tsconfig.json` 里映射 `"@vue/*": ["./packages/*/src"]`，`vitest.config.ts` 传入 `resolve: { alias: entries }`，它由 `scripts/aliases.js` 根据同一份目录列表生成。所以在测试里，`import { reactive } from "@vue/reactivity"` 直接读源码，而不是读构建产物。

**概念：`export *` re-export。** `export * from "./x"` 会 re-export `x` 的所有具名导出，但不包括 default export。如果两行 `export *` 带进来同一个名字，这个名字就有歧义：运行时它会被悄悄地从 module 中去掉，`tsc` 则报 TS2308 错误。随着这条链变长，这一点会变得重要：

```ts
// a.ts: export const h = 1;
// b.ts: export const h = 2;
// index.ts
export * from "./a";
export * from "./b"; // tsc: TS2308. At run time, `h` is simply missing from index.
```

推断：`runtime-core` 用显式列表 re-export `@vue/reactivity`，是为了让公开 API 成为一个有意识的选择。每个被 re-export 的名字都在同一个地方可见，不会因为 `reactivity` 新导出了什么就自动泄漏出去。

**边界情况与约束。**

- 在这个阶段，我们的代码只通过 Vitest 运行，所以常量只需要在 `vitest.config.ts` 里赋值。如果用别的方式运行源文件（比如 `node --experimental-strip-types src/runtime-core/index.ts`），没有任何东西替换 `__VERSION__`，你会得到 `ReferenceError: __VERSION__ is not defined`。
- `reactivity` 和 `compiler-core` 现在还没有东西可导出。对 TypeScript 来说，一个没有 `import` 也没有 `export` 的文件是 script 而不是 module，所以每个占位的 `index.ts` 都写 `export {}`，让它成为 module。
- Git 不追踪空目录，所以这四个目录能存在，只是因为每个目录里都有一个 `index.ts`。

**不在本节范围内。**

- `shared/`（Vue 的 `@vue/shared`：`isObject`、`hasChanged`、`extend` 等）。它在第 1 章随第一个工具函数一起加入。
- jsdom 和按目录区分的测试环境：第 7 章，`runtime-dom` 第一次接触 DOM 时。
- `compiler-dom`、`server-renderer`、`compiler-sfc`：不在这个 roadmap 里。
- `__TEST__` 和各个 feature flag（`__FEATURE_OPTIONS_API__` 等）：后面某一章需要时再加。
- 构建 bundle（Rollup，`esm-bundler` 和 global 构建的区别）：不在这个 roadmap 里。

**与当前代码的关系。** `vue/` 里只有 `docs/`。没有可以依赖的代码，也没有需要修改的代码。兄弟项目 `lodash/` 用的是同一套工具链，它的[第 0 章](../../lodash/docs/ch00-setup.zh.md)详细讲了共通的基础：ESM 和 CommonJS、为什么 Vitest 只剥离类型而不检查类型、`moduleResolution: "Bundler"`。这一章沿用那些选择，只讲 Vue 特有的部分。

### 设计与实现

**设计决定。**

- **用目录，不用 package。** `src/reactivity/`、`src/runtime-core/`、`src/runtime-dom/`、`src/compiler-core/`，每个目录有一个 `index.ts`，扮演对应 package 的 `src/index.ts`。`src/index.ts` 扮演 `vue` package。整个项目只有一个 `package.json`。
- **目录之间用相对路径导入。** `runtime-dom` 导入 `"../runtime-core"`，而不是 `"@vue/runtime-core"`。看一眼导入语句就知道它进入了哪个目录，也没有需要保持同步的 alias 配置。
- **保持原项目的导入方向，靠自觉。** 没有工具强制，所以规则是：一个目录只导入「需求理解与分析」一节依赖图中位于它下方的目录。如果 `reactivity/` 里出现了 `../runtime-core`，那就是 bug。
- **测试放在各 package 旁边，沿用 Vue 的命名。** `src/<pkg>/__tests__/*.spec.ts`，和 vuejs/core 一样。入口的测试放在 `src/__tests__/`。Vitest 默认的 include 模式已经能匹配 `*.spec.ts`。
- **从第一天就有 `__DEV__` 和 `__VERSION__`。** 后面的章节会照搬 Vue 的开发警告（`if (__DEV__) warn(...)`），所以常量要在第一个警告之前就存在。`vitest.config.ts` 定义值，`src/global.d.ts` 声明类型，和原项目的分工一样。
- **`__VERSION__` 取自 `package.json`。** Vue 的测试用固定字符串 `"test"`。我们读真实的版本号，这样测试检查的是一个真实的值穿过了 define 步骤和 re-export 链，而不只是一个固定字符串。
- **暂时用 `lib: ["ES2022"]`，不加 `"DOM"`。** Vue 的根配置为所有 package 都加了 `"dom"`。在我们的代码全是 reactivity 的阶段，不加 DOM 类型可以让 `reactivity/` 里误用的 `document` 变成类型错误。第 7 章 `runtime-dom` 需要时再加 `"DOM"`。
- **显式导入 Vitest 的 API。** Vue 设置了 `globals: true`，并在 `types` 里加了 `vitest/globals`。我们像 `lodash/` 项目一样导入 `describe`、`it`、`expect`。读者能看到 `expect` 从哪里来，也不需要额外配置。

**其他方案。**

- **真正的 pnpm workspace（`packages/*`，每个一个 `package.json`）。** 这最接近原项目，也能让 `@vue/reactivity` 真正被解析。代价是每个 package 一个 `package.json`、workspace 配置，以及在 package 能互相看见之前需要构建步骤或 alias。仓库的 CLAUDE.md 规定在有具体需要之前不引入 monorepo 工具，而学习 reactivity 不算这种需要。
- **在 `tsconfig.json` 的 `paths` 和 Vite 的 `resolve.alias` 里配置 alias（`@vue/*` → `src/*`）。** 这样我们的导入语句和 Vue 的完全一样，两边对照阅读时很方便。代价是两份配置必须保持一致，而且这个名字让人以为是真正的 npm package，其实只是本地目录。我们选择相对路径。如果目录多到 `../../` 路径让人难受，再加 alias 也只是个小改动。
- **在源码里写 `process.env.NODE_ENV !== "production"`，而不是 `__DEV__`。** 很多库是这么做的。这会让源码依赖一个 Node 全局变量，而浏览器构建无论如何都需要一个替换步骤。`__DEV__` 表明意图，并让每种构建自己决定值，这正是 `resolveDefine()` 做的事。

**与原项目的不同之处。** 用普通目录而不是 npm package。用相对路径而不是 `@vue/*` alias。只有一个测试环境，而不是 `projects`（第 7 章之前）。两个常量而不是十四个。`__VERSION__` 取自 `package.json` 而不是 `"test"`。使用双引号和分号，和本仓库的 Prettier 默认设置一致；vuejs/core 用单引号、不写分号，引用它的代码片段时保持原样。

**容易踩的坑。**

- **“测试通过了，类型就没问题。”** 和 `lodash/` 一样，Vitest 不检查类型。缺少 `declare var` 时代码照样能跑（Vitest 定义了这个值），但 `tsc` 会报 TS2304。认为某一项完成之前，先运行 `npm run typecheck`。
- **在 Vitest 之外运行源文件。** 常量只在有东西替换它们的地方存在。如果 `ReferenceError` 报的是一个 `__双下划线__` 形式的标识符，说明代码在没有 define 步骤的情况下运行了。
- **向上导入。** 向上导入一开始可能还能工作，因为 ESM 能处理循环依赖。但之后它会以导入时得到 `undefined` 的形式失败，或者报 `Cannot access 'x' before initialization`，取决于哪个 module 先加载。看到这两种错误时，先检查导入方向。
- **两行 `export *` 导出同一个名字。** 这个名字在运行时会从入口悄悄消失。保持运行 `npm run typecheck` 的习惯：TS2308 是你能得到的唯一警告。
- **只通过入口链去测试各个目录。** 验收用例 5 直接导入每个目录。如果只导入 `src/index.ts`，`compiler-core/index.ts` 坏了也不会被发现，因为 runtime 这条链根本不会走到 `compiler-core`。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>vue/package.json</code>（新建）</summary>

```json
{
  "name": "build-vue",
  "version": "0.0.1",
  "private": true,
  "description": "Build Vue 3 for learning",
  "type": "module",
  "engines": {
    "node": ">=24"
  },
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "typescript": "^5.9.3",
    "vitest": "^5.1.2"
  }
}
```

这里还没有 `jsdom`；第 7 章再加。

</details>

<details>
<summary><code>vue/.npmrc</code>（新建）</summary>

```ini
engine-strict=true
```

`engine-strict` 把 `engines` 的警告变成安装错误。

</details>

<details>
<summary><code>vue/.nvmrc</code>（新建）</summary>

```
24
```

在 `vue/` 下运行 `nvm use` 会切换到 Node 24。

</details>

<details>
<summary><code>vue/.gitignore</code>（新建）</summary>

```gitignore
node_modules/
```

</details>

<details>
<summary><code>vue/tsconfig.json</code>（新建）</summary>

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "resolveJsonModule": true,
    "strict": true,
    "isolatedModules": true,
    "noEmit": true,
    "skipLibCheck": true
  },
  "include": ["src", "vitest.config.ts"]
}
```

测试在 `src/` 下，所以 `"src"` 覆盖了它们，也覆盖了 `src/global.d.ts`。包含 `vitest.config.ts` 是为了让它对 `package.json` 的导入也经过类型检查；`resolveJsonModule` 允许这种导入（Vue 的根配置也设置了它）。

</details>

<details>
<summary><code>vue/vitest.config.ts</code>（新建）</summary>

```ts
import { defineConfig } from "vitest/config";
import pkg from "./package.json" with { type: "json" };

export default defineConfig({
  define: {
    __DEV__: true,
    __VERSION__: JSON.stringify(pkg.version),
  },
});
```

`define` 的值是源代码，不是值。`JSON.stringify("0.0.1")` 得到 `"\"0.0.1\""`，也就是一个字符串字面量的源码文本。如果写 `__VERSION__: pkg.version`，插进代码的是裸文本 `0.0.1`，这不是合法的 JavaScript。Vue 的 `'"test"'` 和 `` `"${masterVersion}"` `` 手动加引号，也是同样的原因。`with { type: "json" }` 是 JSON module 的标准 import attribute。

</details>

<details>
<summary><code>vue/src/global.d.ts</code>（新建）</summary>

```ts
// Compile-time constants, replaced by Vitest's `define` (see vitest.config.ts)
declare var __DEV__: boolean;
declare var __VERSION__: string;
```

这个文件没有 `import` 也没有 `export`，所以 TypeScript 把它当作全局 script，里面的 `declare var` 在每个文件中都可见。如果在这里加一个 `export {}`，它就变成了 module，这些声明也就看不见了。

</details>

<details>
<summary><code>vue/src/reactivity/index.ts</code>（新建）</summary>

```ts
export {};
```

占位文件：让这个目录成为 module，目录也因此能存在于 git 中。第 1 章替换它。

</details>

<details>
<summary><code>vue/src/runtime-core/index.ts</code>（新建）</summary>

```ts
export const version: string = __VERSION__;
```

和原项目 `packages/runtime-core/src/index.ts` 第 3 行相同。Vue 里显式写 `: string`，是因为它在构建时开启了 `isolatedDeclarations`，要求导出带类型注解。在我们这里，它只是写明类型。

</details>

<details>
<summary><code>vue/src/runtime-dom/index.ts</code>（新建）</summary>

```ts
export * from "../runtime-core";
```

</details>

<details>
<summary><code>vue/src/compiler-core/index.ts</code>（新建）</summary>

```ts
export {};
```

占位文件，和 `reactivity/index.ts` 一样：让这个目录成为 module，目录也因此能存在于 git 中。第 12 章替换它。

</details>

<details>
<summary><code>vue/src/index.ts</code>（新建）</summary>

```ts
export * from "./runtime-dom";
```

`index → runtime-dom → runtime-core` 这条链对应 `vue → @vue/runtime-dom → @vue/runtime-core`。第 14 章会把 compiler 这一侧加进这个入口，并在这里注册运行时 compiler，就像原项目 `packages/vue/src/index.ts` 里的 `registerRuntimeCompiler`。

</details>

<details>
<summary><code>vue/src/__tests__/index.spec.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import pkg from "../../package.json" with { type: "json" };
import { version } from "../index";
import * as compilerCore from "../compiler-core";
import * as reactivity from "../reactivity";
import * as runtimeCore from "../runtime-core";
import * as runtimeDom from "../runtime-dom";

describe("project setup", () => {
  it("replaces __DEV__ with true under test", () => {
    expect(__DEV__).toBe(true);
  });

  it("exports version from the entry, defined in runtime-core", () => {
    expect(version).toBe(pkg.version);
    expect(runtimeDom.version).toBe(runtimeCore.version);
  });

  it("has one loadable folder per official package", () => {
    for (const mod of [reactivity, runtimeCore, runtimeDom, compilerCore]) {
      expect(mod).toBeTypeOf("object");
    }
  });
});
```

三个测试分别对应验收用例 3、4、5。这个文件能运行，本身就是用例 1。第二个测试检查链的两端：入口拿到的是 `runtime-core` 定义的值，`runtime-dom` 原样传递了它。最后一个测试只检查每个 module 能否加载，不检查它导出了什么，所以后面的章节填充这些目录时，它仍然能通过。

</details>

运行：

```sh
cd vue
nvm use
npm install
npm test
npm run typecheck
```

预期结果：`npm test` 最后输出 `Test Files  1 passed (1)` 和 `Tests  3 passed (3)`。`npm run typecheck` 只输出脚本头（`> build-vue@0.0.1 typecheck`、`> tsc --noEmit`），退出码为 0。

### 学习要点

- Vue 的 package 之间只有一个导入方向：`vue` → `runtime-dom` → `runtime-core` → `reactivity` → `shared`，compiler 在另一条分支上。下层从不导入上层，所以 `@vue/reactivity` 可以单独使用，`runtime-core` 可以驱动自定义 renderer，runtime-only 构建可以不带 compiler。
- `__DEV__` 是编译期常量：构建工具把它替换成 `true` 或 `false`，minifier 再删掉 `if (false)` 分支。Vue 因此能有详细的开发警告，而生产环境没有任何开销。对 `esm-bundler` 构建，Vue 通过 `process.env.NODE_ENV` 把决定权交给用户的 bundler。
- `define` 的值是源代码文本，不是值，所以字符串必须自带引号：`JSON.stringify(pkg.version)`，或者 Vue 的 `'"test"'`。
- 在没有 `import` 也没有 `export` 的 `.d.ts` 文件里，`declare var` 声明一个全局变量的类型，不生成任何代码。加一个 `export {}` 会让这个文件变成 module，这些声明也就看不见了。在普通 `.ts` 文件里，`export {}` 的作用正好相反：让一个空文件成为 module。
- `export *` re-export 具名导出，但不包括 default export。两行 `export *` 带进同一个名字时，这个名字在运行时会悄悄消失，`tsc` 的 TS2308 是唯一的警告。这也是 `runtime-core` 用显式列表 re-export `@vue/reactivity` 的一个原因。
- Vitest 只剥离类型、不检查类型，测试通过不代表类型没问题。还要运行 `tsc --noEmit`。
- 向上导入一开始可能还能工作，因为 ESM 能处理循环依赖；之后会以 `undefined` 或 `Cannot access 'x' before initialization` 的形式失败。看到这两种错误时，先检查导入方向。
