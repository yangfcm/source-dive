# Chapter 0 Setup

This chapter builds the project scaffold: a `package.json`, a TypeScript config, Vitest, and the `src/` folders that mirror Vue's packages.

It writes no Vue feature yet. It follows the setup files at the root of the vuejs/core repository (`vitest.config.ts`, `tsconfig.json`, `packages/global.d.ts`, `rollup.config.js`) and the entry files of `packages/runtime-core`, `packages/runtime-dom` and `packages/vue`.

## 0.1 `package.json`, TypeScript, Vitest, and The Subfolder Structure

### Goal and Requirements

As a learner rebuilding Vue 3, I want a TypeScript project whose `src/` folders match Vue's packages and where dev-only code can be written the way Vue writes it.

Acceptance checks:

1. `npm install`, then `npm test` → Vitest finds `src/__tests__/index.spec.ts` and reports 3 passed tests.
2. `npm run typecheck` → exits with code 0 and reports no type errors.
3. Inside a test, `__DEV__` → `true`.
4. `import { version } from "../index"` → equals `version` in `package.json`. The value is defined in `runtime-core` and reaches the entry through `runtime-dom`.
5. Importing `../reactivity`, `../runtime-core`, `../runtime-dom` and `../compiler-core` → each one loads as a module.

### Analysis

**What the setup means for someone using Vue.** Most people never see Vue's packages. They write `import { ref, createApp } from "vue"` and that's all. But the `vue` package is only a thin entry over smaller packages, and some people use those packages directly:

```ts
// Reactivity alone, no components, no DOM
import { reactive, effect } from "@vue/reactivity";

const state = reactive({ count: 0 });
effect(() => console.log(state.count)); // logs 0
state.count++; // logs 1
```

`@vue/reactivity` runs in Node with no DOM. `@vue/runtime-core` lets you write a renderer for something that isn't the DOM (a canvas, a terminal) through `createRenderer`. The setup chapter is where we decide to keep these boundaries in our rebuild, because they're the boundaries the whole roadmap follows: ch. 1–6 live in `reactivity`, ch. 7–11 in `runtime-core`/`runtime-dom`, ch. 12–15 in `compiler-core`.

**How the original splits its packages.** vuejs/core is a pnpm monorepo. Each folder under `packages/` is a separate npm package with its own `src/` and `__tests__/`. The ones on our roadmap import each other in one direction only:

```
vue ──┬──> runtime-dom ──> runtime-core ──> reactivity ──> shared
      └──> compiler-dom ──> compiler-core ─────────────────> shared
```

A lower package never imports a higher one. `reactivity` knows nothing about components, `runtime-core` knows nothing about the DOM, and the runtime never imports the compiler. This direction is what makes the split useful:

- **Reactivity alone.** A project can use `@vue/reactivity` without the renderer. petite-vue, for example, is built on it.
- **Custom renderers.** `runtime-core` takes the DOM operations as parameters (ch. 7), so `runtime-dom` is only one renderer among possible others.
- **Runtime-only builds.** When a build tool compiles templates ahead of time (`@vitejs/plugin-vue` compiling `.vue` files), the browser needs no compiler. Vue's docs describe the "runtime-only" build that leaves `compiler-*` out and ships less code.

Now look at how the entries chain together. `packages/runtime-dom/src/index.ts` ends with:

```ts
export * from '@vue/runtime-core'
```

And `packages/vue/src/index.ts`, the full build:

```ts
// This entry is the "full-build" that includes both the runtime
// and the compiler, and supports on-the-fly compilation of the template option.
...
export * from '@vue/runtime-dom'
```

So everything `runtime-core` exports also comes out of `runtime-dom` and then out of `vue`. `runtime-core` itself re-exports the reactivity API, but with an explicit list rather than `export *`. Here is the start of `packages/runtime-core/src/index.ts`:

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

Two things to notice. First, `version` lives in `runtime-core`, not in `vue`; it reaches users through the `export *` chain. We copy that exactly, and acceptance check 4 tests it. Second, `__VERSION__` is not a variable defined anywhere in the source. It's a compile-time constant, and that's the next concept.

**Concept: compile-time constants and dead-code elimination.** Vue's source is full of dev-only branches:

```ts
if (__DEV__) {
  warn(`value cannot be made reactive: ${String(target)}`);
}
```

`__DEV__` is never assigned in the source. The build tool replaces the identifier with a value before the code runs, the same way a C preprocessor replaces a `#define`. In a production build, the code above becomes `if (false) { ... }`, and a minifier deletes the whole branch, so the warning text never reaches the user's browser. That's dead-code elimination, and it's why Vue can have detailed dev warnings with no cost in production.

The replacement table lives in `rollup.config.js`, in a function called `resolveDefine()`. A short excerpt:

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

