# Chapter 2 Type Checks

This chapter builds the type checks that every later chapter leans on. It starts with `getTag`, Lodash's one reliable way to ask "what kind of value is this?", and the `Symbol.toStringTag` trick that broke the old way of asking. Then come the checks built on it: `isObject`, `isObjectLike` and `isPlainObject`; `isLength`, `isArrayLike`, `isArguments` and `isTypedArray`; and `isNil` and `isEmpty`. Along the way, the minimal helpers Chapter 1 put in `src/.internal/` (`isObject`, `isSymbol`, `isLength`, `isArrayLike`) become the real public functions. It follows `baseGetTag`, `getRawTag`, `getTag`, `isSymbol`, `isObject`, `isObjectLike`, `isPlainObject`, `isLength`, `isArrayLike`, `isFunction`, `isArguments`, `isTypedArray`, `isPrototype`, `isNil` and `isEmpty` in `lodash.js` (4.17.21).

## 2.1 `getTag`: `Object.prototype.toString` and The `Symbol.toStringTag` Pitfall

### Goal and Requirements

As a Lodash user, I want every type check to classify a value by what it really is, so that a plain object can't pass as an array, a symbol or `arguments` just by setting `Symbol.toStringTag`. Lodash gets there through one internal function, `getTag`, and this item builds it and rebuilds `isSymbol` on top of it.

Acceptance checks:

1. `getTag(null)` → `"[object Null]"`; `getTag(undefined)` → `"[object Undefined]"`.
2. Built-in values get their built-in tag: `[]` → `"[object Array]"`, `new Map()` → `"[object Map]"`, `function* () {}` → `"[object GeneratorFunction]"`, `async () => {}` → `"[object AsyncFunction]"`, `Symbol()` → `"[object Symbol]"`, `new Uint8Array(1)` → `"[object Uint8Array]"`, an `arguments` object → `"[object Arguments]"`.
3. With `fake = { [Symbol.toStringTag]: "Array" }`, `Object.prototype.toString.call(fake)` → `"[object Array]"`, but `getTag(fake)` → `"[object Object]"`. Afterwards `fake` still has its own tag `"Array"`.
4. `getTag(Object.create({ [Symbol.toStringTag]: "Array" }))` → `"[object Object]"`, and no own tag property is left behind.
5. `getTag(Object.freeze({ [Symbol.toStringTag]: "Array" }))` → `"[object Array]"`: a tag that can't be overwritten can't be removed either. This is a known limit.
6. `isSymbol(Symbol())` and `isSymbol(Object(Symbol()))` → `true`; `isSymbol({ [Symbol.toStringTag]: "Symbol" })` → `false`. The Chapter 1 version returns `true` for that last one.

### Analysis

**What this means to a user.** Users never call `getTag`: it's private. But most of Lodash calls it. Every `is*` function that can't answer with `typeof` asks `getTag`, and the big algorithms later in this roadmap switch on its result: `isEqual` compares two values by their tag (Chapter 6), and `cloneDeep` picks how to copy a value by its tag (Chapter 8). It's Lodash's type switch:

```js
getTag([1, 2]);        // "[object Array]"
getTag(new Date());    // "[object Date]"
getTag(new Set());     // "[object Set]"
getTag(null);          // "[object Null]"
```

If `getTag` can be fooled, all of those can be fooled with it.

**Why `typeof` and `instanceof` aren't enough.** `typeof` has only eight answers: `"undefined"`, `"boolean"`, `"number"`, `"bigint"`, `"string"`, `"symbol"`, `"function"` and `"object"`. Arrays, dates, maps, regexes, `arguments` and `null` all say `"object"`. `instanceof` walks the prototype chain, so it fails for values from another realm (an iframe, a Node `vm` context, a worker) and it can be fooled by changing the prototype:

```js
const iframeArray = frames[0].Array.of(1, 2);
iframeArray instanceof Array;     // false: a different Array constructor
const fakeDate = Object.setPrototypeOf({}, Date.prototype);
fakeDate instanceof Date;         // true, but it holds no date
```

**`Object.prototype.toString` and internal slots.** Since ES5, `Object.prototype.toString` called on a value returns `"[object " + tag + "]"`. In ES2015 and later, the spec computes `tag` like this:

1. `undefined` → `"[object Undefined]"`, `null` → `"[object Null]"`.
2. Otherwise convert the value to an object and pick a *builtinTag* from its internal slots, which user code can't fake: `Array` (a real array), `Arguments`, `Function` (anything callable), `Error`, `Boolean`, `Number`, `String`, `Date`, `RegExp`. Everything else gets `Object`.
3. Read the value's `Symbol.toStringTag` property. If it's a string, use it instead of builtinTag.

```js
const toString = Object.prototype.toString;
toString.call([]);                          // "[object Array]"   (builtinTag)
toString.call(new Map());                   // "[object Map]"     (Map.prototype[Symbol.toStringTag])
toString.call({ [Symbol.toStringTag]: "Array" });  // "[object Array]"   (a lie)
```

It's called as `toString.call(value)` because many values override `toString`: `[1, 2].toString()` is `"1,2"`.

Step 3 has two consequences:

- Any object can claim any tag, including the built-in ones. In ES5 the tag came from the internal `[[Class]]` property and couldn't lie. Lodash 4's type checks were written for that world.
- Newer built-ins have no builtinTag at all. `Map`, `Set`, `Promise`, `Symbol`, the typed arrays, generator and async functions, `Math` and `JSON` get their names only from `Symbol.toStringTag`. Take the tag away and a `Map` is just an `Object`:

```js
class MyMap extends Map {}
const m = new MyMap();
Object.defineProperty(m, Symbol.toStringTag, { value: undefined });
toString.call(m);   // "[object Object]"
```

So a fix can't simply ignore `Symbol.toStringTag`. It has to ignore the fake ones and keep the real ones.

**How the original does it.** `baseGetTag` and `getRawTag` in `lodash.js`:

```js
function baseGetTag(value) {
  if (value == null) {
    return value === undefined ? undefinedTag : nullTag;
  }
  return (symToStringTag && symToStringTag in Object(value))
    ? getRawTag(value)
    : objectToString(value);
}

function getRawTag(value) {
  var isOwn = hasOwnProperty.call(value, symToStringTag),
      tag = value[symToStringTag];

  try {
    value[symToStringTag] = undefined;
    var unmasked = true;
  } catch (e) {}

  var result = nativeObjectToString.call(value);
  if (unmasked) {
    if (isOwn) {
      value[symToStringTag] = tag;
    } else {
      delete value[symToStringTag];
    }
  }
  return result;
}
```

Walk through it:

- `null` and `undefined` are answered directly. In ES3 engines `toString.call(null)` didn't return `"[object Null]"`; ES5 added those two spec steps. My reading is that the branch keeps old engines consistent and skips the `Object(value)` call below.
- `symToStringTag in Object(value)` asks whether the tag exists anywhere on the prototype chain. `in` throws on primitives (`"x" in "abc"` is a `TypeError`), so `Object(value)` boxes them first. `symToStringTag &&` guards engines without `Symbol`. Plain objects and arrays have no tag anywhere, so the common case skips `getRawTag` entirely.
- `getRawTag` *hides* the tag: it writes an own property `undefined` over it, calls `toString` (which now falls back to builtinTag), and then puts things back. It writes `undefined` instead of deleting because deleting only removes an *own* property, and an inherited tag would still be found on the prototype. An own `undefined` shadows both cases, and a non-string tag makes `toString` use builtinTag.
- Restoring: if the tag was an own property, write the old value back; if it was inherited, delete the shadow so the object is as it was.
- The write can fail, and that's what keeps real built-ins correct. `Map.prototype[Symbol.toStringTag]` is `{ value: "Map", writable: false }`, and so are `Symbol.prototype`'s and `Math`'s. The typed arrays' tag is a getter with no setter on `%TypedArray%.prototype`. In strict mode a write to a read-only or getter-only property throws a `TypeError`, which the `try` catches. `lodash.js` isn't strict mode (it has no `"use strict"`), so there the write fails silently: `unmasked` is `true`, but the tag never moved, and the restore does nothing. Either way `toString` still sees the real tag. The objects whose tag *can't* be removed are exactly the built-ins whose tag is true.

When did this arrive? The Lodash changelog for v4.16.5 (Oct. 30, 2016) says: "Made "isType" methods resistant to `toStringTag` spoofing". I couldn't confirm the exact commit, but `getRawTag` in 4.17.21 is the code that does it.

`lodash.js` also has a `getTag` that wraps `baseGetTag` with a fallback for old engines:

```js
var getTag = baseGetTag;

// Fallback for data views, maps, sets, and weak maps in IE 11 and promises in Node.js < 6.
if ((DataView && getTag(new DataView(new ArrayBuffer(1))) != dataViewTag) ||
    (Map && getTag(new Map) != mapTag) || /* ...Promise, Set, WeakMap... */) {
  getTag = function(value) {
    var result = baseGetTag(value),
        Ctor = result == objectTag ? value.constructor : undefined,
        ctorString = Ctor ? toSource(Ctor) : '';
    // switch (ctorString): map the constructor's source text to the right tag
  };
}
```

IE 11 reported `"[object Object]"` for a `Map`, so Lodash recognized the constructor by its source text instead. The check runs once, when the library loads, and replaces `getTag` only in engines that need it.

