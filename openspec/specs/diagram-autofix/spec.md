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

The arrow alignment step of autofix SHALL NOT insert a space inside a flow arrow (`→`, `─→`, `-->` or `──>`, shaft at any length, with a left head `←` or `<` against it), between an arrow and a connector written against it, or into the indentation before an arrow that starts its row. A row of the last two kinds SHALL stay unchanged, and its group SHALL line up with it or stay unchanged.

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

#### Scenario: an arrow that continues another ASCII corner

- **WHEN** autofix runs on the rows `\--> a` and `|  \--> bb`
- **THEN** both rows are unchanged

### Requirement: ASCII corners and triangle heads are connectors

Both alignment steps SHALL treat as a connector, when written with no space against an arrow or a junction shaft: a box-drawing character, a triangle head (`◀`, `◄`, `▶`, `►`), `-`, or a run of `+`, `|`, `\` and backticks that starts the row or follows a space, a box-drawing character or `-`.

#### Scenario: a label that ends like a corner

- **WHEN** autofix runs on the rows `C++──┐` and `Rust──┘`
- **THEN** the rows become `C++  ──┐` and `Rust ──┘`

#### Scenario: a triangle head against a shaft

- **WHEN** autofix runs on the rows `api ◄──┐` and `worker ──┘`
- **THEN** both rows are unchanged

### Requirement: junction alignment lines up corners

The junction alignment step of autofix SHALL group consecutive rows that each hold exactly one junction (`──┐`, `──┤` or `──┘`, shaft at any length), leaving out rows that start with `┌`, `└` or `│`. When corners of a group differ by 1 to 3 columns, it SHALL move them to the rightmost one, or further when a row needs it, keeping a space after row text. It SHALL change only the space before the shaft or its left head, and the space before a later arrow.

#### Scenario: long junction shafts

- **WHEN** autofix runs on the rows `A  ────┐` and `BB ────┘`
- **THEN** both rows are unchanged

#### Scenario: long shafts with labels of different widths

- **WHEN** autofix runs on the rows `A ────┐` and `BBB ────┘`
- **THEN** the rows become `A   ────┐` and `BBB ────┘`

#### Scenario: corners aligned by shaft length

- **WHEN** autofix runs on the rows `A ─────┐` and `BB ────┘`
- **THEN** both rows are unchanged

#### Scenario: one corner of a fan is a column short

- **WHEN** autofix runs on the rows `Users    ──┐` and `Admins  ──┤`
- **THEN** the second row becomes `Admins   ──┤` and the first is unchanged

#### Scenario: part of a fan around an output row

- **WHEN** autofix runs on the rows `Users    ──┐`, `Admins   ──┤` and `           ├──→ API`
- **THEN** all three rows are unchanged

### Requirement: junction alignment never splits a drawing

The junction alignment step of autofix SHALL leave a row unchanged when its shaft continues a connector. In an arrow group (two or more consecutive rows with one flow arrow each) it SHALL also leave unchanged a row whose arrow before the junction cannot move, or with text or a connector between the junction and a later arrow. Other rows SHALL line up with a row that stays, or the junction group SHALL stay unchanged.

#### Scenario: long shafts that carry on to arrows

- **WHEN** autofix runs on the rows `A ────┤──→ x` and `BB ────┤──→ yy`
- **THEN** both rows are unchanged

#### Scenario: tree branches before the junction

- **WHEN** autofix runs on the rows `├──→ a ──┐` and `├──→ bb ──┤`
- **THEN** both rows are unchanged

#### Scenario: movable arrows before the junction

- **WHEN** autofix runs on the rows `a ──→ xxx ──┐` and `bbb ──→ y ──┘`
- **THEN** the rows become `a   ──→ xxx ──┐` and `bbb ──→ y   ──┘`

#### Scenario: a fan with one output arrow

- **WHEN** autofix runs on the rows `[A] ──┐`, `[BB] ──┤─→ [merge]` and `[CCC]──┘`
- **THEN** the rows become `[A]   ──┐`, `[BB]  ──┤─→ [merge]` and `[CCC] ──┘`

#### Scenario: arrows after the junction

- **WHEN** autofix runs on the rows `a ──┤   → x` and `bbb ──┤ → x`
- **THEN** the first row becomes `a   ──┤ → x` and its head stays in its column. Both rows used to stay unchanged; the expectation changed because these are the rows the arrow step makes of `a ──┤ → x` and `bbb ──┤ → x`

### Requirement: row alignment is stable

Running autofix on its own output of the arrow and junction steps SHALL NOT change it.

#### Scenario: a second run

- **WHEN** autofix runs twice on the rows `a ──┤   → x` and `bbb ──┤ → x`
- **THEN** the second run returns the output of the first

### Requirement: junctions move into the space before an arrow

When a junction group cannot be lined up while its arrow-group rows with an arrow after the junction stay, the junction alignment step SHALL move such a row right if only spaces stand between junction and arrow: it SHALL pad before the shaft and remove as many of those spaces, keeping at least one, so that the head stays in its column.

#### Scenario: arrows a space away from their junctions

- **WHEN** autofix runs on the rows `a ──┤ → x` and `bbb ──┤ → x`
- **THEN** the rows become `a   ──┤ → x` and `bbb ──┤ → x`

#### Scenario: a fan that lines up around its arrow rows

- **WHEN** autofix runs on the rows `x   ──┐`, `a ──┤ → y` and `b ──┤ → z`
- **THEN** the first row becomes `x ──┐` and the arrow rows are unchanged

#### Scenario: too little space before an arrow

- **WHEN** autofix runs on the rows `a ──┤ → x` and `bbb ──┤      → x`
- **THEN** both rows are unchanged

### Requirement: a glued output arrow moves with its junction

In that same case an arrow written against a junction SHALL move right together with it only when a row of the junction group holds no arrow, the arrow group holds no junction row of another group, its heads that shared a column still share it, and the arrow step would not change it afterwards. Otherwise the row SHALL stay unchanged.

#### Scenario: outputs on two neighbouring rows

- **WHEN** autofix runs on the rows `api ──┐`, `auth  ──┤──→ gateway`, `db     ──┤──→ log` and `queue ──┘`
- **THEN** the rows become `api    ──┐`, `auth   ──┤──→ gateway`, `db     ──┤──→ log` and `queue  ──┘`

#### Scenario: an output row next to an unrelated arrow row

- **WHEN** autofix runs on the rows `in → x`, `[B] ──┤──→ out` and `[CCCC] ──┘`
- **THEN** the second row becomes `[B]    ──┤──→ out` and the others are unchanged

#### Scenario: two fans around one arrow row

- **WHEN** autofix runs on the rows `api ──┐`, `db ──┤──→ out`, `log   → sink`, `api ──┤──→ done` and `auth ──┘`
- **THEN** all five rows are unchanged

#### Scenario: a neighbour within reach of the moved head

- **WHEN** autofix runs on the rows `client       → x`, `[B] ──┤──→ out` and `[CCCC] ──┘`
- **THEN** all three rows are unchanged
