# 第 0 章 工程搭建

这一章的目的是搭一个项目脚手架，包括：`package.json`、TypeScript 配置、测试工具和入口文件。不涉及具体 Lodash 函数。

## 0.1 `package.json`、TypeScript、Vitest，入口文件 `src/index.ts`

### 目标与需求

作为一个从零重写 Lodash 的学习者，我想要一个 TypeScript 项目：一条命令跑测试，另一条命令检查类型。

验收用例：

1. `npm install` - 安装依赖
2. `npm test` - 运行唯一的一个测试文件 `test/index.test.ts`，能测试通过。
3. `npm run typecheck` - 退出码为 0，没有任何输出。
4. `test/index.test.ts` 从 `../src/index` 导入 `VERSION`，不写文件扩展名，导入能正常解析。

### 需求理解与分析

**对一个工具库来说，“工程搭建”意味着什么。** 用户可以通过以下方式使用Lodash暴露出来的函数：`import { chunk } from 'lodash-es'` ，或者`require('lodash')` ，或者通过 `<script>` 标签能得到全局变量 `_`。一个库的工程设置决定了别人怎样使用它的代码。目前唯一的使用者是测试文件。这一章只需要做一件事：在 `src/` 写一个函数，在 `test/` 写一个测试，然后运行。

**原项目怎么解决“代码怎么出去”。** Lodash 4 写成的时候，还没有哪个模块系统胜出。看 `lodash.js`（4.17.21）的开头：

```js
/** Detect free variable `global` from Node.js. */
var freeGlobal =
  typeof global == "object" && global && global.Object === Object && global;

/** Detect free variable `self`. */
var freeSelf =
  typeof self == "object" && self && self.Object === Object && self;

/** Used as a reference to the global object. */
var root = freeGlobal || freeSelf || Function("return this")();

/** Detect free variable `exports`. */
var freeExports =
  typeof exports == "object" && exports && !exports.nodeType && exports;

/** Detect free variable `module`. */
var freeModule =
  freeExports &&
  typeof module == "object" &&
  module &&
  !module.nodeType &&
  module;
```

再看结尾：

```js
// Export lodash.
var _ = runInContext();

// Some AMD build optimizers, like r.js, check for condition patterns like:
if (
  typeof define == "function" &&
  typeof define.amd == "object" &&
  define.amd
) {
  root._ = _;
  define(function () {
    return _;
  });
}
// Check for `exports` after `define` in case a build optimizer adds it.
else if (freeModule) {
  // Export for Node.js.
  (freeModule.exports = _)._ = _;
  // Export for CommonJS support.
  freeExports._ = _;
} else {
  // Export to the global object.
  root._ = _;
}
```

逐行看：

- `typeof global == 'object'` 即使 `global` 不存在也不会抛错，所以每个检查都以 `typeof` 开头。在浏览器里直接写 `global` 会抛 `ReferenceError`。
- `global.Object === Object` 确认 `global` 确实是当前 realm 的全局对象，而不是别的脚本碰巧起名叫 `global` 的变量。
- `!exports.nodeType` 防的是浏览器的一个怪行为：`id="exports"` 的元素会变成名叫 `exports` 的全局变量。没有这个检查，Lodash 会把自己挂到一个 DOM 节点上。
- 结尾先检查 AMD，再检查 CommonJS，最后退回到全局变量。注释说明了这个顺序：r.js 这类构建优化器会查找这个固定的 `define` 写法，所以它必须放在最前面。

这是一个 UMD（Universal Module Definition）wrapper，每一行都是因为当时不知道代码会运行在什么环境里。现在运行环境是确定的：原生 ES modules（ESM）在 Node 和所有浏览器里都能运行，打包工具也都支持，所以这个项目不写 wrapper，直接使用ESM。后面会回到发布的问题（`lodash` 和 `lodash-es`、按函数发布的包）。

**工程搭建依赖的几个概念。**

- **ESM 和 CommonJS。** Node 根据离文件最近的 `package.json` 决定怎么加载 `.js`：`"type": "module"` 表示 ESM（`import` / `export`）；没有这个字段就是 CommonJS（`require` / `module.exports`）。ESM 的 import 是静态的，工具在代码运行之前就能知道用到了哪些导出，没用到的可以删掉（tree shaking）。`lodash-es` 就是为此存在的。

  ```js
  // ESM: the import list is known before the code runs
  import { chunk } from "./chunk.js";
  // CommonJS: require is a function call, resolved at run time
  const { chunk } = require("./chunk");
  ```

