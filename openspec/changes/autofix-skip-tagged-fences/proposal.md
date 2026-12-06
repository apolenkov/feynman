## Why

`feynman lint --fix` processes fenced blocks so that it can repair diagrams in plain ``` fences, the blocks the linter checks. It also rewrites fences with a language tag: a frame inside a TypeScript template string became a list, and `echo "C  -->  D"` in a bash block lost a space. The linter never checks those blocks, and `docs/lint-rules.md` promised that fenced samples are not rewritten.

## What Changes

Autofix skips every fence opened with a language tag (```ts, ```bash, ```mermaid, ```text), with or without `processFenced`. Plain ``` fences keep their current behavior. `docs/lint-rules.md` describes the rule.

## Impact

Affects `lib/lint/autofix.ts`, `lib/lint/align-rows.ts`, their tests and `docs/lint-rules.md`. The linter output does not change.

## Non-goals

- Linting ```text fences. The skill writes answers in ```text fences, so that question needs its own change.
- Changing how the parser recognises fences.