**Edge cases.**

- **Frozen objects and getter tags can still lie.** `Object.freeze({ [Symbol.toStringTag]: "Array" })` can't be written to, so `getTag` returns `"[object Array]"`. The same goes for a class with `get [Symbol.toStringTag]() { return "Foo"; }`: `getTag(new Foo())` is `"[object Foo]"`. That's a common, legitimate pattern for custom classes, and `getTag` can't tell it apart from a built-in. The unmasking is best-effort.
- **`getTag` writes to its argument.** For an object with a writable tag, it adds or overwrites a property and then restores or deletes it. Setters run, and Proxy `set` and `deleteProperty` traps fire.
- **Primitives with a tag.** A symbol primitive reaches `getRawTag`, because `Symbol.prototype` has a tag. Writing a property on a primitive throws in strict mode, which is caught, and `toString` returns `"[object Symbol]"`.

**Out of scope.** The checks built on `getTag` come in the next items. `isEqual`'s `equalByTag` is Chapter 6, and `cloneDeep`'s `initCloneByTag` is Chapter 8. `isFunction` is discussed in 2.3.

**Relation to the current code.** Chapter 1 wrote a minimal `isSymbol` in `src/.internal/` for `toNumber`. It calls `Object.prototype.toString` directly, so it accepts `{ [Symbol.toStringTag]: "Symbol" }`. The Chapter 1 doc flagged this. This item adds `getTag`, rebuilds `isSymbol` on it, and moves `isSymbol` to `src/` as a public function, as it is in Lodash.

### Design and Implementation

**Decisions.**

- **`getTag` lives in `src/.internal/getTag.ts`.** It's private in Lodash too: there's no `_.getTag`.
- **One `getTag` instead of `baseGetTag` plus `getTag`.** We target ES2022 engines, where `Map`, `Set`, `DataView` and `Promise` all report their tags, so the IE 11 fallback has nothing to do. With no fallback, `baseGetTag` and `getTag` are the same function, and we keep the name the rest of Lodash calls.
- **`getRawTag` is a private function in the same file.** Nothing else uses it, so it isn't exported.
- **It returns `string`, not a union of tag literals.** Tags are open-ended: any object can report any string, so a union would lie.
- **Each file declares the tags it uses** (`const symbolTag = "[object Symbol]"`). `lodash.js` declares them all once at the top of its single file. We have no shared file, and a local constant keeps each module readable on its own.
- **`isSymbol` moves to `src/isSymbol.ts` and is exported.** Its logic stays; only the tag lookup changes. `toNumber`'s import follows it.

**Alternatives.**

- **Trust `Object.prototype.toString`.** It's what Lodash did before 4.16.5, and what many libraries still do. It's simpler and never writes to the value, but any object can claim to be an `Array` or `Arguments`.
- **Brand checks.** Call a built-in method that only works on the real type and see whether it throws: `Map.prototype.has.call(x)`, or `ArrayBuffer.isView(x)`, or Node's `util.types.isMap(x)`. These read internal slots, so they can't be fooled and they work across realms. But each type needs its own check, and there's no single string to `switch` on, which is what `isEqual` and `cloneDeep` need. Lodash uses brand checks where Node provides them (see `isTypedArray` in 2.3), and uses the tag everywhere else.
- **`instanceof`.** Breaks across realms, as shown above.

**Where we depart from the original.**

- No `symToStringTag &&` guard: `Symbol` always exists in our targets.
- `let unmasked = false` is declared before the `try`. The original's `var unmasked = true` inside the `try` relies on `var` hoisting: if the write throws, `unmasked` is hoisted but never assigned, so it's `undefined`.
- `catch {}` without a binding (ES2019), with a comment saying why it's empty.
- Our modules are ES modules, which are always strict, so a failed write throws and is caught. In sloppy `lodash.js` it fails silently. The result is the same.
- `value as Record<symbol, unknown>`, so TypeScript allows reading and writing a symbol key on an `unknown`.

**Things to watch out for**

- **`value.toString()` isn't `Object.prototype.toString.call(value)`.** Arrays, dates, errors and many classes override `toString`.
- **`getTag` isn't read-only.** It writes, and sometimes deletes, a property. Deleting a property can make V8 switch an object to slower "dictionary mode" (inference: worth knowing before calling it in a hot loop on objects with inherited tags).
- **Testing spoofing with own properties only.** Own, inherited, frozen and getter tags take different paths through `getRawTag`. The tests cover the first three.
- **Assuming the tag check settles it.** A getter tag on a class can still say `"Arguments"`. Where it matters, Lodash adds other checks, like `isPlainObject`'s prototype check in 2.2.

### Code

Before applying the code, move the file so Git keeps its history:

```sh
git mv lodash/src/.internal/isSymbol.ts lodash/src/isSymbol.ts
```

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/.internal/getTag.ts</code> (new)</summary>

```ts
const objectProto = Object.prototype;
const hasOwnProperty = objectProto.hasOwnProperty;
const objectToString = objectProto.toString;
const symToStringTag = Symbol.toStringTag;

export function getTag(value: unknown): string {
  if (value == null) {
    return value === undefined ? "[object Undefined]" : "[object Null]";
  }
  return symToStringTag in Object(value)
    ? getRawTag(value as Record<symbol, unknown>)
    : objectToString.call(value);
}

// Reads the tag with `Symbol.toStringTag` hidden, so objects can't fake a built-in tag.
function getRawTag(value: Record<symbol, unknown>): string {
  const isOwn = hasOwnProperty.call(value, symToStringTag);
  const tag = value[symToStringTag];
  let unmasked = false;

  try {
    value[symToStringTag] = undefined;
    unmasked = true;
  } catch {
    // Read-only or getter-only tag (Map, Symbol, typed arrays, frozen objects): keep it.
  }

  const result = objectToString.call(value);
  if (unmasked) {
    if (isOwn) {
      value[symToStringTag] = tag;
    } else {
      delete value[symToStringTag];
    }
  }
  return result;
}
```

`hasOwnProperty` and `toString` are saved from `Object.prototype` when the module loads, so an object that defines its own `hasOwnProperty` or `toString` can't change what they do. `lodash.js` does the same with `nativeObjectToString`.

</details>

<details>
<summary><code>lodash/src/isSymbol.ts</code> (moved from <code>src/.internal/</code>, changed)</summary>

```diff
@@ -1,10 +1,10 @@
-     const objectToString = Object.prototype.toString;
+  1  import { getTag } from "./.internal/getTag";
+  2
+  3  const symbolTag = "[object Symbol]";
   4
   5  export function isSymbol(value: unknown): value is symbol | Symbol {
   6    return (
   7      typeof value == "symbol" ||
-         (typeof value == "object" &&
-           value != null &&
-           objectToString.call(value) == "[object Symbol]")
+  8      (typeof value == "object" && value != null && getTag(value) == symbolTag)
   9    );
  10  }
```

The shape matches the original: `typeof` catches symbol primitives cheaply, and only objects go to `getTag`, for boxed symbols. The `typeof value == "object" && value != null` part becomes `isObjectLike` in 2.2.

</details>

<details>
<summary><code>lodash/src/toNumber.ts</code> (changed)</summary>

```diff
@@ -1,5 +1,5 @@
   1  import { isObject } from "./.internal/isObject";
-     import { isSymbol } from "./.internal/isSymbol";
+  2  import { isSymbol } from "./isSymbol";
   3
   4  const NAN = 0 / 0;
   5  const reIsBadHex = /^[-+]0x[0-9a-f]+$/i;
```

Only the import path changes.

</details>

<details>
<summary><code>lodash/src/index.ts</code> (changed)</summary>

```diff
@@ -2,6 +2,7 @@
   2
   3  export { compact } from "./compact";
   4  export { chunk } from "./chunk";
+  5  export { isSymbol } from "./isSymbol";
   6  export { slice } from "./slice";
   7  export { toFinite } from "./toFinite";
   8  export { toInteger } from "./toInteger";
```

`getTag` isn't exported: it stays internal.

</details>

<details>
<summary><code>lodash/test/getTag.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { getTag } from "../src/.internal/getTag";

