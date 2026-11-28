"""Compare the structure and code blocks of a .zh.md doc and its .en.md pair.

Usage: python3 -I compare_docs.py <doc.zh.md> [<doc.en.md>] [--diff]
Prints mismatched heading outlines and code blocks; exits 1 if any differ.
A code block that differs only in whitespace, quote style or trailing commas
is labelled "formatting only", the typical result of a formatter on save.
"content" is a hint, not a verdict: a formatter that drops redundant
parentheses also lands there. --diff prints each differing block's diff.
"""

import difflib
import pathlib
import re
import sys

FENCE = re.compile(r"^```(\w*)\n(.*?)^```", re.S | re.M)
HEADING = re.compile(r"^(#{1,6}) ", re.M)


def outline(text):
    return [len(m.group(1)) for m in HEADING.finditer(FENCE.sub("", text))]


def normalize(body):
    body = re.sub(r"\s+", "", body).replace("'", '"')
    return re.sub(r",([\]\)\}])", r"\1", body)


def first_line(body):
    return (body.strip().splitlines() or [""])[0][:70]


def main():
    args = [a for a in sys.argv[1:] if a != "--diff"]
    show_diff = "--diff" in sys.argv
    zh = pathlib.Path(args[0])
    en = pathlib.Path(args[1]) if len(args) > 1 else zh.with_name(zh.name.replace(".zh.md", ".en.md"))
    zh_text, en_text = zh.read_text(), en.read_text()
    ok = True

    zh_outline, en_outline = outline(zh_text), outline(en_text)
    if zh_outline != en_outline:
        ok = False
        print(f"headings differ: zh has {len(zh_outline)}, en has {len(en_outline)}")
        for i, (a, b) in enumerate(zip(zh_outline, en_outline)):
            if a != b:
                print(f"  first difference at heading #{i + 1}: zh level {a}, en level {b}")
                break

    zh_blocks, en_blocks = FENCE.findall(zh_text), FENCE.findall(en_text)
    if len(zh_blocks) != len(en_blocks):
        ok = False
        print(f"code block count differs: zh {len(zh_blocks)}, en {len(en_blocks)}")
    for i, (a, b) in enumerate(zip(zh_blocks, en_blocks)):
        if a != b:
            ok = False
            kind = "formatting only" if a[0] == b[0] and normalize(a[1]) == normalize(b[1]) else "content"
            print(f"code block #{i + 1} differs ({kind}): zh `{first_line(a[1])}` / en `{first_line(b[1])}`")
            if show_diff:
                diff = difflib.unified_diff(b[1].splitlines(), a[1].splitlines(), "en", "zh", lineterm="", n=0)
                print("\n".join("    " + line for line in diff))

    print("structure and code blocks match" if ok else "mismatches found")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