Read the `if`. For the builds that run directly in a browser (`vue.global.js`, `vue.esm-browser.prod.js`), `__DEV__` is hard-coded to `true` or `false`, so Vue ships separate dev and prod files. For the `esm-bundler` build, the one Vite and webpack users get, `__DEV__` is left out of this table. Another step (`resolveReplace()`) turns it into `!!(process.env.NODE_ENV !== 'production')`, and the user's own bundler replaces `process.env.NODE_ENV` when it builds the app. The decision moves from Vue's build to the user's build. A browser has no `process`, so the hard-coded value is the only option for the files that run there unbundled.

TypeScript doesn't know about these constants, so Vue declares them in `packages/global.d.ts`:

```ts
// Global compile-time constants
declare var __DEV__: boolean
declare var __TEST__: boolean
...
declare var __VERSION__: string
```

`declare var` tells the type checker "a global with this type exists at run time" and emits no code. It's a promise, and the build tool keeps it.

```ts
declare var __DEV__: boolean;
const n: number = __DEV__; // tsc: error TS2322, boolean is not a number
// Without the declare line: error TS2304, Cannot find name '__DEV__'
```

**How the original tests.** Vue's root `vitest.config.ts` gives the same constants their test values:

```ts
define: {
  __DEV__: true,
  __TEST__: true,
  __VERSION__: '"test"',
  ...
},
```

Tests run with `__DEV__` set to `true`, so the tests can check that the dev warnings fire. The same file splits tests into Vitest `projects`: the `unit` project runs in Node and excludes `{vue,vue-compat,runtime-dom}`, and the `unit-jsdom` project runs exactly those folders with `environment: "jsdom"`. Only the code that touches the DOM pays for a fake DOM. Test files live next to their package as `packages/<name>/__tests__/*.spec.ts`.

The packages find each other through aliases. `tsconfig.json` maps `"@vue/*": ["./packages/*/src"]` and `vitest.config.ts` passes `resolve: { alias: entries }`, built from the same folder list in `scripts/aliases.js`. So in tests, `import { reactive } from "@vue/reactivity"` reads the source directly instead of a built package.

**Concept: `export *` re-exports.** `export * from "./x"` re-exports every named export of `x`, but not its default export. If two `export *` lines bring in the same name, the name is ambiguous: at run time it's silently left out of the module, and `tsc` reports error TS2308. This matters as the chain grows:

```ts
// a.ts: export const h = 1;
// b.ts: export const h = 2;
// index.ts
export * from "./a";
export * from "./b"; // tsc: TS2308. At run time, `h` is simply missing from index.
```

Inference: the explicit list in `runtime-core`'s re-export of `@vue/reactivity` keeps the public API a deliberate choice. Each re-exported name is visible in one place, and nothing new leaks out just because `reactivity` started exporting it.

**Edge cases and constraints.**

- Our code runs only through Vitest in this phase, so the constants only need values in `vitest.config.ts`. If you run a source file any other way (for example `node --experimental-strip-types src/runtime-core/index.ts`), nothing replaces `__VERSION__`, and you get `ReferenceError: __VERSION__ is not defined`.
- `reactivity` and `compiler-core` have nothing to export yet. A file with no `import` or `export` is a script, not a module, to TypeScript, so each placeholder `index.ts` holds `export {}` to make it a module.
- Git doesn't track empty folders, so the four folders exist only because each one holds an `index.ts`.

**Out of scope.**

