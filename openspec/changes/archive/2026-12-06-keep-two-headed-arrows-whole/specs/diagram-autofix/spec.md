## MODIFIED Requirements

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
