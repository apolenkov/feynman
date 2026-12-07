# diagram-autofix Specification

## Purpose
Define how `feynman lint --fix` rewrites diagram rows outside frames, so that
the fix lines rows up without splitting what the author drew.

## Requirements

### Requirement: autofix aligns arrow heads

The arrow alignment step of autofix SHALL treat two or more consecutive rows that each hold exactly one flow arrow as a group, and align the group when its arrow heads lie within 3 display columns of each other. It SHALL change only the space between the row text and the arrow, keeping at least one space, so that every head lands in one column. Within a group, heads that share a column before the step SHALL share a column after it.

#### Scenario: heads aligned by shaft length

- **WHEN** `feynman lint --fix` runs on the rows `Build  ───→ Test` and `Lint ─────→ Deploy`
- **THEN** both rows are unchanged and their heads stay in one column

#### Scenario: heads one column apart

- **WHEN** autofix runs on the rows `Build ─→ Test`, `Lint ──→ Deploy now` and `Ship ───→ Done`
- **THEN** the rows become `Build  ─→ Test`, `Lint  ──→ Deploy now` and `Ship ───→ Done`, with every head in one column

### Requirement: arrow alignment never splits a drawing

The arrow alignment step of autofix SHALL NOT insert a space inside a flow arrow (`→`, `─→`, `-->` or `──>`, with its shaft at any length and a left head `←` or `<` written against the shaft), between a box-drawing connector and the arrow that continues it, or into the indentation before an arrow that starts its row. The step SHALL leave a row of the last two kinds unchanged: the other rows of its group SHALL line up with it, or the step SHALL leave the whole group unchanged when they cannot.

#### Scenario: tree branch with an arrow

- **WHEN** autofix runs on the rows `├──→ a` and `├──→ b`
- **THEN** both rows are unchanged

#### Scenario: arrow at the start of a row

- **WHEN** autofix runs on the rows `Client ──→ API` and `       ──→ Cache`
- **THEN** both rows are unchanged

#### Scenario: rows around a row that cannot move

- **WHEN** autofix runs on the rows `Build ──→ a`, `      ──→ b`, `Go    ──→ c` and `Run   ──→ d`
- **THEN** all four rows are unchanged

#### Scenario: a row lines up with a row that cannot move

- **WHEN** autofix runs on the rows `Build ──→ a`, `      ──→ b` and `Go ──→ c`
- **THEN** the third row becomes `Go    ──→ c` and the first two are unchanged

#### Scenario: a two-headed arrow

- **WHEN** autofix runs on the rows `a ←──→ b` and `bbbb ←──→ c`
- **THEN** the rows become `a    ←──→ b` and `bbbb ←──→ c`
