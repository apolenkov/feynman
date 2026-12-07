# Keep junction shafts and glued arrows whole in autofix

## Why

`feynman lint --fix` damages drawings it is asked to repair. It inserts spaces
inside a long junction shaft (`────┐` becomes `── ──┐`), splits `-→`, `--→` and
`+-->`, and its junction step moves rows after the arrow step has lined them
up, so a second run changes the file again.

## What Changes

- The junction step reads the whole shaft of `──┐`, `──┤` or `──┘`, lines up the
  corners, and changes only the space before the shaft.
- The junction step never moves a row that holds a flow arrow, or a row whose
  shaft continues a connector.
- The arrow step treats a row as unmovable when `-`, `+` or `|` is written
  against its arrow, as it already does for a box-drawing connector.

## Non-goals

- Lint rules and the definition of a flow arrow stay as they are.
- The frame conversions of autofix are not changed.
- A group that holds a tree branch such as `└──→ c` next to rows whose heads
  cannot reach it stays unchanged.

## Impact

Code: `lib/lint/align-rows.ts`. Some groups that autofix used to move now stay
as written: a fan whose arrow row is not the widest, and rows with `-`, `+` or
`|` against an arrow.