const objectToString = Object.prototype.toString;

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("getTag", () => {
  it("tags null and undefined", () => {
    expect(getTag(null)).toBe("[object Null]");
    expect(getTag(undefined)).toBe("[object Undefined]");
  });

  it("returns the built-in tag of each type", () => {
    expect(getTag([])).toBe("[object Array]");
    expect(getTag({})).toBe("[object Object]");
    expect(getTag("a")).toBe("[object String]");
    expect(getTag(1)).toBe("[object Number]");
    expect(getTag(new Date())).toBe("[object Date]");
    expect(getTag(() => {})).toBe("[object Function]");
    expect(getTag(function* () {})).toBe("[object GeneratorFunction]");
    expect(getTag(async () => {})).toBe("[object AsyncFunction]");
    expect(getTag(new Map())).toBe("[object Map]");
    expect(getTag(Symbol("s"))).toBe("[object Symbol]");
    expect(getTag(new Uint8Array(1))).toBe("[object Uint8Array]");
    expect(getTag(toArgs())).toBe("[object Arguments]");
  });

  it("ignores an own Symbol.toStringTag and puts it back", () => {
    const fake = { [Symbol.toStringTag]: "Array" };
    expect(objectToString.call(fake)).toBe("[object Array]");
    expect(getTag(fake)).toBe("[object Object]");
    expect(Object.hasOwn(fake, Symbol.toStringTag)).toBe(true);
    expect(fake[Symbol.toStringTag]).toBe("Array");
  });

  it("ignores an inherited Symbol.toStringTag and leaves no own property", () => {
    const fake = Object.create({ [Symbol.toStringTag]: "Array" });
    expect(getTag(fake)).toBe("[object Object]");
    expect(Object.hasOwn(fake, Symbol.toStringTag)).toBe(false);
  });

  it("keeps a tag it can't overwrite", () => {
    const frozen = Object.freeze({ [Symbol.toStringTag]: "Array" });
    expect(getTag(frozen)).toBe("[object Array]");
  });
});
```

Like `baseSlice.test.ts`, this tests an internal function by importing it from `src/.internal/` directly. `toArgs` returns its own `arguments` object; the rest parameter only tells TypeScript that it accepts any arguments. In the `Map`, `Symbol`, `Uint8Array`, generator and async function cases, `getRawTag` tries to hide the tag and fails, which is why they still come out right.

</details>

<details>
<summary><code>lodash/test/isSymbol.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { isSymbol } from "../src/index";

describe("isSymbol", () => {
  it("accepts symbol primitives and boxed symbols", () => {
    expect(isSymbol(Symbol("s"))).toBe(true);
    expect(isSymbol(Symbol.iterator)).toBe(true);
    expect(isSymbol(Object(Symbol("s")))).toBe(true);
  });

  it("rejects everything else", () => {
    expect(isSymbol("abc")).toBe(false);
    expect(isSymbol(null)).toBe(false);
    expect(isSymbol({})).toBe(false);
  });

  it("can't be fooled by Symbol.toStringTag", () => {
    expect(isSymbol({ [Symbol.toStringTag]: "Symbol" })).toBe(false);
  });
});
```

The last test fails on the Chapter 1 version, which returns `true`.

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  10 passed (10)` and `Tests  47 passed (47)`; typecheck exits with code 0.

### What Learnt

- `Object.prototype.toString.call(value)` returns `"[object Tag]"`. The tag comes from internal slots for `Array`, `Arguments`, `Function`, `Error`, `Boolean`, `Number`, `String`, `Date` and `RegExp`, and from `Symbol.toStringTag` for everything newer (`Map`, `Set`, `Symbol`, typed arrays, async and generator functions).
- Since ES2015, any object can fake its tag with `Symbol.toStringTag`, so a type check based on `toString` alone can be fooled: `{ [Symbol.toStringTag]: "Array" }` reports `"[object Array]"`.
- `getRawTag` hides the tag by writing an own `undefined` over it, reads `toString`, and then restores the own value or deletes the shadow. The write fails for read-only and getter-only tags, and that failure is what keeps real built-ins such as `Map` correctly tagged.
- In strict mode (every ES module), writing to a read-only property throws a `TypeError`; in sloppy mode it fails silently. Code that probes by writing needs a `try`/`catch` to work in both.
- `typeof` has only eight answers and `instanceof` breaks across realms. A tag string gives one realm-independent value that `isEqual` and `cloneDeep` can `switch` on.
- Old-engine workarounds such as `getTag`'s IE 11 fallback are chosen once, when the library loads, not checked on every call.

## 2.2 `isObject` vs. `isObjectLike`, and How `isPlainObject` Checks The Prototype

### Goal and Requirements

As a Lodash user, I want three checks that answer three different questions about objects: can it hold properties (`isObject`), is it an object but not a function (`isObjectLike`), and was it made by `Object` itself (`isPlainObject`). Then code such as `merge` and `cloneDeep` knows which objects it may walk into.

Acceptance checks:

1. `isObject({})`, `isObject([1, 2, 3])`, `isObject(() => {})`, `isObject(Object("a"))` → `true`; `isObject(null)`, `isObject(undefined)`, `isObject("a")`, `isObject(1)` → `false`.
2. `isObjectLike({})`, `isObjectLike([1, 2, 3])` → `true`; `isObjectLike(() => {})`, `isObjectLike(null)`, `isObjectLike("a")` → `false`.
3. `isPlainObject({})`, `isPlainObject({ x: 0, y: 0 })`, `isPlainObject(Object.create(null))`, `isPlainObject(Object.create(Object.prototype))` → `true`.
4. `isPlainObject(new Foo())` for a class `Foo`, `isPlainObject(Object.create({}))`, `isPlainObject([1, 2, 3])`, `isPlainObject(new Date())`, `isPlainObject(Math)`, `isPlainObject(null)`, `isPlainObject("a")` → `false`.
5. `isPlainObject({ [Symbol.toStringTag]: "Array" })` → `true`: 2.1's `getTag` sees through the fake tag.
6. A plain object from another realm, `vm.runInNewContext("({ a: 1 })")`, → `true`, although its `constructor` isn't this realm's `Object`.

### Analysis

**What these mean to a user.**

- `isObject` follows the docs: "Checks if `value` is the language type of `Object`. (e.g. arrays, functions, objects, regexes, `new Number(0)`, and `new String('')`)". It answers "can I put properties on this, or read `valueOf` from it?" `toNumber` (Chapter 1) uses it, and so do `set` (Chapter 4) and `isIterateeCall`.
- `isObjectLike` is "not `null`, and `typeof` is `"object"`". It's the cheap first filter in most `is*` functions: if a value isn't object-like, it can't be a boxed symbol, an `arguments` object or a typed array, so there's no need to call `getTag`.
- `isPlainObject` asks "is this a dictionary?": made by `{}`, `new Object()` or `Object.create(null)`. That's the question `merge` asks before it walks into a value instead of replacing it (Chapter 8):

```js
_.merge({ a: { x: 1 } }, { a: { y: 2 } });          // { a: { x: 1, y: 2 } }: plain objects are merged into
_.merge({ d: new Date(0) }, { d: new Date(1000) }); // d is replaced: a Date isn't walked into
```

**`typeof` and objects.** `typeof null` is `"object"`. That's a bug from the first JavaScript engine, where values carried a type tag and `0` meant "object", and `null` was the null pointer, all zero bits. Fixing it was proposed for ES2015 and rejected because it would break existing sites. So every object check needs `value != null`. Functions are objects too (`typeof` says `"function"`): they can carry properties, which is why `isObject` accepts them and `isObjectLike` doesn't.

```js
typeof null;            // "object"
typeof (() => {});      // "function"
typeof Object("a");     // "object": a boxed string
```

**Prototypes and `constructor`.** Every object has a prototype (or `null`). `constructor` is normally a property of the prototype, not of the instance:

```js
Object.getPrototypeOf({}) === Object.prototype;           // true
Object.getPrototypeOf(Object.create(null));               // null
class Foo {}
Object.getPrototypeOf(new Foo()) === Foo.prototype;       // true
Object.hasOwn(Foo.prototype, "constructor");              // true: Foo
Object.hasOwn(new Foo(), "constructor");                  // false
```

**Realms.** Each iframe, worker and Node `vm` context has its own set of built-ins: its own `Object`, `Array` and `Object.prototype`. A plain object made in an iframe has the iframe's `Object.prototype`, so `proto === Object.prototype` and `obj.constructor === Object` are both `false` in the parent page. What the two `Object` constructors share is their source text: `Function.prototype.toString` returns `"function Object() { [native code] }"` for both.

**How the original implements them.** `isObject`, `isObjectLike` and `isPlainObject` in `lodash.js`:

```js
function isObject(value) {
  var type = typeof value;
  return value != null && (type == 'object' || type == 'function');
}

function isObjectLike(value) {
  return value != null && typeof value == 'object';
}

var objectCtorString = funcToString.call(Object);

