---
name: write-code
description: Applies the Code section of one chapter or item of a teaching doc (`<project>/docs/chNN-*.md`, written by `task-mentor`) to the project's `src/` and `test/`, checking and fixing any part already written, then runs the tests. Use when the user asks to write or apply a chapter's code, or to check code already written against its doc, e.g. "write-code lodash 1.4", "把第1章第4节的代码写进去", "检查第2章的代码写对了没有".
---

# Write code from a teaching doc

The user learns by rebuilding a project, so the code in `src/` is often partly typed by hand. Your job is to make the project's files match the target's Code section: write what is missing, fix what is wrong, and leave what is already right. When everything is already written, you only check.

## Input

The user names a project (`jquery`, `lodash`, `vue`, ...) and a target: a chapter ("第1章", "ch. 1") or one item ("1.4", "第1章第4节", a quoted item title). Find the chapter doc pair `<project>/docs/chNN-*.zh.md` / `.en.md` and the target's `## N.M` section. A chapter target covers all of its items in order. If the project, the doc or the section is missing, ask and stop. If the section has no Code section, say so and stop.

## Step 1: Read the Code section

1. Read the target's Code section in the zh doc: the user edits the zh doc, so it is the source of truth. Also read the target's Goal and Requirements section for the acceptance checks.
2. Run `python3 -I .claude/skills/sync-zh-doc/scripts/compare_docs.py <doc.zh.md>`. For a code block of the target's Code section that differs in content between zh and en, show both versions, ask which to use, and leave that file until the user answers. Formatting-only differences don't matter here.
3. The file list is the Code section's accordions: each `<details>` is one file, its `<summary>` gives the path and status (new/changed), and its body holds that file's blocks. From them, build the **expected state** of each file:
   - A whole-file block is the expected file.
   - A diff block changes an existing file. Each line is a marker (` ` context, `+` added, `-` removed), then the line number in the resulting file (none on `-` lines), then the code. The expected state of a hunk is its context and `+` lines; its before state is its context and `-` lines.

## Step 2: Check the prerequisites

Every diff assumes the code of all earlier items is already in place. Check the earlier items of the same doc (and, for item 1 of a chapter, the previous chapter's last item) the same way as Step 3, without fixing anything. If an earlier item is missing or only partly written, name it, offer to apply it first, and stop.

## Step 3: Compare each file

For each file of the target, in the Code section's order, give it one status:

- **Missing**: the file doesn't exist. Before writing it, look for a file with a near-identical name in the same folder (a typo such as `baseSliec.test.ts`); if one exists, compare that one and rename it.
- **Not applied**: every hunk is still in its before state.
- **Applied**: the file matches the expected state.
- **Partly applied or different**: anything else. Find each difference.

A later item may have changed the same lines again. When a later item's diff for this file is already applied, its lines count as correct, and you check the target's lines that it leaves untouched.

Sort each difference:

- **Wrong**: it changes behaviour, types, exports, imports, or a name that other code or tests depend on. A missing test case counts here. Fix it.
- **Equivalent**: formatting (quotes, semicolons, wrapping, trailing commas), comments, the order of independent imports. Keep the user's version.

The comparison is done when every file in the Code section's file list has a status and every difference is sorted.

## Step 4: Write and fix

- Write the missing files and apply the missing hunks exactly as the doc shows them.
- Fix each wrong difference with the smallest edit that reaches the expected state.
- Touch only the files in the Code section's file list. Leave equivalent differences and any other file as they are.
- When nothing is missing or wrong, change nothing.

## Step 5: Run the tests

If `<project>/node_modules/` exists, run the commands at the end of the Code section (usually `npm test` and `npm run typecheck`) inside `<project>/` and compare with the expected result stated there. Otherwise give the install command and say the code is untested.

If a test or the typecheck fails with the code exactly as the doc shows it, the doc is wrong. Report the failing output and the cause, and propose a fix to both the zh and en docs and to the code; apply it only after the user agrees.

## Step 6: Report

- The target and whether it was not written, partly written, or fully written.
- Per file: its status and what you did. For each fix, show the line before and after, and why it was wrong.
- The equivalent differences you kept, briefly.
- The test and typecheck results against the doc's expected result.
- Doc problems found, with a proposed fix for each.

Commit nothing.
