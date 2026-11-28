---
name: sync-zh-doc
description: Updates an English doc (`*.en.md`) in this repo to match its Chinese counterpart (`*.zh.md`) after the user has edited the Chinese one. Use when the user says they changed a Chinese doc and the English version should follow, e.g. "同步英文版", "根据中文版更新英文", "sync the en doc".
---

# Sync the English doc to the Chinese one

The user is a native Chinese speaker. They read the Chinese version of a doc and edit it: smoother wording, shorter sentences, content added or removed based on their own understanding. The Chinese file is the source of truth. Your job is to find every place where the English file no longer says what the Chinese file says, and update the English file to match.

## Step 1: Find the pairs

- If the user names a file or folder, use the `*.zh.md` files there.
- Otherwise run `git status --short` and take the `*.zh.md` files that are modified or untracked.
- Each `<name>.zh.md` pairs with `<name>.en.md` in the same folder. If no `.zh.md` file is found, or its `.en.md` pair doesn't exist, ask and stop.

## Step 2: Find what changed

1. Read both files in full.
2. Run `python3 -I .claude/skills/sync-zh-doc/scripts/compare_docs.py <doc.zh.md> --diff`. It reports differences in the heading outline and in the fenced code blocks.
3. If the Chinese file is tracked by git, run `git diff -- <doc.zh.md>` to see the user's edits since the last commit. Use it to focus, not as the full list: edits may already be committed.
4. Compare the two files section by section, by meaning. For every paragraph, list item and table row, check that the English one says the same thing. Look for added, removed, reworded, reordered and moved content.

The comparison is done when every heading of the Chinese file has been checked against the English file.

## Step 3: Update the English file

**Content follows the Chinese file.**

- Mirror every addition, removal and reordering, at every level: sections, paragraphs, list items, sentences.
- When the Chinese wording changed but the meaning didn't, keep the existing English sentence. Change English only where the meaning differs. This keeps the English diff small and reviewable.
- Write natural English, not a word-for-word translation. If the Chinese file became shorter or simpler, the English should too.
- Cross-references follow the Chinese numbering: when an acceptance check is removed, renumber the English references the same way the Chinese ones are.

**Headings** follow the Headings rules in `.claude/skills/task-mentor/SKILL.md` (for example, every word in an English heading starts with a capital letter except "and").

**Code blocks** must end up identical in both files. For each block `compare_docs.py` reports:

- A real change in the Chinese block (different code, output, values or comments): copy the Chinese block into the English file.
- A formatting-only change (whitespace, quote style, line wrapping, trailing commas, dropped redundant parentheses): an editor formatter probably rewrote it on save. Don't copy it. List these blocks in your reply and ask which version to keep. Excerpts quoted from an original project's source must keep the original's formatting.
- Chinese comments inside a code block stay as they are in both files.

## Step 4: Check the Chinese file, without editing it

While comparing, note problems in the Chinese file:

- references that no longer match (a check number, a section name, "see above" pointing at removed text);
- numbering gaps or duplicates;
- statements that contradict another part of the doc or look factually wrong;
- obvious typos.

Edit only the English file. Report these problems and offer a fix for each; change the Chinese file only after the user agrees. In the English file, write the correct version: don't copy a broken reference across.

## Step 5: Verify and report

1. Run `compare_docs.py` again. It should report a match, except for the formatting-only blocks you are asking about.
2. Reply with:
   - what changed in the English file, grouped by section;
   - the formatting-only code blocks you left alone, and the question of which version to keep;
   - the problems found in the Chinese file, with a proposed fix for each.
