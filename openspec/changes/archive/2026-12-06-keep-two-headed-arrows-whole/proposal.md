## Why

`feynman lint --fix` lines up arrows in consecutive rows by padding the text before each arrow. An arrow with a head on both ends, such as `←──→`, `<──>`, `<-->` or `<──→`, is cut at its shaft: the left head stays with the text and the padding lands between the head and the shaft. The rows `a ←──→ b` and `bbbb ←──→ c` become `a ←    ──→ b` and `bbbb ← ──→ c`, so the arrows in the diagram differ from the ones the author drew. The same cut happens in rows that autofix writes when it turns a frame into a list.

## What Changes

The start of a flow arrow includes a left head written right against its shaft: `←` before a `─` shaft or a bare `→`, and `<` before a `─` or `-` shaft or a bare `→`. Padding is then set before the whole arrow, and the heads of a group are measured and lined up as before. A `←` or `<` that has a space between it and the shaft stays part of the row text, as before. The change adds this form to the requirement "arrow alignment never splits a drawing"; the other requirements stay as they are.

## Impact

Affects `lib/lint/arrows.ts` (`arrowStart`) and the tests in `tests/autofix-arrow-heads.test.ts`. The linter output does not change. Rows whose arrow has no left head are rewritten as before.

## Non-goals

- Arrows with another shaft character or no recognised shaft: `-→`, `—→`, `━━→`, `─-→`. Alignment can still pad between that shaft and its head.
- The junction pass: a long shaft before a corner, such as `────┐`, can still be split.
- Treating `←`, `<-` or `↔` as flow arrows of their own; only a left head against the shaft of an existing flow arrow is added.
- Changing which rows form a group, or the 3-column rule.
