# Chapter 0 Setup

This chapter builds a project scaffold: a `package.json`, a TypeScript config, a test runner and an entry file. It doesn't involve any specific Lodash function.

## 0.1 `package.json`, TypeScript, Vitest, and The Entry File `src/index.ts`

### Goal and Requirements

As a learner rebuilding Lodash, I want a TypeScript project where one command runs the tests and another checks the types, so that every later chapter can add a function plus its tests and get feedback right away.

Acceptance checks:

1. `npm install`, then `npm test` → Vitest finds `test/index.test.ts` and reports 1 passed test.
2. `npm run typecheck` → exits with code 0 and prints nothing.
3. `test/index.test.ts` imports `VERSION` from `../src/index` with no file extension, and the import resolves.

### Analysis

**What "setup" means for a utility library.** Developers use the functions Lodash exposes in ways such as `import { chunk } from 'lodash-es'`, `require('lodash')`, or a `<script>` tag that gives them a global `_`. A library's setup decides how other people use its code. For now, the only consumer is our own test suite, so this chapter only has to do one thing: write a function in `src/`, write a test in `test/`, and run it.

**How the original solved "how does code get out".** Lodash 4 was written when no single module system had won. Look at the top of `lodash.js` (4.17.21):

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

And at the bottom:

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

Walk through it:

- `typeof global == 'object'` never throws, even when `global` doesn't exist. That's why every check starts with `typeof`. A bare `global` would be a `ReferenceError` in a browser.
- `global.Object === Object` confirms that `global` really is the global object of the current realm, not a variable some other script happened to name `global`.
- `!exports.nodeType` guards against a browser quirk: an element with `id="exports"` becomes a global variable called `exports`. Without the check, Lodash would attach itself to a DOM node.
- The bottom checks AMD first, then CommonJS, then falls back to a global. The comment explains the order: build optimizers like r.js look for that exact `define` pattern, so it has to come first.

This is a UMD (Universal Module Definition) wrapper. Every line of it exists because nobody knew what environment the code would run in. In 2026 the environment is known: native ES modules (ESM) run in Node and in every browser, and bundlers support them. So we skip the wrapper and write ESM from day one. A later chapter comes back to publishing (`lodash` vs. `lodash-es`, per-function packages).

**Concepts the setup rests on.**

- **ESM vs. CommonJS.** Node decides how to load a `.js` file from the nearest `package.json`: `"type": "module"` means ESM (`import`/`export`); without it, CommonJS (`require`/`module.exports`). ESM imports are static, so tools know which exports are used before the code runs and can drop the rest (tree shaking). That's the reason `lodash-es` exists.

  ```js
  // ESM: the import list is known before the code runs
  import { chunk } from "./chunk.js";
  // CommonJS: require is a function call, resolved at run time
  const { chunk } = require("./chunk");
  ```

- **Type-checking vs. type-stripping.** TypeScript does two separate jobs: check the types, and turn `.ts` into `.js`. Vitest runs `.ts` files by stripping the types with esbuild, file by file, without checking them. So a test can pass while the types are wrong. We need `tsc --noEmit` as the test that checks types.

  ```ts
  const n: number = "abc"; // tsc: error TS2322. Vitest: runs fine, n is 'abc'.
  ```

- **Module resolution.** When TypeScript sees `import { VERSION } from '../src/index'`, `moduleResolution` decides which file that means. `"NodeNext"` follows Node's ESM rules exactly, which require the extension: `'../src/index.js'`. `"Bundler"` follows what Vite and other bundlers do, which allows leaving the extension off. Vitest is built on Vite, so `"Bundler"` matches the tool that actually runs our code.

### Design and Implementation

**Decisions.**

- **One file per function, plus a barrel `src/index.ts`.** Later chapters add `src/chunk.ts`, `src/slice.ts` and so on, each exporting one function, and `src/index.ts` re-exports them. Internal helpers go in `src/.internal/`, the same layout as the Lodash main branch and `lodash-es`. For now, `index.ts` exports just `VERSION`, so the test has something real to import.
- **Named exports now, the `_` object later.** The original exports one `_` object holding every function. That object exists for chaining (`_(arr).map(...)`) and `runInContext`, and both depend on functions we haven't written yet. Named exports are the natural ESM form; a later chapter builds `_` on top of them.
- **Tests in `test/`, not next to the source.** Lodash 4 keeps its tests in a separate `test/` folder (a single large QUnit file). `src/` is then exactly the library, with no test files in it. This project, though, keeps one test file per source file instead of one big file, so a failing test points straight at the function it covers.
- **No `vitest.config.ts`.** Vitest's default include pattern already finds `test/**/*.test.ts`. We add a config file when there's a setting to put in it.
- **Explicit Vitest imports instead of `globals: true`.** `import { describe, it, expect } from 'vitest'` needs no extra config and no global type declarations, and a reader can see where `expect` comes from.
- **`tsconfig.json` for checking only.** `noEmit: true`, because Vitest runs the source directly and nothing needs compiled output yet. `strict: true`, because Lodash is full of `null`/`undefined` handling and strict mode is what forces us to deal with it. `isolatedModules: true`, because esbuild compiles one file at a time, and this flag makes `tsc` reject the few constructs that can't be compiled that way. `lib: ["ES2022"]` without `"DOM"`: Lodash works in browsers, but its core never assumes a browser. Leaving the DOM types out means an accidental `document` or `window` is a type error. That's the modern version of the `typeof global == 'object'` caution above.

