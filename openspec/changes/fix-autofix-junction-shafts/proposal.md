# Keep junction shafts and glued arrows whole in autofix

## Why

`feynman lint --fix` damages drawings it is asked to repair. It inserts spaces
inside a long junction shaft (`────┐` becomes `── ──┐`), splits `-→`, `--→` and
`+-->`, and its junction step moves rows after the arrow step has lined them
up, so a second run changes the file again.

## What Changes

- The junction step reads the whole shaft of `──┐`, `──┤` or `──┘`, lines up the
  corners, changes only the space before the shaft, and leaves a group whose
  corners already share a column.
- The junction step does not move a row whose shaft continues a connector, nor
  a row of an arrow group that the arrow step cannot move or whose arrow would
  shift. A fan with a single output arrow is aligned as before.
- Both steps treat triangle heads, `-`, `+`, `|`, `\` and a backtick as
  connectors, next to box-drawing characters.

## Non-goals

- Lint rules and the definition of a flow arrow stay as they are.
- The frame conversions of autofix are not changed.
- A group that holds a tree branch such as `└──→ c` next to rows whose heads
  cannot reach it stays unchanged.
- Shafts drawn with other characters, such as `=→` or `..→`, are not covered.

## Impact

Code: `lib/lint/align-rows.ts`. Groups that autofix used to move now stay as
written: rows with an ASCII corner against an arrow, junction rows that carry
an aligned arrow, and corners that already share a column.