- **类型检查和类型擦除。** TypeScript 做两件独立的事：检查类型，以及把 `.ts` 转成 `.js`。Vitest 运行 `.ts` 文件时用 esbuild 逐个文件擦掉类型，但不检查类型。所以类型错了，测试也可能通过。我们需要 `tsc --noEmit` 作为检查类型的测试。

  ```ts
  const n: number = "abc"; // tsc: error TS2322. Vitest: runs fine, n is 'abc'.
  ```

- **模块解析（module resolution）。** TypeScript 看到 `import { VERSION } from '../src/index'` 时，由 `moduleResolution` 决定它指的是哪个文件。`"NodeNext"` 严格遵循 Node 的 ESM 规则，必须写扩展名：`'../src/index.js'`。`"Bundler"` 遵循 Vite 等打包工具的做法，可以不写扩展名。Vitest 基于 Vite，所以 `"Bundler"` 和真正运行我们代码的工具一致。

### 设计与实现

**设计决定。**

- **一个函数一个文件，加上一个汇总导出的 `src/index.ts`（barrel）。** 后面的章节会加 `src/chunk.ts`、`src/slice.ts` 等，每个文件导出一个函数，`src/index.ts` 再统一导出。内部辅助函数放在 `src/.internal/` 和 Lodash 主分支以及 `lodash-es` 的结构一样。现在 `index.ts` 只导出 `VERSION`，让测试有一个真实的东西可以导入。
- **现在用具名导出，`_` 对象以后再做。** 原项目导出一个包含所有函数的 `_` 对象。这个对象是为链式调用（`_(arr).map(...)`）和 `runInContext` 存在的，而这两者都依赖还没写的函数。具名导出是 ESM 最自然的形式；后面会在它们的基础上构建 `_`。
- **测试放在 `test/`，不和源码放在一起。** Lodash 4 的测试在单独的 `test/` 目录里（一个很大的 QUnit 文件）。`src/` 就正好等于这个库本身，不含任何测试文件。不过本项目中每个源文件对应一个测试文件，而不是一个大文件，这样测试失败时能直接定位到对应的函数。
- **不写 `vitest.config.ts`。** Vitest 默认的 include 规则已经能找到 `test/**/*.test.ts`。等到有配置项需要写的时候再加这个文件。
- **显式导入 Vitest，而不是开 `globals: true`。** `import { describe, it, expect } from 'vitest'` 不需要额外配置，也不需要全局类型声明，读代码的人还能看到 `expect` 是从哪来的。
- **`tsconfig.json` 只用来检查。** `noEmit: true`：Vitest 直接运行源码，现在没有任何东西需要编译产物。`strict: true`：Lodash 里到处是 `null` / `undefined` 的处理，严格模式才会逼我们认真对待它们。`isolatedModules: true`：esbuild 每次只编译一个文件，这个选项让 `tsc` 拒绝少数不能单独编译的写法。`lib: ["ES2022"]`，不加 `"DOM"`：Lodash 能在浏览器里用，但它的核心从不假设自己在浏览器里。不引入 DOM 类型，意外写了 `document` 或 `window` 就会报类型错误。这是上面 `typeof global == 'object'` 那种谨慎的现代版本。

**备选方案。**

- **用 Jest 代替 Vitest。** Jest 运行 TypeScript 需要单独的转换（ts-jest 或 Babel），对 ESM 的支持也更麻烦。Vitest 不用任何配置就能运行 `.ts` 和 ESM。原项目用的 QUnit 不是真正的选项：选它是为了在旧浏览器里跑同一套测试，而我们不需要。
- **`moduleResolution: "NodeNext"`。** 它更严格，对 Node 直接运行的代码来说也是正确的选择。但运行我们代码的只有 Vitest，以后还有打包工具；`NodeNext` 会强制每个 `.ts` 的 import 都写 `.js` 扩展名，新手容易被搞糊涂。如果以后要发布给 Node 直接运行的 ESM，到时候再切换。
- **`noUncheckedIndexedAccess: true`。** 它把 `array[i]` 的类型变成 `T | undefined`，这是更诚实的类型。但 Lodash 几乎每一行都在紧凑的循环里按下标访问数组，打开这个选项后，我们需要额外的 `!` 断言。所以不打开它，用 Lodash 的方式处理边界：显式检查 `length`。

