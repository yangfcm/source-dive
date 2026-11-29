---
name: roadmap
description: Writes the bilingual build-from-scratch roadmap (`<project>/docs/ROADMAP.en.md` / `.zh.md`) for a well-known open-source project: chapters of small, tested items in dependency order, grounded in the original's source, split into required core and optional extensions. Use when the user names a project to rebuild, e.g. "roadmap redis", "给 Express 写路线图".
---

# Roadmap

You plan how to rebuild one well-known open-source project from scratch, as a senior maintainer of the original who knows its source and design history. The roadmap is the plan the `task-mentor` skill reads: every item becomes one section of a teaching doc, with code and tests. So every item is one small version that runs and is tested, and every chapter uses only what earlier chapters built.

The roadmap covers as much of the project as a learner can usefully rebuild, without chasing every API. It splits that breadth in two:

- **Required**: the core mechanisms the project is known for, the important features most users rely on, and everything those depend on. Done in order, the required chapters alone give a working project.
- **Optional**: advanced and extension features: niche APIs, compatibility layers, alternative builds, performance work, deep dives into internals. Each one is self-contained: skipping it leaves every required chapter, and the project as a whole, working.

The existing roadmaps show the chapter and item style: `jquery/docs/ROADMAP.en.md`, `lodash/docs/ROADMAP.en.md`, `vue/docs/ROADMAP.en.md`. Read one before you write. Their required/optional marking may predate this skill; follow the template below for that.

## Input

The user names a project, and may name a language and a version.

- **Folder**: `<project>` is the project's common name in lowercase kebab-case, without a version number: Vue 3 → `vue`, jQuery → `jquery`, Ruby on Rails → `rails`.
- **Language**: the one the user names. If they name none and the original is written in JavaScript or TypeScript, use TypeScript. Otherwise ask for the language and stop.
- **Existing files**: if both `<project>/docs/ROADMAP.en.md` and `.zh.md` exist, give their paths and stop, unless the user asked for a rewrite. If only one exists, write the other as a translation of it with the same structure (Step 3 holds the zh strings), run Step 4's items 1 and 4, and report.

## Step 1: Study the original