function isPlainObject(value) {
  if (!isObjectLike(value) || baseGetTag(value) != objectTag) {
    return false;
  }
  var proto = getPrototype(value);
  if (proto === null) {
    return true;
  }
  var Ctor = hasOwnProperty.call(proto, 'constructor') && proto.constructor;
  return typeof Ctor == 'function' && Ctor instanceof Ctor &&
    funcToString.call(Ctor) == objectCtorString;
}
```

Walk through `isPlainObject`:

1. **Object-like, with tag `Object`.** This rejects primitives, functions, arrays, dates, `arguments` (`"[object Arguments]"`) and `Math` (`"[object Math]"`). Because the tag comes from `getTag`, a fake `Symbol.toStringTag` can't make a plain object fail this step, or make an array pass it.
2. **A `null` prototype is plain.** `Object.create(null)` is the purest dictionary there is.
3. **Only trust a `constructor` the prototype owns.** `hasOwnProperty.call(proto, 'constructor')` rejects `Object.create({})`: its prototype is an ordinary object whose `constructor` is inherited from `Object.prototype`. An object with an extra layer of prototype isn't plain. Reading `proto.constructor`, not `value.constructor`, also means an own `constructor` property on the value, as in `{ constructor: Foo }`, is ignored.
4. **`Ctor instanceof Ctor`.** This is `true` for `Object` and `Function` (each one's prototype chain reaches its own `prototype`) and `false` for almost any other function. My reading is that it's a cheap filter, so that the string comparison in step 5 rarely runs. It also works across realms, because a foreign `Object` is an instance of itself in its own realm.
5. **Compare source text.** `funcToString.call(Ctor) == objectCtorString` compares against `"function Object() { [native code] }"`, captured once when the library loads. This is the step that accepts a plain object from another realm, where `Ctor === Object` would fail.

`getPrototype` is `overArg(Object.getPrototypeOf, Object)`, which boxes its argument first, because ES5's `Object.getPrototypeOf` threw on primitives.

**Edge cases.**

- `isPlainObject(Object.prototype)` → `true`: its tag is `Object` and its prototype is `null`.
- A class instance that fakes its tag as `"Object"` still fails at step 3 or 5. Two independent checks make spoofing harder.
- `isObject(Object("a"))` → `true`, but `isPlainObject(Object("a"))` → `false` (tag `String`).

**Out of scope.** `isFunction` (see 2.3). `merge` and `cloneDeep`, which use `isPlainObject` to decide what to walk into, are Chapter 8.

**Relation to the current code.** `isObject` has been in `src/.internal/` since 1.3, for `toNumber`, and `isIterateeCall` uses it too. This item moves it to `src/` unchanged and exports it, adds `isObjectLike` and `isPlainObject`, and replaces the inline object-like check in 2.1's `isSymbol` with `isObjectLike`.

### Design and Implementation

**Decisions.**

- **`isObject` moves as it is**, keeping its `value is object` type predicate. TypeScript's `object` type means "not a primitive", and that includes functions, so the predicate is exact.
- **`isObjectLike` and `isPlainObject` return `boolean`, not a type predicate.** A predicate makes two promises: in the `true` branch the value *is* the type, and in the `false` branch it *isn't*. TypeScript removes the type from a union in the `false` branch. With `isObjectLike(value): value is object`, a value typed `string | (() => void)` would narrow to `string` after `!isObjectLike(value)`, though a function lands there too. There's no TypeScript type for "an object but not a function", so `boolean` is the honest choice. `@types/lodash` makes the same choice for both.
- **`funcToString`, `hasOwnProperty` and `objectCtorString` are module constants**, computed once at load time, as in `lodash.js`.
- **`isSymbol` uses `isObjectLike`.** Same behavior, and it now reads like the original.

**Alternatives for `isPlainObject`.**

- **`Object.getPrototypeOf(v) === Object.prototype || … === null`.** Short and fast, but it fails for objects from another realm. That includes the iframe case and any test environment that runs code in a separate context.
- **Walk to the top of the prototype chain.** A common alternative (Redux's `isPlainObject` is one) loops `getPrototypeOf` up to the last object before `null`, and checks that the value's prototype is that one. It's realm-independent and simple. It doesn't check the tag or the constructor, and depending on how it's written it may reject `Object.create(null)`.
- **`v.constructor === Object`.** It reads the value's own `constructor`, which anyone can set, and it fails across realms and for `null` prototypes.
- **`toString.call(v) === "[object Object]"` alone.** It accepts every class instance.

Lodash's version costs more lines but is right in all of these cases. For a function `merge` relies on, that's worth it.

**Where we depart from the original.**

- `getTag` instead of `baseGetTag`: in our code they're the same function (see 2.1).
- `Object.getPrototypeOf` directly instead of `getPrototype`: we only call it after `isObjectLike`, so the value is never a primitive, and ES2015 accepts primitives anyway.

**Things to watch out for**

- **Forgetting `value != null` next to `typeof value == "object"`.**
- **Reading `value.constructor` instead of the prototype's own `constructor`.** Any object can have a property called `constructor`.
- **Comparing constructors with `===` or `instanceof` across realms.** jsdom, iframes and `vm` all produce objects whose constructors aren't yours.
- **Writing a type predicate that's only true in one direction.** If `false` doesn't prove "not this type", return `boolean`.

### Code

Move the file first:

```sh
git mv lodash/src/.internal/isObject.ts lodash/src/isObject.ts
```

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/isObject.ts</code> (moved from <code>src/.internal/</code>)</summary>

```ts
export function isObject(value: unknown): value is object {
  const type = typeof value;
  return value != null && (type == "object" || type == "function");
}
```

The content doesn't change; only the location does.

</details>

<details>
<summary><code>lodash/src/isObjectLike.ts</code> (new)</summary>

```ts
export function isObjectLike(value: unknown): boolean {
  return value != null && typeof value == "object";
}
```

</details>

<details>
<summary><code>lodash/src/isPlainObject.ts</code> (new)</summary>

```ts
import { getTag } from "./.internal/getTag";
import { isObjectLike } from "./isObjectLike";

const objectTag = "[object Object]";
const funcToString = Function.prototype.toString;
const hasOwnProperty = Object.prototype.hasOwnProperty;
const objectCtorString = funcToString.call(Object);

export function isPlainObject(value: unknown): boolean {
  if (!isObjectLike(value) || getTag(value) != objectTag) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === null) {
    return true;
  }
  const Ctor = hasOwnProperty.call(proto, "constructor") && proto.constructor;
  return (
    typeof Ctor == "function" &&
    Ctor instanceof Ctor &&
    funcToString.call(Ctor) == objectCtorString
  );
}
```

`Object.getPrototypeOf` returns `any`, so `proto.constructor` type-checks without a cast. `typeof Ctor == "function"` then narrows `Ctor` before it's used with `instanceof`.

</details>

<details>
<summary><code>lodash/src/isSymbol.ts</code> (changed)</summary>

```diff
@@ -1,10 +1,11 @@
   1  import { getTag } from "./.internal/getTag";
+  2  import { isObjectLike } from "./isObjectLike";
   3
   4  const symbolTag = "[object Symbol]";
   5
   6  export function isSymbol(value: unknown): value is symbol | Symbol {
   7    return (
   8      typeof value == "symbol" ||
-         (typeof value == "object" && value != null && getTag(value) == symbolTag)
+  9      (isObjectLike(value) && getTag(value) == symbolTag)
  10    );
  11  }
```

This is the original's exact shape: `typeof value == 'symbol' || (isObjectLike(value) && baseGetTag(value) == symbolTag)`.

</details>

<details>
<summary><code>lodash/src/toNumber.ts</code> (changed)</summary>

```diff
@@ -1,4 +1,4 @@
-     import { isObject } from "./.internal/isObject";
+  1  import { isObject } from "./isObject";
   2  import { isSymbol } from "./isSymbol";
   3
   4  const NAN = 0 / 0;
```

</details>

<details>
<summary><code>lodash/src/.internal/isIterateeCall.ts</code> (changed)</summary>

```diff
@@ -1,7 +1,7 @@
   1  import { eq } from "./eq";
   2  import { isArrayLike } from "./isArrayLike";
   3  import { isIndex } from "./isIndex";