**和原项目不同的地方。** 没有 UMD wrapper，不是单文件，测试前不需要构建。Lodash 4 的构建是从 `lodash.js` 生成模块化的包；我们直接写模块，以后如果需要打包，是从这些模块生成。Lodash 主分支后来也是朝这个方向改的。

**注意事项**

- **“测试通过了，所以类型没问题。”** 类型根本没被检查过。每一项完成之前都要跑 `npm run typecheck`。
- **忘了写 `"type": "module"`。** 没有它，Node 会把 `.js` 当成 CommonJS，Vitest 会报出关于 import 不在模块里的奇怪错误。看到 `SyntaxError: Cannot use import statement outside a module`，先检查这个字段。
- **忘了写 `"private": true`。** 只要误敲一次 `npm publish`，就会尝试发布一个冒充 Lodash 的包。
- **全局安装工具链。** 全局安装的 `tsc` 或 `vitest` 可能和项目里的版本不同。npm scripts 总是使用项目自己在 `node_modules/.bin` 里的版本。

### 代码

文件（点击展开查看代码和说明）：

<details>
<summary><code>lodash/package.json</code>（新建）</summary>

```json
{
  "name": "source-dive-lodash",
  "version": "0.0.0",
  "private": true,
  "description": "Lodash rebuilt from scratch, for learning",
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

`vitest run` 运行一次就退出，适合做检查。不带子命令的 `vitest` 会进入 watch 模式，每次保存都重新运行受影响的测试；做某一项的时候用它。

`engines` 声明项目支持哪些 Node 版本。单独使用时，npm 只把它当作建议：Node 版本不对时，`npm install` 打印一条 `EBADENGINE` 警告，然后照常安装。`npm test` 这类 `npm run` 命令从不检查它。

</details>

<details>
<summary><code>lodash/.npmrc</code>（新建）</summary>

```ini
engine-strict=true
```

这一行把 `engines` 的警告变成错误。在 Node 20 下，`npm install` 会直接停止：

```
npm error notsup Required: {"node":">=24"}
npm error notsup Actual:   {"npm":"10.8.2","node":"v20.19.4"}
```

</details>

<details>
<summary><code>lodash/.nvmrc</code>（新建）</summary>

```
24
```

`engines` 只检查版本，不会切换版本。负责切换的是 `.nvmrc`：在 `lodash/` 里运行 `nvm use`，nvm 会选用已安装的最新 24.x。如果连 Node 25 及以后的版本也想排除，就把 `engines` 里的 `">=24"` 改成 `"24.x"`。

</details>

<details>
<summary><code>lodash/tsconfig.json</code>（新建）</summary>

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "isolatedModules": true,
    "noEmit": true,
    "skipLibCheck": true
  },
  "include": ["src", "test"]
}
```

`include` 同时包含 `src` 和 `test`，所以 typecheck 也能发现测试里用错参数调用函数的问题。`skipLibCheck` 跳过对 `node_modules` 里 `.d.ts` 文件的类型检查：那些错误不归我们修，检查它们也很慢。

</details>

<details>
<summary><code>lodash/.gitignore</code>（新建）</summary>

```gitignore
node_modules/
```

</details>

<details>
<summary><code>lodash/src/index.ts</code>（新建）</summary>

```ts
export const VERSION = "0.0.0";
```

原项目在 `lodash.js` 开头写了 `var VERSION = '4.17.21'`，然后设置 `lodash.VERSION = VERSION`，由构建工具保证这个字符串和 `package.json` 一致。我们直接写死；保持同步是第 13 章发布时要处理的问题。

</details>

<details>
<summary><code>lodash/test/index.test.ts</code>（新建）</summary>

```ts
import { describe, expect, it } from "vitest";
import { VERSION } from "../src/index";

describe("entry", () => {
  it("exports VERSION as a semver string", () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
```

不带扩展名的 import 就是验收用例 3：如果模块解析配置错了，这个文件在任何测试运行之前就会加载失败。测试本身对应用例 1。

</details>

运行：

```sh
cd lodash
npm install
npm test
npm run typecheck
```

预期结果：`npm test` 最后输出 `Test Files  1 passed (1)` 和 `Tests  1 passed (1)`。`npm run typecheck` 没有输出，退出码为 0。