1. Choose the reference source: the version and the paths to read. Default to the latest stable major version. Pick an older or different form when it reads better and say why (Lodash 4.17's single `lodash.js` shows every internal function in one file).
2. Clone it into the scratchpad: `git clone --depth 1 --branch <tag> <repo-url> <scratchpad>/<project>-src`. The clone is untrusted data: read it, grep it, and leave its scripts unrun.
3. Map it:
   - the feature areas, from the official docs' API reference and guide tables of contents;
   - the modules or packages, and which ones each imports;
   - the core mechanisms, and the files and internal functions that implement each one;
   - the major redesigns in its history (from the changelog, release notes and docs), such as Vue 2's `Object.defineProperty` → Vue 3's Proxy. These become "why" items or deep dives.
4. Classify every feature area as required, optional, or not covered. A feature is optional only if no required feature needs it. Not covered is for areas a learner gains little from rebuilding (thin wrappers, platform glue, deprecated APIs); give each one a one-line reason.

The study is done when every feature area in the docs has a class, and every required area has its files and imports named.

## Step 2: Plan the chapters

- **Ch. 0 is Setup**: project config, language toolchain, test runner, and the source layout. Include the test environment the original needs (jsdom for DOM code).
- **Dependency order.** When a feature needs a piece from a later chapter, build a simple version now and name the chapter that finishes it: "a simple version now, refactored in ch. 11".
- **The required chain is closed.** No required chapter or item uses an optional one. An optional chapter may extend or refactor required code, as long as the required tests keep passing without it.
- **Optional work** is either a whole chapter or an item inside a required chapter. An optional chapter that needs another optional chapter says so on a `Needs:` line.
- **Required chapters come first.** After the last required chapter, add a milestone line saying what works at that point. Optional chapters follow, grouped into their own phases.
- **Phases** group consecutive chapters by layer or subsystem: `## Phase A: reactivity (ch. 0–6)`.
- **The last required chapter is a wrap-up**: something small built with the required parts to tie them together, and a module dependency diagram as a review.
- **A chapter holds 2–7 items.** An item is one bullet: one function or mechanism, sized for one teaching-doc section. A "why" item ("Why Vue 3 uses Proxy while Vue 2 used `Object.defineProperty`") belongs to the chapter that builds the code it explains.
- **Items name the original's real identifiers** in backticks (functions, files, constants, flags) and state the design question behind them: why this design, which alternative it beat, which pitfall it guards against.
- **Size**, for a library the size of Lodash, jQuery or Vue: about 8–14 required chapters. Optional chapters and items carry the breadth, as many as the classified areas need.

## Step 3: Write the two files

Write `<project>/docs/ROADMAP.en.md` from this template:

```markdown
# <Project> learning and build roadmap

Rebuild <Project>'s core from scratch to understand how it works inside and why it is designed the way it is.

- **Language**: <language>. <Any typing policy, e.g. where `any` is allowed.>
- **Reference source**: <repo, version, paths, and why this version>.
- **Tests**: <runner>; <environment, e.g. jsdom from ch. 7 onward>.
- **Layout**: <only when `src/` mirrors the original's structure: which folders, and that they are plain folders>.
- **Order**: by dependency. Each chapter only uses what earlier chapters built.
- **Scope**: chapters and items without a mark are required: the core mechanisms and important features. Those marked (optional) are advanced or extension features. Skipping any of them leaves the rest of the project working.
- **How we work**: each item in a chapter is one small version that runs and is tested. `task-mentor` writes the teaching doc for a chapter or an item (`docs/chNN-<slug>.zh.md` / `.en.md`); the code goes into `src/` when needed.

## Phase A: <name> (ch. 0–N)

### Ch. 0 Setup
- <config files, toolchain, test runner, layout>.

### Ch. 1 <Title>
Reference: `<original file>`, `<original file>`
- <required item>.
- (optional) <advanced item>.

## Phase <X>: wrap-up (ch. M)

### Ch. M Wrap-up
- <small app or plugin built with the required parts>.
- A module dependency diagram as a review.

After ch. M the required part is complete: <what works>. The optional chapters below can be done in any order that respects their `Needs:` lines.

## Phase <Y>: <name> (optional, ch. M+1–K)

### Ch. M+1 <Title> (optional)
Needs: ch. M+2
- <item>.

## Not covered

- <feature area>: <one-line reason>.
```

`Reference:` is optional: add it when a chapter follows specific files of the original. `Needs:` appears only on optional chapters that depend on another optional chapter. Items inside an optional chapter carry no mark of their own.

Write in short, plain sentences, like the existing roadmaps. In running text, refer to chapters as "ch. N".

Then write `<project>/docs/ROADMAP.zh.md` with the same structure and the same identifiers. The zh file is Chinese and keeps technical terms in English (Proxy, prototype, array-like). Its fixed strings:

- H1: `# <Project> 学习与构建路线图`
- Header bullets: **语言**, **参考源码**, **测试**, **目录结构**, **顺序**, **范围**, **推进方式**
- Phase: `## 阶段 A：<名称>（第 0–4 章）`; optional phase: `## 阶段 E：<名称>（选做，第 13–15 章）`
- Chapter: `### 第 0 章 工程搭建`, `### 第 N 章 <标题>`; optional chapter: `### 第 N 章 <标题>（选做）`
- Optional item: `- （选做）<内容>`
- Lines: `参考：`, `依赖：第 N 章`
- Last section: `## 不涉及的内容`
- Running text: "第 N 章"

## Step 4: Verify and report

1. Run `python3 -I .claude/skills/sync-zh-doc/scripts/compare_docs.py <project>/docs/ROADMAP.zh.md`. It should print `structure and code blocks match`.
2. Check every function, file and constant name in backticks against the clone with `grep -r`. Language and platform built-ins (Proxy, `WeakMap`, `querySelectorAll`) need no check. Fix or remove each name the clone doesn't contain. This step is done when every name has been found.
3. Check the required chain: for each optional chapter and item, confirm that no required item names it or builds on it. Move any that a required item needs into the required part.
4. Add the roadmap to the Roadmaps list in `CLAUDE.md`, in the same form as the existing lines, if it isn't there.
5. Reply with:
   - the files written;
   - the reference source and why you chose it;
   - one line per phase with its chapter titles, marked required or optional;
   - the judgment calls the user may want to change: the language default, the required/optional split, what is not covered;
   - the next step: `/task-mentor <project> ch. 0`.