-     import { isObject } from "./isObject";
+  4  import { isObject } from "../isObject";
   5
   6  /**
   7   * Check whether the arguments look like an iteratee call, e.g. `lists.map(chunk)`,
```

An internal file can import a public one; the rule from 1.2 only says internal files aren't exported from `src/index.ts`.

</details>

<details>
<summary><code>lodash/src/index.ts</code> (changed)</summary>

```diff
@@ -2,6 +2,9 @@
   2
   3  export { compact } from "./compact";
   4  export { chunk } from "./chunk";
+  5  export { isObject } from "./isObject";
+  6  export { isObjectLike } from "./isObjectLike";
+  7  export { isPlainObject } from "./isPlainObject";
   8  export { isSymbol } from "./isSymbol";
   9  export { slice } from "./slice";
  10  export { toFinite } from "./toFinite";
```

</details>

<details>
<summary><code>lodash/test/isObject.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { isObject } from "../src/index";

describe("isObject", () => {
  it("accepts objects, arrays, functions and boxed primitives", () => {
    expect(isObject({})).toBe(true);
    expect(isObject([1, 2, 3])).toBe(true);
    expect(isObject(() => {})).toBe(true);
    expect(isObject(Object("a"))).toBe(true);
  });

  it("rejects null and primitives", () => {
    expect(isObject(null)).toBe(false);
    expect(isObject(undefined)).toBe(false);
    expect(isObject("a")).toBe(false);
    expect(isObject(1)).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/isObjectLike.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { isObjectLike } from "../src/index";

describe("isObjectLike", () => {
  it("accepts non-null values whose typeof is 'object'", () => {
    expect(isObjectLike({})).toBe(true);
    expect(isObjectLike([1, 2, 3])).toBe(true);
  });

  it("rejects functions, null and primitives", () => {
    expect(isObjectLike(() => {})).toBe(false);
    expect(isObjectLike(null)).toBe(false);
    expect(isObjectLike("a")).toBe(false);
  });
});
```

The function case is the one difference from `isObject`.

</details>

<details>
<summary><code>lodash/test/isPlainObject.test.ts</code> (new)</summary>

```ts
// @ts-expect-error -- the project has no @types/node; Vitest runs in Node.
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { isPlainObject } from "../src/index";

describe("isPlainObject", () => {
  it("accepts objects created by Object or with a null prototype", () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject({ x: 0, y: 0 })).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
    expect(isPlainObject(Object.create(Object.prototype))).toBe(true);
  });

  it("rejects class instances and objects with another prototype", () => {
    class Foo {
      a = 1;
    }
    expect(isPlainObject(new Foo())).toBe(false);
    expect(isPlainObject(Object.create({}))).toBe(false);
  });

  it("rejects arrays, built-ins and primitives", () => {
    expect(isPlainObject([1, 2, 3])).toBe(false);
    expect(isPlainObject(new Date())).toBe(false);
    expect(isPlainObject(Math)).toBe(false);
    expect(isPlainObject(null)).toBe(false);
    expect(isPlainObject("a")).toBe(false);
  });

  it("looks past a fake Symbol.toStringTag", () => {
    expect(isPlainObject({ [Symbol.toStringTag]: "Array" })).toBe(true);
  });

  it("accepts a plain object from another realm", () => {
    const foreign = runInNewContext("({ a: 1 })");
    expect(Object.getPrototypeOf(foreign).constructor === Object).toBe(false);
    expect(isPlainObject(foreign)).toBe(true);
  });
});
```

`runInNewContext` evaluates code in a fresh V8 context, which is a separate realm with its own `Object`. The first assertion in that test proves the object really is foreign. The project doesn't install `@types/node`, so TypeScript can't find `node:vm`. `@ts-expect-error` silences exactly that one error, and it would itself become an error if the types were installed later, so it can't go stale unnoticed.

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  13 passed (13)` and `Tests  56 passed (56)`; typecheck exits with code 0.

### What Learnt

- `isObject` means "not a primitive" (functions included), `isObjectLike` means "`typeof` is `"object"` and not `null`" (functions excluded), and `isPlainObject` means "made by `Object` or with a `null` prototype". They answer different questions, so they aren't interchangeable.
- `typeof null === "object"` is a permanent historical bug. Every `typeof value == "object"` check needs `value != null` beside it.
- `isPlainObject` combines a tag check with a prototype check. It trusts only a `constructor` the prototype owns, and compares that constructor's source text with `Object`'s, so it works across realms where `===` and `instanceof` fail.
- Values from another realm (iframe, worker, `vm`, some test environments) have their own built-in constructors and prototypes. `Function.prototype.toString` gives the same text for the same native function in every realm.
- A TypeScript type predicate promises something in both branches. If a `false` result doesn't prove "not this type", return `boolean`, as `isObjectLike` and `isPlainObject` do.
- Cheap checks go first: `isObjectLike` before `getTag`, `instanceof` before building a string. Most values are rejected before the expensive step runs.

## 2.3 `isArrayLike`, `isLength`, `isArguments`, `isTypedArray`

### Goal and Requirements

As a Lodash user, I want to know whether a value can be read like a list (`isArrayLike`), whether a number is a usable length (`isLength`), and whether a value is an `arguments` object or a typed array. Then collection functions pick the right path, and `isEmpty` knows which values to count.

Acceptance checks:

1. `isLength(0)`, `isLength(3)`, `isLength(Number.MAX_SAFE_INTEGER)` → `true`; `isLength(Number.MIN_VALUE)`, `isLength(-1)`, `isLength(Infinity)`, `isLength(2 ** 53)`, `isLength("3")` → `false`.
2. `isArrayLike([1, 2, 3])`, `isArrayLike("abc")`, `isArrayLike(arguments)`, `isArrayLike({ length: 0 })` → `true`; `isArrayLike((a, b) => a + b)`, `isArrayLike({ length: -1 })`, `isArrayLike({ length: "3" })`, `isArrayLike(null)` → `false`.
3. `isArguments(arguments)` → `true`; `isArguments([1, 2, 3])`, `isArguments({ length: 0 })`, `isArguments({ length: 0, [Symbol.toStringTag]: "Arguments" })` → `false`.
4. `isTypedArray(new Uint8Array(2))`, `isTypedArray(new Float64Array(2))`, `isTypedArray(new BigInt64Array(2))` → `true`; `isTypedArray([])`, `isTypedArray(new ArrayBuffer(8))`, `isTypedArray(new DataView(new ArrayBuffer(8)))`, `isTypedArray({ length: 0, [Symbol.toStringTag]: "Uint8Array" })` → `false`.

### Analysis

**What these mean to a user.** `isArrayLike` is the switch between the two paths of every collection function in Chapter 3. An array-like value is walked by index, and anything else is walked by its keys:

```js
_.forEach("ab", f);          // f("a", 0), f("b", 1): a string is array-like
_.forEach({ a: 1 }, f);      // f(1, "a"): walked by key
_.size({ length: 2 });       // 2: it looks like a list, so its length counts
```

`isLength` defines what "a valid length" means for that switch. `isArguments` and `isTypedArray` pick out two special array-likes. `arguments` isn't an array, but Lodash treats it as one in `isEmpty`, `merge` and `keys`. Typed arrays hold their elements in a binary buffer, which matters for `keys` (Chapter 3) and `cloneDeep` (Chapter 8).

**What counts as a length.** The spec's `ToLength` clamps a value to an integer from `0` to `2 ** 53 - 1` (`Number.MAX_SAFE_INTEGER`). That's the largest integer a double can hold exactly: above it, `2 ** 53 === 2 ** 53 + 1` is `true`. Real arrays stop at `2 ** 32 - 1`, but array-likes in general, and the spec's own `LengthOfArrayLike`, go up to the safe limit. `isLength` checks that range without converting anything: `"3"` isn't a length. That's the general split in Lodash: `to*` functions convert (Chapter 1), and `is*` functions only look.

**Functions have a `length` too.** A function's `length` is its number of declared parameters:

```js
((a, b) => a + b).length;   // 2
```

So `{ length: 2 }` and `(a, b) => a + b` look the same to `isLength(value.length)`, and `isArrayLike` has to exclude functions on purpose.

**`arguments`.** Every non-arrow function gets an `arguments` object: array-like (indices and a `length`), but not an array, with the tag `"[object Arguments]"` from its internal slot. Arrow functions have no `arguments` of their own; inside one, `arguments` means the enclosing function's.

**Typed arrays.** `Uint8Array`, `Float64Array` and the rest are fixed-length views of an `ArrayBuffer`. There are eleven of them as of ES2024, and ES2025 adds `Float16Array`. They all inherit from one hidden constructor, `%TypedArray%`, whose prototype defines `length`, `buffer` and `Symbol.toStringTag` as getters. The tag getter returns the real type name for a real typed array and `undefined` for anything else. `DataView` is also a view of a buffer, but it has no `length` and no indices, so it isn't a typed array.

**How the original implements them.** In `lodash.js`:

```js
function isLength(value) {
  return typeof value == 'number' &&
    value > -1 && value % 1 == 0 && value <= MAX_SAFE_INTEGER;
}

function isArrayLike(value) {
  return value != null && isLength(value.length) && !isFunction(value);
}

function isFunction(value) {
  if (!isObject(value)) {
    return false;
  }
  // The use of `Object#toString` avoids issues with the `typeof` operator
  // in Safari 9 which returns 'object' for typed arrays and other constructors.
  var tag = baseGetTag(value);
  return tag == funcTag || tag == genTag || tag == asyncTag || tag == proxyTag;
}
```

`isLength` is the range check: `value % 1 == 0` rejects fractions, `NaN` and `±Infinity` (both `Infinity % 1` and `NaN % 1` are `NaN`). `isArrayLike` is "not nullish, has a valid length, isn't a function".

Chapter 1 promised to explain `isFunction`. Lodash avoids `typeof` here because, as the source comment says, Safari 9 returned `"object"` from `typeof` for some constructors, typed array constructors among them. With a `typeof` check, `isArrayLike(Uint8Array)` would have been `true` in Safari 9, since `Uint8Array.length` is `3`. Asking for the tag works around that: functions get the `Function` builtinTag, and generator and async functions get theirs from `Symbol.toStringTag`. Modern engines answer `typeof` correctly for every callable, so our `typeof value != "function"` is enough. It's also cheaper.

`isArguments`:

```js
function baseIsArguments(value) {
  return isObjectLike(value) && baseGetTag(value) == argsTag;
}

var isArguments = baseIsArguments(function() { return arguments; }()) ? baseIsArguments : function(value) {
  return isObjectLike(value) && hasOwnProperty.call(value, 'callee') &&
    !propertyIsEnumerable.call(value, 'callee');
};
```

The first function is the real check. The second line is *feature detection at load time*. It calls `baseIsArguments` once on a real `arguments` object, and if the engine doesn't tag it `Arguments`, it switches to a fallback for those older engines: an `arguments` object has an own, non-enumerable `callee` property. The decision is made once, so the check doesn't cost anything on each call. `lodash.js` uses this pattern often; 2.1's `getTag` fallback is another example.

`isTypedArray`:

```js
var typedArrayTags = {};
typedArrayTags[float32Tag] = typedArrayTags[float64Tag] =
typedArrayTags[int8Tag] = typedArrayTags[int16Tag] =
typedArrayTags[int32Tag] = typedArrayTags[uint8Tag] =
typedArrayTags[uint8ClampedTag] = typedArrayTags[uint16Tag] =
typedArrayTags[uint32Tag] = true;
typedArrayTags[argsTag] = typedArrayTags[arrayTag] = /* ...every other tag... */ = false;

function baseIsTypedArray(value) {
  return isObjectLike(value) &&
    isLength(value.length) && !!typedArrayTags[baseGetTag(value)];
}

