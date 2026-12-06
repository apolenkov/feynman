## Why

`feynman lint --fix` processes fenced blocks so that it can repair diagrams in plain ``` fences, the blocks the linter checks. It also rewrites fences with a language tag: a frame inside a TypeScript template string became a list, and `echo "C  -->  D"` in a bash block lost a space. The linter never checks those blocks, and `docs/lint-rules.md` promised that fenced samples are not rewritten.

## What Changes

Autofix skips every fence opened with a language tag (```ts, ```bash, ```mermaid, ```text), with or without `processFenced`. Plain ``` fences keep their current behavior. One fence rule, exported from `lib/lint/align-rows.ts`, drives the frame loop and the arrow, junction and separator passes. It follows CommonMark for backtick fences: a run of 3 or more backticks opens a block, the rest of the line is the info string and cannot contain a backtick, and only a line of backticks alone, at least as long as the opening run, closes it. Any other line, such as ```ts inside ```markdown, is content. `~~~` is not a fence. `docs/lint-rules.md` describes the rule.

## Impact

Affects `lib/lint/autofix.ts`, `lib/lint/align-rows.ts`, their tests and `docs/lint-rules.md`. The linter output does not change.

## Non-goals

- Linting ```text fences. The skill writes answers in ```text fences, so that question needs its own change.
- Changing how the parser recognises fences. Tags the parser does not know (```c++, ``` ts, ```ts title="a.ts") are checked as prose, but `--fix` treats them as tagged and does not rewrite them. This known limitation is documented.
