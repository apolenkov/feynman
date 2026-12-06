# diagram-autofix Specification

## Purpose
Define how `feynman lint --fix` rewrites diagram rows outside frames, so that
the fix lines rows up without splitting what the author drew.

## Requirements

### Requirement: autofix aligns arrow heads

Autofix SHALL align a group of two or more consecutive rows that each hold exactly one flow arrow when their arrow heads lie within 3 display columns of each other. It SHALL pad only the space between the row text and the arrow, keeping at least one space, so that every head lands in one column. Heads that share a column before the run SHALL share a column after it.

#### Scenario: heads aligned by shaft length

- **WHEN** `feynman lint --fix` runs on the rows `Build  ───→ Test` and `Lint ─────→ Deploy`
- **THEN** both rows are unchanged and their heads stay in one column

#### Scenario: heads one column apart

- **WHEN** autofix runs on the rows `Build ─→ Test`, `Lint ──→ Deploy now` and `Ship ───→ Done`
- **THEN** the rows become `Build  ─→ Test`, `Lint  ──→ Deploy now` and `Ship ───→ Done`, with every head in one column

### Requirement: arrow alignment never splits a drawing

Autofix SHALL NOT insert a space inside an arrow, between a box-drawing connector and the arrow shaft that continues it, or into the indentation before an arrow that starts its row. A row of the last two kinds SHALL stay unchanged and end its group.

#### Scenario: tree branch with an arrow

- **WHEN** autofix runs on the rows `├──→ a` and `├──→ b`
- **THEN** both rows are unchanged

#### Scenario: arrow at the start of a row

- **WHEN** autofix runs on the rows `Client ──→ API` and `       ──→ Cache`
- **THEN** both rows are unchanged