var nodeIsTypedArray = nodeUtil && nodeUtil.isTypedArray;
var isTypedArray = nodeIsTypedArray ? baseUnary(nodeIsTypedArray) : baseIsTypedArray;
```

- `typedArrayTags` is a lookup table from tag to `true`/`false`, because ES5 had no `Set`. Lodash uses the same object for other checks, so it lists the other tags as `false` as well.
- `isLength(value.length)` comes before `baseGetTag`. My reading is that this is the cheap-first rule again: most objects have no valid `length`, so `getTag`, which may write to the object, rarely runs.
- In Node, Lodash uses `util.types.isTypedArray`, a native brand check that reads the internal slot. `baseUnary` wraps it so it receives exactly one argument, the same concern as 1.4's guard.
- The table has nine entries and no `BigInt64Array` or `BigUint64Array`, which postdate it. So `_.isTypedArray(new BigInt64Array(1))` is `true` in Node (the brand check knows them) and `false` in a browser (the table doesn't). Running Lodash 4.17.21 in Node confirms the `true`.

**Edge cases.**

- `{ length: 3 }` is array-like even though it has no elements. `isArrayLike` checks the shape, not the contents.
- A string is array-like but not object-like. Lodash also has `isArrayLikeObject` for "array-like, and not a primitive".
- `isTypedArray(Object.create(Uint8Array.prototype))` throws a `TypeError`. Reading `.length` runs `%TypedArray%.prototype`'s `length` getter, which refuses any receiver that isn't a real typed array. `baseIsTypedArray` reads `value.length` the same way, so the original has the same edge outside Node.
- A Node `Buffer` is a subclass of `Uint8Array`, so its tag is `"[object Uint8Array]"` and `isTypedArray(buffer)` is `true`.

**Out of scope.** `isFunction`, `isArrayLikeObject` and `isBuffer` aren't on the roadmap. `arrayLikeKeys`, which uses `isArguments` and `isTypedArray` to choose keys, is Chapter 3.

**Relation to the current code.** `isLength` and `isArrayLike` were added to `src/.internal/` in 1.4, for `isIterateeCall`. This item moves them to `src/` and exports them, changes `isLength`'s return type, and adds `isArguments` and `isTypedArray`.

### Design and Implementation

**Decisions.**

- **`isLength` returns `boolean` instead of `value is number`.** By the two-way rule from 2.2, a `false` from `isLength` doesn't mean "not a number": `-1` is a number. With the predicate, a value typed `number | string` would narrow to `string` after `!isLength(value)`.
- **`isArrayLike` keeps `value is ArrayLike<unknown>`.** `isIterateeCall` and `isEmpty` need the narrowing to read `.length`. Its `false` branch is close enough in practice: a function, or an object with a broken `length`, isn't a usable `ArrayLike`.
- **`isArguments` returns `value is IArguments`,** TypeScript's built-in type for `arguments` objects.
- **`isTypedArray` uses a `Set` of the twelve typed-array tags**, including `BigInt64Array`, `BigUint64Array` and `Float16Array`. A `Set` says "membership" more directly than an object of `true`s, and it has no inherited keys to worry about. Listing the BigInt arrays makes the function agree with Node's brand check everywhere.
- **No Node fast path.** Using `util.types` would mean importing `node:util`, which ties the module to Node and breaks browser bundles. `lodash.js` could detect it at runtime because it's one script that probes `module.require`; an ES module can't do that cleanly. The tag check gives the same answers for every value except the throwing edge case above.
- **`isArrayLike` keeps Chapter 1's `typeof value != "function"`.** The `isFunction` workaround was for Safari 9.

**Alternatives.**

- **`ArrayBuffer.isView(v) && getTag(v) != "[object DataView]"` for `isTypedArray`.** `ArrayBuffer.isView` reads the internal slot, so it can't be fooled, works across realms and doesn't throw on `Object.create(Uint8Array.prototype)`. In modern code it's arguably the better check. Lodash 4 supported ES5 engines, where `ArrayBuffer` may not exist; that's my inference for why it uses the tag. We follow the tag approach to keep one mechanism through the chapter, and mention this as the modern option.
- **Check `callee` for `arguments`.** That's the original's fallback, and it's weaker: in strict-mode functions, reading `callee` throws, and any object can define a non-enumerable `callee`.

**Where we depart from the original.**

- `typeof value != "function"` instead of `!isFunction(value)`, and it's checked before the length (cheaper, same result).
- No `isArguments` fallback and no Node path for `isTypedArray`.
- The typed-array table includes the three newer types, as a `Set`.
- `isTypedArray` casts `(value as ArrayLike<unknown>).length`, because `isObjectLike` returns `boolean` and doesn't narrow.

**Things to watch out for**

- **Functions have a `length`.** Any check for "has a numeric `length`" must exclude functions.
- **`arguments` in an arrow function** is the outer function's `arguments`, not the arrow's own.
- **Reading a property can throw.** Getters on built-in prototypes (`%TypedArray%.prototype.length`, `Map.prototype.size`) throw for receivers of the wrong type.
- **Hand-written tag tables go stale.** Lodash's table predates BigInt arrays, and nobody noticed in Node because the Node path hid it.

### Code

Move the files first:

```sh
git mv lodash/src/.internal/isLength.ts lodash/src/isLength.ts
git mv lodash/src/.internal/isArrayLike.ts lodash/src/isArrayLike.ts
```

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/isLength.ts</code> (moved from <code>src/.internal/</code>, changed)</summary>

```diff
@@ -1,6 +1,6 @@
   1  const MAX_SAFE_INTEGER = 9007199254740991;
   2
