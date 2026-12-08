## MODIFIED Requirements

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

## ADDED Requirements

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
