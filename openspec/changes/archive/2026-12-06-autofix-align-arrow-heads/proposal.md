## Why

`feynman lint --fix` lines up arrows in consecutive rows. Since arrows with a long shaft stay whole (`──→`, `───>`), the pass lines up where the arrows start. A diagram whose author put the heads in one column by giving the shafts different lengths gets its heads split: `Build  ───→ Test` / `Lint ─────→ Deploy` becomes `Build ───→ Test` / `Lint  ─────→ Deploy`, although the linter reports nothing for it. The same pass also separates connectors from the arrows that continue them: `├──→ a` / `├──→ b` becomes `├ ──→ a` / `├ ──→ b`, and an arrow that starts its row loses its indentation (`  ──→ a` becomes ` ──→ a`).

## What Changes

The arrow pass measures where each arrow head lies, not where the arrow starts. A group of consecutive rows with one flow arrow each is aligned when its heads lie within 3 display columns of each other, and the pass sets the space between the row text and the arrow so that every head lands in one column. Heads in a group that already share a column keep sharing one. A row whose arrow continues a box-drawing connector (`├──→`, `└──→`, `╰──→`) or starts the row after its indentation is never rewritten: the other rows of its group line up with it, or the group stays as it is when they cannot.

For a group whose arrows have the same width and that has no such row, the result is the same as before. A group whose arrows start in one column but have shafts of different lengths is now rewritten so that the heads meet: `Build ─→ Test` / `Ship ───→ Done` becomes `Build  ─→ Test` / `Ship ───→ Done`. A tree branch such as `└──→ c` now stays in its group instead of ending it, so text rows next to it are left as they are when their heads cannot meet its head.

## Impact

Affects `lib/lint/arrows.ts`, `lib/lint/align-rows.ts`, their tests and `docs/lint-rules.md`. The linter output does not change. The requirements go to a new capability, `diagram-autofix`, because they describe how autofix rewrites rows, not a diagnostic.

## Non-goals

- Changing the arrows themselves: autofix never lengthens or shortens a shaft.
- Reporting misaligned arrows as a lint diagnostic.
- The junction (`──┐`) and separator passes.
- Arrows glued to ordinary text: `[x]-->` still gets one space before the arrow, as before.
- Other arrow shapes (`<──→`, `<-->`, `-→`) and ASCII trees (`+-->`): alignment can still split them, as it did before; the column it pads to can differ, since it now follows the heads. `══→` and `━━→` rows count as rows that cannot move, since `═` and `━` are box-drawing characters.
- The junction pass: it runs after arrow alignment and can still move an arrow that follows a junction (`──┤ →`) and pad the text before a junction in a row that alignment leaves unchanged (`├──→ a ──┐`).
- Keeping heads in one column across groups separated by other lines.
- Moving the autofix requirements already in `diagram-lint` to `diagram-autofix`.