-     export function isLength(value: unknown): value is number {
+  3  export function isLength(value: unknown): boolean {
   4    return (
   5      typeof value == "number" &&
   6      value > -1 &&
```

Only the return type changes. Nothing relied on the narrowing: `isArrayLike` passes `value.length` in and only uses the `boolean`.

</details>

<details>
<summary><code>lodash/src/isArrayLike.ts</code> (moved from <code>src/.internal/</code>)</summary>

```ts
import { isLength } from "./isLength";

export function isArrayLike(value: unknown): value is ArrayLike<unknown> {
  return (
    value != null &&
    typeof value != "function" &&
    isLength((value as ArrayLike<unknown>).length)
  );
}
```

The content doesn't change. `./isLength` still resolves, because both files moved together.

</details>

<details>
<summary><code>lodash/src/isArguments.ts</code> (new)</summary>

```ts
import { getTag } from "./.internal/getTag";
import { isObjectLike } from "./isObjectLike";

const argsTag = "[object Arguments]";

export function isArguments(value: unknown): value is IArguments {
  return isObjectLike(value) && getTag(value) == argsTag;
}
```

This is `baseIsArguments` from the original, without the load-time fallback.

</details>

<details>
<summary><code>lodash/src/isTypedArray.ts</code> (new)</summary>

```ts
import { getTag } from "./.internal/getTag";
import { isLength } from "./isLength";
import { isObjectLike } from "./isObjectLike";

const typedArrayTags = new Set([
  "[object BigInt64Array]",
  "[object BigUint64Array]",
  "[object Float16Array]",
  "[object Float32Array]",
  "[object Float64Array]",
  "[object Int8Array]",
  "[object Int16Array]",
  "[object Int32Array]",
  "[object Uint8Array]",
  "[object Uint8ClampedArray]",
  "[object Uint16Array]",
  "[object Uint32Array]",
]);

export function isTypedArray(value: unknown): boolean {
  return (
    isObjectLike(value) &&
    isLength((value as ArrayLike<unknown>).length) &&
    typedArrayTags.has(getTag(value))
  );
}
```

`Float16Array` only exists in engines with ES2025 support. Listing its tag costs nothing elsewhere: no value will ever have it.

</details>

<details>
<summary><code>lodash/src/.internal/isIterateeCall.ts</code> (changed)</summary>

```diff
@@ -1,5 +1,5 @@
   1  import { eq } from "./eq";
-     import { isArrayLike } from "./isArrayLike";
+  2  import { isArrayLike } from "../isArrayLike";
   3  import { isIndex } from "./isIndex";
   4  import { isObject } from "../isObject";
   5
```

</details>

<details>
<summary><code>lodash/src/index.ts</code> (changed)</summary>

```diff
@@ -2,10 +2,14 @@
   2
   3  export { compact } from "./compact";
   4  export { chunk } from "./chunk";
+  5  export { isArguments } from "./isArguments";
+  6  export { isArrayLike } from "./isArrayLike";
+  7  export { isLength } from "./isLength";
   8  export { isObject } from "./isObject";
   9  export { isObjectLike } from "./isObjectLike";
  10  export { isPlainObject } from "./isPlainObject";
  11  export { isSymbol } from "./isSymbol";
+ 12  export { isTypedArray } from "./isTypedArray";
  13  export { slice } from "./slice";
  14  export { toFinite } from "./toFinite";
  15  export { toInteger } from "./toInteger";
```

</details>

<details>
<summary><code>lodash/test/isLength.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { isLength } from "../src/index";

describe("isLength", () => {
  it("accepts integers from 0 to MAX_SAFE_INTEGER", () => {
    expect(isLength(0)).toBe(true);
    expect(isLength(3)).toBe(true);
    expect(isLength(Number.MAX_SAFE_INTEGER)).toBe(true);
  });

  it("rejects fractions, negatives, infinities and unsafe integers", () => {
    expect(isLength(Number.MIN_VALUE)).toBe(false);
    expect(isLength(-1)).toBe(false);
    expect(isLength(Infinity)).toBe(false);
    expect(isLength(2 ** 53)).toBe(false);
  });

  it("doesn't convert: a numeric string isn't a length", () => {
    expect(isLength("3")).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/isArrayLike.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { isArrayLike } from "../src/index";

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("isArrayLike", () => {
  it("accepts arrays, strings, arguments and objects with a valid length", () => {
    expect(isArrayLike([1, 2, 3])).toBe(true);
    expect(isArrayLike("abc")).toBe(true);
    expect(isArrayLike(toArgs())).toBe(true);
    expect(isArrayLike({ length: 0 })).toBe(true);
  });

  it("rejects functions, even though they have a length", () => {
    expect(isArrayLike((a: number, b: number) => a + b)).toBe(false);
  });

  it("rejects an invalid length and null", () => {
    expect(isArrayLike({ length: -1 })).toBe(false);
    expect(isArrayLike({ length: "3" })).toBe(false);
    expect(isArrayLike(null)).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/isArguments.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { isArguments } from "../src/index";

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("isArguments", () => {
  it("accepts an arguments object", () => {
    expect(isArguments(toArgs(1, 2))).toBe(true);
  });

  it("rejects arrays and other array-likes", () => {
    expect(isArguments([1, 2, 3])).toBe(false);
    expect(isArguments({ length: 0 })).toBe(false);
  });

  it("can't be fooled by Symbol.toStringTag", () => {
    const fake = { length: 0, [Symbol.toStringTag]: "Arguments" };
    expect(isArguments(fake)).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/isTypedArray.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { isTypedArray } from "../src/index";

describe("isTypedArray", () => {
  it("accepts every kind of typed array", () => {
    expect(isTypedArray(new Uint8Array(2))).toBe(true);
    expect(isTypedArray(new Float64Array(2))).toBe(true);
    expect(isTypedArray(new BigInt64Array(2))).toBe(true);
  });

  it("rejects arrays, buffers and views that aren't typed arrays", () => {
    expect(isTypedArray([])).toBe(false);
    expect(isTypedArray(new ArrayBuffer(8))).toBe(false);
    expect(isTypedArray(new DataView(new ArrayBuffer(8)))).toBe(false);
  });

  it("can't be fooled by Symbol.toStringTag", () => {
    const fake = { length: 0, [Symbol.toStringTag]: "Uint8Array" };
    expect(isTypedArray(fake)).toBe(false);
  });
});
```

The `BigInt64Array` case is the one where browser Lodash 4.17.21 says `false`.

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  17 passed (17)` and `Tests  68 passed (68)`; typecheck exits with code 0.

### What Learnt

- A valid array-like length is an integer from `0` to `Number.MAX_SAFE_INTEGER` (`2 ** 53 - 1`), the range of the spec's `ToLength`. `isLength` checks it without converting, because `is*` functions look and `to*` functions convert.
- Functions have a `length` (their parameter count), so `isArrayLike` has to exclude them explicitly.
- `arguments` and typed arrays are recognized by their tag. The tag comes from an internal slot (`Arguments`) or a built-in getter that returns `undefined` for impostors (`%TypedArray%.prototype[Symbol.toStringTag]`), so with 2.1's unmasking it can't be faked by a plain object.
- Lodash picks workarounds once, at load time, by probing the engine (`isArguments`'s `callee` fallback, `getTag`'s IE 11 fallback, Node's `util.types`). Each call then runs only the chosen version.
- A hand-written list of types goes stale. Lodash's typed-array table predates BigInt arrays, so `isTypedArray(new BigInt64Array(1))` gives a different answer in Node and in the browser.
- Reading a property can throw: getters on built-in prototypes, such as `%TypedArray%.prototype.length`, reject receivers of the wrong type.

## 2.4 `isEmpty`, `isNil`

### Goal and Requirements

As a Lodash user, I want `isNil` to tell me a value is missing, and `isEmpty` to tell me whether a value holds anything (characters, elements, entries or own keys), so that one call answers "is there anything here?" for any kind of value.

Acceptance checks:

1. `isNil(null)`, `isNil(undefined)` → `true`; `isNil(NaN)`, `isNil(0)`, `isNil("")`, `isNil(false)` → `false`.
2. `isEmpty(null)`, `isEmpty(undefined)`, `isEmpty(true)`, `isEmpty(1)`, `isEmpty(NaN)` → `true`.
3. `isEmpty("")`, `isEmpty([])`, `isEmpty(new Uint8Array(0))` and `isEmpty` of an empty `arguments` → `true`; `isEmpty("a")`, `isEmpty([1])` and `isEmpty` of `arguments` with one argument → `false`.
4. `isEmpty({ length: 0, splice: Array.prototype.splice })` → `true` (a jQuery-like collection); `isEmpty({ length: 0 })` → `false` (an object with one key).
5. `isEmpty({})`, `isEmpty(Object.create({ a: 1 }))` → `true`; `isEmpty({ a: 1 })` → `false`.
6. `isEmpty(new Map())`, `isEmpty(new Set())` → `true`; with one entry each → `false`.
7. With `function Foo() {}` and `Foo.prototype = { constructor: Foo }`, `isEmpty(Foo.prototype)` → `true`; after adding a method to it → `false`.

### Analysis

**What these mean to a user.** `isEmpty` asks "does it contain anything?", not "is it falsey?":

```js
_.isEmpty([]);            // true
_.isEmpty({});            // true
_.isEmpty(new Map());     // true
_.isEmpty("");            // true
_.isEmpty(0);             // true: a number isn't a collection, so it holds nothing
_.isEmpty("0");           // false: one character
```

The docs spell out the rules: "Objects are considered empty if they have no own enumerable string keyed properties. Array-like values such as `arguments` objects, arrays, buffers, strings, or jQuery-like collections are considered empty if they have a `length` of `0`. Similarly, maps and sets are considered empty if they have a `size` of `0`."

`isNil` is `value == null`. A function for one operator earns its place as an iteratee, `_.reject(values, _.isNil)`, and in codebases whose lint rules forbid `==`.

**`== null`.** Loose equality with `null` is `true` for exactly `null` and `undefined`, and `false` for `0`, `""`, `NaN` and `false`. (The one exception is the browser's legacy `document.all`, which the spec makes `== null` on purpose.) It's the one place where `==` is the clearer choice.

**Own, inherited, enumerable.** `for...in` visits enumerable string keys, own *and* inherited, so own keys need a `hasOwnProperty` check. `Object.keys` returns own enumerable string keys only. Neither one sees symbol keys or non-enumerable properties:

```js
const o = Object.create({ inherited: 1 });
Object.defineProperty(o, "hidden", { value: 1 });  // non-enumerable
o[Symbol("s")] = 1;
Object.keys(o);    // []: so isEmpty(o) is true
```

**How the original implements it.** `isEmpty` and `isPrototype` in `lodash.js`:

```js
function isEmpty(value) {
  if (value == null) {
    return true;
  }
  if (isArrayLike(value) &&
      (isArray(value) || typeof value == 'string' || typeof value.splice == 'function' ||
        isBuffer(value) || isTypedArray(value) || isArguments(value))) {
    return !value.length;
  }
  var tag = getTag(value);
  if (tag == mapTag || tag == setTag) {
    return !value.size;
  }
  if (isPrototype(value)) {
    return !baseKeys(value).length;
  }
  for (var key in value) {
    if (hasOwnProperty.call(value, key)) {
      return false;
    }
  }
  return true;
}

function isPrototype(value) {
  var Ctor = value && value.constructor,
      proto = (typeof Ctor == 'function' && Ctor.prototype) || objectProto;

  return value === proto;
}
```

Walk through `isEmpty`:

1. **`null` and `undefined` are empty.**
2. **Known list types use `length`.** Not every array-like: only arrays, strings, values with a `splice` method, buffers, typed arrays and `arguments`. `splice` is how Lodash recognizes jQuery-like collections. jQuery objects carry a `splice` method; my reading is that it's there so browser consoles display them as arrays. Why not trust every `length`? Because `{ length: 0, name: "x" }` is a record that happens to have a field called `length`, and it isn't empty. So `isEmpty({ length: 0 })` is `false`.
3. **Maps and sets use `size`.** It calls `getTag`, not `baseGetTag`, because the IE 11 fallback is what recognizes a `Map` there. A `WeakMap` or `WeakSet` has no `size` and no enumerable keys, so it's always "empty". Its contents can't be listed at all.
4. **Prototype objects skip `constructor`.** `isPrototype` asks "is this value its own constructor's `prototype`?" Default prototypes have a non-enumerable `constructor`, but code like `Foo.prototype = { constructor: Foo }` makes it enumerable. `baseKeys` (Chapter 3) leaves `constructor` out for prototypes, so a prototype with nothing but its `constructor` counts as empty. The `|| objectProto` fallback gives values with no usable constructor something to compare with; for such values the answer is `false`.
5. **Everything else: own enumerable keys, with an early exit.** The `for...in` loop returns at the first own key, without building an array of keys. My reading is that this is a deliberate choice over `!Object.keys(value).length` for large objects. Primitives that get this far, such as `true` and `1`, have no keys, so they're empty.

**Edge cases.** Symbol keys and non-enumerable properties don't count. `"  "` (two spaces) isn't empty. A function is empty unless it has own enumerable properties. A `Buffer` is a `Uint8Array`, so `isTypedArray` covers it.

**Out of scope.** `keys`, `baseKeys` and `arrayLikeKeys` are Chapter 3. Until then, `isEmpty`'s prototype branch uses `Object.keys` directly.

**Relation to the current code.** `isEmpty` combines this chapter's earlier items: `getTag` (2.1), and `isArrayLike`, `isTypedArray` and `isArguments` (2.3). `isPrototype` is new and internal; Chapter 3's `keys` reuses it.

### Design and Implementation

**Decisions.**

- **`isNil` returns `value is null | undefined`.** This predicate holds in both directions: `true` means exactly `null` or `undefined`, `false` means neither. TypeScript narrows correctly after `if (!isNil(x))`.
- **`isEmpty` returns `boolean`.**
- **`isPrototype` goes in `src/.internal/`.** It's private in Lodash.
- **No `isBuffer`.** Node's `Buffer` subclasses `Uint8Array`, so `isTypedArray` already accepts it. Lodash checks it separately because old Node versions had a `Buffer` that wasn't a typed array (inference).
- **The prototype branch uses `Object.keys(value).some((key) => key != "constructor")`.** It's the same rule as `baseKeys`, written inline until Chapter 3 builds `baseKeys`.

**Alternatives.**

- **`Object.keys(value).length === 0`.** It's the one-liner many codebases use. It always calls a `Map` or `Set` empty, calls `{ length: 0, splice }` non-empty, builds an array just to count it, and doesn't skip a prototype's `constructor`. For plain objects it gives the same answer.
- **Trust `length` on every array-like.** Simpler, but it calls `{ length: 0, name: "x" }` empty. Lodash chose an explicit list of types instead.

**Where we depart from the original.**

- No `isBuffer` (see above).
- `Object.keys` with a filter instead of `baseKeys`.
- Casts where TypeScript can't follow the logic: `(value as { splice?: unknown }).splice`, `(value as Map<unknown, unknown> | Set<unknown>).size`, and `value as object` for `for...in`, which TypeScript only allows on object types.

**Things to watch out for**

- **`isEmpty` isn't a falsey check.** `isEmpty(0)` and `isEmpty(true)` are `true`; `isEmpty("0")` is `false`. To test "missing", use `isNil`.
- **`!value` isn't `isNil(value)`.** `!value` also rejects `0`, `""`, `NaN` and `false`, which are often real values.
- **Symbol keys and non-enumerable properties are invisible to `isEmpty`.**
- **`WeakMap` and `WeakSet` are always "empty".**

### Code

Files (click to expand for the code and notes):

<details>
<summary><code>lodash/src/isNil.ts</code> (new)</summary>

```ts
export function isNil(value: unknown): value is null | undefined {
  return value == null;
}
```

</details>

<details>
<summary><code>lodash/src/.internal/isPrototype.ts</code> (new)</summary>

```ts
const objectProto = Object.prototype;

export function isPrototype(value: unknown): boolean {
  const Ctor = value && (value as { constructor?: unknown }).constructor;
  const proto = (typeof Ctor == "function" && Ctor.prototype) || objectProto;

  return value === proto;
}
```

`value &&` skips the property read for falsey primitives. After `typeof Ctor == "function"`, TypeScript knows `Ctor` is a `Function`, whose `prototype` is typed `any`.

</details>

<details>
<summary><code>lodash/src/isEmpty.ts</code> (new)</summary>

```ts
import { getTag } from "./.internal/getTag";
import { isPrototype } from "./.internal/isPrototype";
import { isArguments } from "./isArguments";
import { isArrayLike } from "./isArrayLike";
import { isTypedArray } from "./isTypedArray";

const mapTag = "[object Map]";
const setTag = "[object Set]";
const hasOwnProperty = Object.prototype.hasOwnProperty;

export function isEmpty(value: unknown): boolean {
  if (value == null) {
    return true;
  }
  if (
    isArrayLike(value) &&
    (Array.isArray(value) ||
      typeof value == "string" ||
      typeof (value as { splice?: unknown }).splice == "function" ||
      isTypedArray(value) ||
      isArguments(value))
  ) {
    return !value.length;
  }
  const tag = getTag(value);
  if (tag == mapTag || tag == setTag) {
    return !(value as Map<unknown, unknown> | Set<unknown>).size;
  }
  if (isPrototype(value)) {
    return !Object.keys(value).some((key) => key != "constructor");
  }
  for (const key in value as object) {
    if (hasOwnProperty.call(value, key)) {
      return false;
    }
  }
  return true;
}
```

`isArrayLike`'s type predicate is why `value.length` compiles in the first branch. After `value == null` returns, TypeScript narrows `unknown` to `{}`, which `Object.keys` accepts. The branches run in the original's order, so the cheap checks come first.

</details>

<details>
<summary><code>lodash/src/index.ts</code> (changed)</summary>

```diff
@@ -4,7 +4,9 @@
   4  export { chunk } from "./chunk";
   5  export { isArguments } from "./isArguments";
   6  export { isArrayLike } from "./isArrayLike";
+  7  export { isEmpty } from "./isEmpty";
   8  export { isLength } from "./isLength";
+  9  export { isNil } from "./isNil";
  10  export { isObject } from "./isObject";
  11  export { isObjectLike } from "./isObjectLike";
  12  export { isPlainObject } from "./isPlainObject";
```

</details>

<details>
<summary><code>lodash/test/isNil.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { isNil } from "../src/index";

describe("isNil", () => {
  it("accepts null and undefined", () => {
    expect(isNil(null)).toBe(true);
    expect(isNil(undefined)).toBe(true);
  });

  it("rejects the other falsey values", () => {
    expect(isNil(NaN)).toBe(false);
    expect(isNil(0)).toBe(false);
    expect(isNil("")).toBe(false);
    expect(isNil(false)).toBe(false);
  });
});
```

</details>

<details>
<summary><code>lodash/test/isEmpty.test.ts</code> (new)</summary>

```ts
import { describe, expect, it } from "vitest";
import { isEmpty } from "../src/index";

function toArgs(..._values: unknown[]): IArguments {
  return arguments;
}

describe("isEmpty", () => {
  it("treats null, undefined and other primitives as empty", () => {
    expect(isEmpty(null)).toBe(true);
    expect(isEmpty(undefined)).toBe(true);
    expect(isEmpty(true)).toBe(true);
    expect(isEmpty(1)).toBe(true);
    expect(isEmpty(NaN)).toBe(true);
  });

  it("checks the length of strings, arrays, typed arrays and arguments", () => {
    expect(isEmpty("")).toBe(true);
    expect(isEmpty("a")).toBe(false);
    expect(isEmpty([])).toBe(true);
    expect(isEmpty([1])).toBe(false);
    expect(isEmpty(new Uint8Array(0))).toBe(true);
    expect(isEmpty(toArgs())).toBe(true);
    expect(isEmpty(toArgs(1))).toBe(false);
  });

  it("checks the length of jQuery-like collections", () => {
    expect(isEmpty({ length: 0, splice: Array.prototype.splice })).toBe(true);
  });

  it("checks the own enumerable keys of other objects", () => {
    expect(isEmpty({})).toBe(true);
    expect(isEmpty({ a: 1 })).toBe(false);
    expect(isEmpty(Object.create({ a: 1 }))).toBe(true);
    expect(isEmpty({ length: 0 })).toBe(false);
  });

  it("checks the size of maps and sets", () => {
    expect(isEmpty(new Map())).toBe(true);
    expect(isEmpty(new Map([["a", 1]]))).toBe(false);
    expect(isEmpty(new Set())).toBe(true);
    expect(isEmpty(new Set([1]))).toBe(false);
  });

  it("ignores constructor on a prototype object", () => {
    function Foo() {}
    Foo.prototype = { constructor: Foo };
    expect(isEmpty(Foo.prototype)).toBe(true);
    Foo.prototype.greet = () => "hi";
    expect(isEmpty(Foo.prototype)).toBe(false);
  });
});
```

The last test fails without the `isPrototype` branch, because `{ constructor: Foo }` has an own enumerable key. Every case here gives the same result with Lodash 4.17.21.

</details>

Run it:

```sh
npm test
npm run typecheck
```

Expected: `Test Files  19 passed (19)` and `Tests  76 passed (76)`; typecheck exits with code 0.

### What Learnt

- `isEmpty` asks "does it contain anything?", not "is it falsey?". Numbers and booleans are always empty, `"0"` isn't, maps and sets use `size`, and other objects use their own enumerable string keys.
- `isEmpty` trusts `length` only for known list types (arrays, strings, typed arrays, `arguments`, values with `splice`), because an ordinary object can have a field called `length`.
- `value == null` is true for exactly `null` and `undefined`. It's the one comparison where loose equality says what you mean, and `isNil` wraps it for use as an iteratee.
- `for...in` visits inherited enumerable keys, so own-key checks need `hasOwnProperty`. Neither `for...in` nor `Object.keys` sees symbol keys or non-enumerable properties.
- Returning from `for...in` at the first own key answers "is there any key?" without building an array of keys.
- `isPrototype(value)` (`value === value.constructor.prototype`) lets Lodash treat prototype objects specially, ignoring an enumerable `constructor` that `Foo.prototype = { constructor: Foo }` creates.
