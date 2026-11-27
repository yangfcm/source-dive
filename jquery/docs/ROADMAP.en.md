# jQuery learning and build roadmap

Rebuild jQuery's core from scratch to understand how it works inside and why it is designed the way it is.

- **Language**: TypeScript. `any` is allowed at the dynamic boundaries; each module adds its types through interface declaration merging.
- **Reference source**: `src/` in the official jQuery 4.x repository (ES modules).
- **Tests**: Vitest + jsdom.
- **Order**: by dependency. Each chapter only uses what earlier chapters built.
- **How we work**: each item in a chapter is one small version that runs and is tested. `task-mentor` writes the teaching doc for a chapter or an item (`docs/chNN-<slug>.zh.md` / `.en.md`); the code goes into `src/` when needed.

## Phase A: skeleton (ch. 0–4)

### Ch. 0 Setup
- `package.json`, TypeScript, Vitest + jsdom, and the entry file `src/index.ts`.
- What to learn: why testing DOM code in Node needs jsdom.

### Ch. 1 Core skeleton: where `$()` comes from
Reference: `core.js`, `core/init.js`
- Creating objects without `new`: `jQuery()` returns `new jQuery.fn.init()` internally.
- `jQuery.fn = jQuery.prototype`, then `init.prototype = jQuery.fn`. This is the library's most famous trick.
- A jQuery object is an array-like object (a `length` and numeric indices), not a real array.
- `get`, `eq`, `first`, `last`, `toArray`.
- `pushStack` / `end`: how chaining remembers the previous result.

### Ch. 2 Utilities and the plugin mechanism
- `extend`: shallow and deep merge, and how `isPlainObject` decides.
- `each` / `map`: handling both array-likes and plain objects, and stopping the loop with `return false`.
- `isArrayLike`, `toType`, `makeArray`, `merge`.
- `jQuery.extend` vs. `jQuery.fn.extend`. This is jQuery's plugin mechanism: every later chapter uses it to add methods to the prototype.

### Ch. 3 `$()` overloads and selectors
- `$(selector, context)`, `$(element)`, `$(jQueryObj)`, `$(function)`. The last one is ready: a simple version now, refactored in ch. 11.
- Selectors use `querySelectorAll`, including context scoping (the rooted-QSA trick).
- Discuss Sizzle's design (tokenize → compile). This is an optional deep dive, not built now.
- The `$(html)` parsing entry point waits until ch. 8.

### Ch. 4 Traversing
- `find`; `filter` / `not` / `is`, which share `winnow`.
- `parent` / `parents` / `children` / `siblings` / `next` / `prev`, which share helpers such as `dir` and `sibling`.
- `closest`, `add`.
- `uniqueSort`: de-duplicate and sort in document order.

## Phase B: DOM (ch. 5–8)

### Ch. 5 `access` and attributes
- `access()`: one function handles every getter/setter overload: `attr('a')`, `attr('a', v)`, `attr({...})`, `attr('a', fn)`.
- `attr` / `removeAttr`, `prop`, `val`.
- `addClass` / `removeClass` / `toggleClass` / `hasClass`.
- attr vs. prop, and the idea behind hooks.

### Ch. 6 CSS
- `css()`: read with `getComputedStyle`; on write, convert names to camelCase and add `px` to numbers (except properties in `cssNumber`).
- Vendor prefixes.
- `show` / `hide` / `toggle`.
- `width` / `height` and `box-sizing`.

### Ch. 7 Data
- The `Data` class and expando: why data isn't stored directly on DOM elements (memory leaks in old browsers).
- `dataPriv` (internal; ch. 9's events live here) vs. `dataUser` (for users).
- Type conversion when `data()` reads `data-*` attributes (`getData`), and `removeData`.

### Ch. 8 Manipulation
- `buildFragment`: parse an HTML string into nodes. Tags such as `<tr>` and `<td>` must be wrapped in a parent first (`wrapMap`) to parse correctly.
- `domManip`: when inserting into several targets, clone for every target except the last.
- `append` / `prepend` / `before` / `after`, and their reverse forms such as `appendTo`.
- `remove` / `detach` / `empty` (`cleanData`), `html` / `text`.
- Finish the `$(html)` entry point left over from ch. 3.

## Phase C: events (ch. 9)

### Ch. 9 Event system
- `jQuery.event.add` / `remove` / `dispatch` / `trigger`.
- One native listener per element and event type; the handler list lives in `dataPriv`.
- The `jQuery.Event` wrapper: smooths over browser differences and provides methods such as `isDefaultPrevented`.
- Delegation: handlers that carry a selector, and `delegateCount` keeping delegated handlers first.
- Namespaces (`click.myPlugin`), `one`.
- How `trigger` simulates bubbling along the DOM path.
- `clone(true)` copying data and events.
- Deep dive: special events such as `mouseenter` / `mouseleave`.

After ch. 9 you have a jQuery that's good enough for everyday use. Pick later chapters by interest.

## Phase D: async foundations (ch. 10–12)

### Ch. 10 Callbacks
- The four flags: `once`, `memory`, `unique`, `stopOnFalse`.
- The base for Deferred, queues and Ajax.

### Ch. 11 Deferred
- `resolve` / `reject` / `notify` built on Callbacks.
- `then` and Promises/A+ compatibility, `jQuery.when`.
- Compared with native Promise: why jQuery 3 changed how `then` behaves.
- Refactor ch. 3's ready with Deferred.

### Ch. 12 Queue
- `queue` / `dequeue` / `delay`.
- The `"inprogress"` sentinel that marks a running queue.
- `promise()` waits for the queue to empty.

## Phase E: advanced (ch. 13–15)

### Ch. 13 Effects
- `Tween`, `Animation`.
- The global `jQuery.fx` timer, on `requestAnimationFrame`.
- Easing.
- `animate` / `stop` / `finish`, and shorthands such as `fadeIn` and `slideUp`.

### Ch. 14 Ajax
- The `jQuery.ajax` architecture: prefilters → transports → converters.
- `jqXHR` is itself a Deferred.
- The XHR transport, plus `get` / `post` / `getJSON` and `serialize`.
- JSONP is optional.

### Ch. 15 Wrap-up
- `noConflict`.
- A small plugin to test the plugin mechanism.
- ESM / UMD builds.
- A module dependency diagram as a review.
