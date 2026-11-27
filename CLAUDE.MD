# source-dive

A learning repo: the user rebuilds well-known open-source projects from scratch to understand how they work inside. Understanding is the goal; passing tests is not enough. Explain why the original project is designed the way it is, not only what the code does.

## Projects

- Current targets: **jQuery** (in progress), then **Lodash** and **Vue 3**, written in TypeScript/JavaScript like the originals.
- Later candidates: Redis, Git, SQLite, React, Express, Docker. The user states the language when starting each one.
- Scope: core mechanisms first. Later the user may pick one topic or module and go deep.

## Layout

- One independent folder per project (`lodash/`, `jquery/`, `vue/`), each with its own `package.json`.
- TypeScript + Vitest; jsdom for jQuery and Vue tests.
- No monorepo tooling until there is a concrete need.

## Workflow

1. Each project is split into chapters and items in `<project>/docs/ROADMAP.*.md` (see Roadmaps below). Each item is one small version that runs and is tested.
2. For a roadmap chapter or item, write its teaching doc with the `task-mentor` skill (`<project>/docs/chNN-<slug>.*.md`).
3. Code is written to `src/` only when the user asks.

## Roadmaps

Before working on any chapter or stage of a project, read its roadmap. Each one holds the chapter plan and the project's decisions (language, reference source, test setup).

- jQuery: [jquery/docs/ROADMAP.en.md](jquery/docs/ROADMAP.en.md)
- Lodash: [lodash/docs/ROADMAP.en.md](lodash/docs/ROADMAP.en.md)
- Vue 3: [vue/docs/ROADMAP.en.md](vue/docs/ROADMAP.en.md)

## Others

1. All docs are written in two versions: Chinese(.zh.md) and English (ends with .en.md)
2. The code written should go with testing unless unwanted explicitly.
