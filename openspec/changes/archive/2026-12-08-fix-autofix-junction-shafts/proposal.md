# Keep junction shafts and glued arrows whole in autofix

## Why

`feynman lint --fix` damages drawings it is asked to repair. It inserts spaces
inside a long junction shaft (`────┐` becomes `── ──┐`), splits `-→`, `--→` and
`+-->`, and its junction step moves rows after the arrow step has lined them
up, so a second run changes the file again.

## What Changes

- The junction step reads the whole shaft of `──┐`, `──┤` or `──┘`, changes
  only the space before it, moves corners right to the rightmost one and never
  pulls an aligned group to the left.
- The junction step does not move a row whose shaft continues a connector, nor
  a row of an arrow group that the arrow step cannot move or whose arrow would
  shift. A fan with a single output arrow is aligned as before.
- Both steps treat triangle heads, `-`, `+`, `|`, `\` and a backtick as
  connectors, next to box-drawing characters.
- An ASCII corner written against text, as in `[x]+-->`, is not a connector.

## Non-goals

- Lint rules and the definition of a flow arrow stay as they are.
- The frame conversions of autofix are not changed.
- A group that holds a tree branch such as `└──→ c` next to rows whose heads
  cannot reach it stays unchanged.
- A row that the arrow step cannot move is not padded before its junction, so
  corners can stay apart when the arrow step moved another row past it.
- A fan with arrows on two neighbouring rows and uneven corners is left as
  written, because neither row may be padded.
- A neighbouring row with its own arrow holds a fan's output row, however far
  its head is.
- Arrows in rows that are not neighbours, or in rows with two arrows, can still
  be shifted, and nested brackets are not covered.
- Shafts drawn with other characters, such as `=→` or `..→`, are not covered.

## Impact

Code: `lib/lint/align-rows.ts`. Groups that autofix used to move now stay as
written: rows with an ASCII corner against an arrow, junction rows that carry
an aligned arrow, and corners that already share a column.
