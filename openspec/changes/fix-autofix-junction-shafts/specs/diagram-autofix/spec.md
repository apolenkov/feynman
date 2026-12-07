## MODIFIED Requirements

### Requirement: arrow alignment never splits a drawing

The arrow alignment step of autofix SHALL NOT insert a space inside a flow arrow, between an arrow and a connector written against it (a box-drawing character, `-`, `+` or `|`), or into the indentation before an arrow that starts its row. A flow arrow includes its shaft at any length and a left head written against it. The step SHALL leave a row of the last two kinds unchanged: the other rows of its group SHALL line up with it, or the whole group SHALL stay unchanged when they cannot.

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

#### Scenario: a hyphen shaft before an arrow glyph

- **WHEN** autofix runs on the rows `A -→ b` and `BB --→ c`
- **THEN** both rows are unchanged

#### Scenario: an arrow that continues a plus corner

- **WHEN** autofix runs on the rows `+--> a` and `|  +--> bb`
- **THEN** both rows are unchanged

## ADDED Requirements

### Requirement: junction alignment lines up corners

The junction alignment step of autofix SHALL group two or more consecutive rows that each hold exactly one junction (`──┐`, `──┤` or `──┘`, shaft at any length) and align a group whose corners lie within 3 display columns. It SHALL change only the space before the shaft and the left head written against it, keeping at least one space after row text.

#### Scenario: long shafts with labels of different widths

- **WHEN** autofix runs on the rows `A ────┐` and `BBB ────┘`
- **THEN** the rows become `A   ────┐` and `BBB ────┘`

#### Scenario: corners aligned by shaft length

- **WHEN** autofix runs on the rows `A ─────┐` and `BB ────┘`
- **THEN** both rows are unchanged

### Requirement: junction alignment never splits a drawing

The junction alignment step of autofix SHALL leave a row unchanged when the row holds a flow arrow, or when its shaft continues a connector written against it (a box-drawing character, `-`, `+` or `|`). The other rows of the group SHALL line up with such a row, or the whole group SHALL stay unchanged when they cannot.

#### Scenario: long junction shafts

- **WHEN** autofix runs on the rows `A  ────┐` and `BB ────┘`
- **THEN** both rows are unchanged

#### Scenario: long shafts that carry on to an arrow

- **WHEN** autofix runs on the rows `A ────┤──→ x` and `BB ────┤──→ yy`
- **THEN** both rows are unchanged

#### Scenario: an arrow after the junction

- **WHEN** autofix runs on the rows `a ──┤   → x` and `bbb ──┤ → x`
- **THEN** both rows are unchanged

#### Scenario: a tree branch before the junction

- **WHEN** autofix runs on the rows `├──→ a ──┐` and `├──→ bb ──┤`
- **THEN** both rows are unchanged

#### Scenario: rows line up with a row that holds an arrow

- **WHEN** autofix runs on the rows `a ──┐` and `bbb ──┤──→ out`
- **THEN** the first row becomes `a   ──┐` and the second is unchanged

### Requirement: row alignment is stable

Running autofix on its own output for the rows of the scenarios above SHALL NOT change it.

#### Scenario: a second run

- **WHEN** autofix runs twice on the rows `a ──┤   → x` and `bbb ──┤ → x`
- **THEN** the second run returns the output of the first