**Alternatives.**

- **Jest instead of Vitest.** Jest needs a separate transform (ts-jest or Babel) to run TypeScript and has more friction with ESM. Vitest runs `.ts` and ESM with no setup. The original's QUnit isn't a real option: it was chosen to run the same tests in old browsers, which we don't need.
- **`moduleResolution: "NodeNext"`.** It's stricter and correct for code that Node runs directly. But only Vitest and later a bundler run our code, and `NodeNext` would force a `.js` extension onto every `.ts` import, which confuses newcomers. If we later publish ESM for Node to run directly, we can switch then.
- **`noUncheckedIndexedAccess: true`.** It makes `array[i]` typed as `T | undefined`, which is the honest type. But Lodash indexes arrays in tight loops on almost every line, and with this flag on we'd need extra `!` assertions. So we leave it off and handle bounds the way Lodash does: with explicit `length` checks.

**Where we depart from the original.** No UMD wrapper, no single file, no build step before testing. Lodash 4's build generated the modular packages from `lodash.js`; we write the modules directly, and if we ever need a bundle, it is generated from those modules. The Lodash main branch later moved in this direction too.

**Things to watch out for**

- **"Tests pass, so the types are fine."** The types aren't checked at all. Run `npm run typecheck` before you consider an item done.
- **Forgetting `"type": "module"`.** Without it, Node treats `.js` as CommonJS and Vitest prints confusing errors about `import` outside a module. If you see `SyntaxError: Cannot use import statement outside a module`, check this field first.
- **Forgetting `"private": true`.** One mistyped `npm publish` would try to push a package that pretends to be Lodash.
- **Installing the toolchain globally.** A globally installed `tsc` or `vitest` may be a different version from the project's. The npm scripts always use the project's own copy from `node_modules/.bin`.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/package.json</code> (new)</summary>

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

`vitest run` runs once and exits, which is what you want for a check. `vitest` with no subcommand stays in watch mode and reruns affected tests on every save; use it while working on an item.

`engines` declares which Node versions the project supports. On its own, npm treats it as advice: with the wrong Node, `npm install` prints an `EBADENGINE` warning and installs anyway. `npm run` commands such as `npm test` never check it.

</details>

<details>
<summary><code>lodash/.npmrc</code> (new)</summary>

```ini
engine-strict=true
```

This turns the `engines` warning into an error. On Node 20, `npm install` now stops with:

```
npm error notsup Required: {"node":">=24"}
npm error notsup Actual:   {"npm":"10.8.2","node":"v20.19.4"}
```

</details>

<details>
<summary><code>lodash/.nvmrc</code> (new)</summary>

```
24
```

`engines` only checks the version; it never changes it. `.nvmrc` is the part that switches: run `nvm use` in `lodash/` and nvm picks the newest installed 24.x. Write `"24.x"` in `engines` instead of `">=24"` if you want to rule out Node 25 and later too.

</details>

<details>
<summary><code>lodash/tsconfig.json</code> (new)</summary>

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

`include` covers `test` as well as `src`, so typecheck also catches tests that call a function with the wrong arguments. `skipLibCheck` skips type-checking the `.d.ts` files in `node_modules`: their errors aren't ours to fix, and checking them is slow.

</details>

<details>
<summary><code>lodash/.gitignore</code> (new)</summary>

```gitignore
node_modules/
```

</details>

<details>
<summary><code>lodash/src/index.ts</code> (new)</summary>

```ts
export const VERSION = "0.0.0";
```

The original writes `var VERSION = '4.17.21'` at the top of `lodash.js`, then sets `lodash.VERSION = VERSION`, and its build tool keeps that string in sync with `package.json`. We hard-code it; keeping it in sync is a publishing concern for Chapter 13.

</details>

<details>
<summary><code>lodash/test/index.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { VERSION } from "../src/index";

describe("entry", () => {
  it("exports VERSION as a semver string", () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
```

The import without an extension is acceptance check 3: if module resolution were wrong, this file would fail to load before any test ran. The test itself is check 1.

</details>

Run it:

```sh
cd lodash
npm install
npm test
npm run typecheck
```

Expected: `npm test` ends with `Test Files  1 passed (1)` and `Tests  1 passed (1)`. `npm run typecheck` prints nothing and exits with code 0.