- `shared/` (Vue's `@vue/shared`: `isObject`, `hasChanged`, `extend`, ...). It arrives in ch. 1 with its first helper.
- jsdom and the per-folder test environment: ch. 7, when `runtime-dom` first touches the DOM.
- `compiler-dom`, `server-renderer`, `compiler-sfc`: not on this roadmap.
- `__TEST__` and the feature flags (`__FEATURE_OPTIONS_API__`, ...): added if a later chapter needs them.
- Building bundles (Rollup, the `esm-bundler` vs. global builds): not on this roadmap.

**How it relates to the current code.** `vue/` holds only `docs/`. Nothing to build on, nothing to change. The sibling project `lodash/` uses the same toolchain, and its [Chapter 0](../../lodash/docs/ch00-setup.en.md) explains the shared basics in depth: ESM vs. CommonJS, why Vitest strips types without checking them, and `moduleResolution: "Bundler"`. This chapter keeps those choices and focuses on what's specific to Vue.

### Design and Implementation

**Decisions.**

- **Folders, not packages.** `src/reactivity/`, `src/runtime-core/`, `src/runtime-dom/`, `src/compiler-core/`, each with an `index.ts` that plays the role of the package's `src/index.ts`. `src/index.ts` plays the role of the `vue` package. There's one `package.json` for everything.
- **Relative imports between folders.** `runtime-dom` imports `"../runtime-core"`, not `"@vue/runtime-core"`. An import line tells you which folder it reaches into, and there's no alias config to keep in sync.
- **The original's import direction, kept by discipline.** Nothing enforces it, so the rule is: a folder imports only folders below it in the graph in the Analysis section. If `reactivity/` ever contains `../runtime-core`, that's a bug.
- **Tests beside each package, Vue's naming.** `src/<pkg>/__tests__/*.spec.ts`, as in vuejs/core. Tests for the entry go in `src/__tests__/`. Vitest's default include pattern already matches `*.spec.ts`.
- **`__DEV__` and `__VERSION__` from day one.** Later chapters copy Vue's dev warnings (`if (__DEV__) warn(...)`), so the constant exists before the first warning does. `vitest.config.ts` defines the values and `src/global.d.ts` declares the types, just as the original splits them.
- **`__VERSION__` comes from `package.json`.** Vue's tests use the fixed string `"test"`. We read the real version so the test checks that a real value goes through the define step and the re-export chain, not just a fixed string.
- **`lib: ["ES2022"]` without `"DOM"` for now.** Vue's root config includes `"dom"` for all packages. While all our code is reactivity, leaving DOM types out turns an accidental `document` in `reactivity/` into a type error. Ch. 7 adds `"DOM"` when `runtime-dom` needs it.
- **Explicit Vitest imports.** Vue sets `globals: true` and adds `vitest/globals` to its `types`. We import `describe`, `it` and `expect`, like the `lodash/` project. A reader can see where `expect` comes from, and there's no extra config.

**Alternatives.**

- **A real pnpm workspace (`packages/*`, one `package.json` each).** This is closest to the original and would let `@vue/reactivity` resolve for real. It costs a `package.json` per package, workspace config, and either a build step or aliases before the packages can see each other. The repo's CLAUDE.md says no monorepo tooling until there's a concrete need, and learning reactivity isn't one.
- **Aliases (`@vue/*` → `src/*`) in `tsconfig.json` `paths` and Vite's `resolve.alias`.** This keeps our import lines identical to Vue's, which helps when you read the two side by side. The cost is two configs that must agree, and a name that suggests the real npm package when it's really a local folder. We choose relative imports. If the folders grow enough that `../../` paths hurt, adding the alias is a small change.
- **`process.env.NODE_ENV !== "production"` in the source instead of `__DEV__`.** Many libraries do this. It ties the source to a Node global, and the browser builds need a replacement step anyway. `__DEV__` names the intent and lets each build choose the value, which is what `resolveDefine()` does.

**Where we depart from the original.** Plain folders instead of npm packages. Relative imports instead of `@vue/*` aliases. One test environment instead of `projects` (until ch. 7). Two constants instead of fourteen. `__VERSION__` from `package.json` instead of `"test"`. Double quotes and semicolons, matching this repo's Prettier defaults; vuejs/core uses single quotes and no semicolons, and excerpts from it are quoted as written.

**Things to watch out for.**

- **"The tests pass, so the types are fine."** As in `lodash/`, Vitest doesn't check types. A missing `declare var` still runs (Vitest defines the value) but fails `tsc` with TS2304. Run `npm run typecheck` before you consider an item done.
- **Running source files outside Vitest.** The constants exist only where something replaces them. A `ReferenceError` naming a `__DOUBLE_UNDERSCORE__` identifier means the code ran without the define step.
- **Upward imports.** An upward import can still work at first, because ESM handles cycles. It fails later as `undefined` at import time, or as a `Cannot access 'x' before initialization` error, depending on which module loads first. Check the import direction first when you see either one.
- **Two `export *` lines exporting the same name.** The name silently disappears from the entry at run time. Keep `npm run typecheck` in the loop: TS2308 is the only warning you get.
- **Testing the folders by importing them in a chain.** Acceptance check 5 imports each folder directly. If it only imported `src/index.ts`, a broken `compiler-core/index.ts` would go unnoticed, because nothing reaches `compiler-core` from the runtime chain.

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>vue/package.json</code> (new)</summary>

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

The same scripts and versions as `lodash/package.json`. `jsdom` isn't here yet; ch. 7 adds it.

</details>

<details>
<summary><code>vue/.npmrc</code> (new)</summary>

```ini
engine-strict=true
```

`engine-strict` turns the `engines` warning into an install error, as in `lodash/`.

</details>

<details>
<summary><code>vue/.nvmrc</code> (new)</summary>

```
24
```

Running `nvm use` in `vue/` switches to Node 24.

</details>

<details>
<summary><code>vue/.gitignore</code> (new)</summary>

```gitignore
node_modules/
```

</details>

<details>
<summary><code>vue/tsconfig.json</code> (new)</summary>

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

Tests live under `src/`, so `"src"` covers them, and it covers `src/global.d.ts` too. `vitest.config.ts` is included so that its import of `package.json` is type-checked as well; `resolveJsonModule` is what allows that import (Vue's root config sets it too).

</details>

<details>
<summary><code>vue/vitest.config.ts</code> (new)</summary>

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

A `define` value is source code, not a value. `JSON.stringify("0.0.1")` gives `"\"0.0.1\""`, the source text of a string literal. Writing `__VERSION__: pkg.version` would insert the bare text `0.0.1` into the code, which isn't valid JavaScript. Vue's `'"test"'` and `` `"${masterVersion}"` `` add the quotes by hand for the same reason. `with { type: "json" }` is the standard import attribute for JSON modules.

</details>

<details>
<summary><code>vue/src/global.d.ts</code> (new)</summary>

```ts
// Compile-time constants, replaced by Vitest's `define` (see vitest.config.ts)
declare var __DEV__: boolean;
declare var __VERSION__: string;
```

This file has no `import` or `export`, so TypeScript treats it as a global script, and its `declare var` lines are visible in every file. Adding an `export {}` here would turn it into a module and hide them.

</details>

<details>
<summary><code>vue/src/reactivity/index.ts</code> (new)</summary>

```ts
export {};
```

A placeholder: it makes the folder a module, so the folder exists in git. Ch. 1 replaces it.

</details>

<details>
<summary><code>vue/src/runtime-core/index.ts</code> (new)</summary>

```ts
export const version: string = __VERSION__;
```

The same line as the original's `packages/runtime-core/src/index.ts`, line 3. The explicit `: string` is there in Vue because it builds with `isolatedDeclarations`, which requires annotated exports. Here it simply documents the type.

</details>

<details>
<summary><code>vue/src/runtime-dom/index.ts</code> (new)</summary>

```ts
export * from "../runtime-core";
```

</details>

<details>
<summary><code>vue/src/compiler-core/index.ts</code> (new)</summary>

```ts
export {};
```

A placeholder, like `reactivity/index.ts`: it makes the folder a module, so the folder exists in git. Ch. 12 replaces it.

</details>

<details>
<summary><code>vue/src/index.ts</code> (new)</summary>

```ts
export * from "./runtime-dom";
```

The chain `index → runtime-dom → runtime-core` matches `vue → @vue/runtime-dom → @vue/runtime-core`. Ch. 14 adds the compiler side to this entry and registers the runtime compiler there, as `registerRuntimeCompiler` does in the original's `packages/vue/src/index.ts`.

</details>

<details>
<summary><code>vue/src/__tests__/index.spec.ts</code> (new)</summary>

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

The three tests are acceptance checks 3, 4 and 5. The file running at all is check 1. The second test checks both ends of the chain: the entry gets the value that `runtime-core` defines, and `runtime-dom` passes it through unchanged. The last test only checks that each module loads, not what it exports, so it keeps passing when later chapters fill the folders.

</details>

Run it:

```sh
cd vue
nvm use
npm install
npm test
npm run typecheck
```

Expected: `npm test` ends with `Test Files  1 passed (1)` and `Tests  3 passed (3)`. `npm run typecheck` prints only the script header (`> build-vue@0.0.1 typecheck`, `> tsc --noEmit`) and exits with code 0.

### What Learnt

- Vue's packages import in one direction only: `vue` → `runtime-dom` → `runtime-core` → `reactivity` → `shared`, with the compiler on a separate branch. Because a lower package never imports a higher one, `@vue/reactivity` can be used alone, `runtime-core` can drive custom renderers, and runtime-only builds can leave the compiler out.
- `__DEV__` is a compile-time constant: the build tool replaces it with `true` or `false`, and the minifier deletes the `if (false)` branches. That is how Vue has detailed dev warnings at no cost in production. For the `esm-bundler` build, Vue leaves the choice to the user's bundler through `process.env.NODE_ENV`.
- A `define` value is source text, not a value, so a string must carry its own quotes: `JSON.stringify(pkg.version)`, or Vue's `'"test"'`.
- `declare var` in a `.d.ts` file with no `import` or `export` declares a global's type and emits no code. Adding `export {}` turns the file into a module and hides those declarations. In a regular `.ts` file, `export {}` does the opposite job: it makes an otherwise empty file a module.
- `export *` re-exports named exports but not the default export. When two `export *` lines bring in the same name, the name silently disappears at run time, and `tsc`'s TS2308 is the only warning. This is one reason `runtime-core` re-exports `@vue/reactivity` with an explicit list.
- Vitest strips types without checking them, so passing tests say nothing about types. Run `tsc --noEmit` too.
- An upward import can seem to work because ESM tolerates cycles, then fail later as `undefined` or as `Cannot access 'x' before initialization`. When you see either error, check the import direction first.
