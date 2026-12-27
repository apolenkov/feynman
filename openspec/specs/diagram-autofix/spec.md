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

### Requirement: autofix and the linter share one frame definition

Autofix and L11/L12/L13/L15 SHALL share the canonical frame definition
(`iterateFrames` in `lib/lint/frames.ts`). A frame SHALL stay within a fence-free segment and end at the
first matching same-indent closer. Its inner rows SHALL be fully bordered.
Fenced sample frames are left untouched. Autofix MAY collapse empty non-inner
lines during alignment. If any non-empty non-inner line is present, autofix
SHALL preserve the content and skip alignment and conversion.

#### Scenario: frame with a non-bordered inner line is still aligned

- **WHEN** a `┌─…─┐` frame contains a blank line before its closing `└─…─┘` row
- **THEN** autofix treats the block as one frame, finds the closer past that
  line, and aligns the frame's `│ … │` inner rows to the opening row's width;
  the non-bordered line is collapsed and does not appear in the output

#### Scenario: a row missing its right border is preserved

- **WHEN** a `┌─…─┐` frame contains a line that starts with `│` but has no
  closing `│` (a runaway row)
- **THEN** autofix preserves the line and skips alignment and conversion of
  this frame, leaving the ambiguous structure available for manual repair
- **AND** this holds for L11/L15 conversion and explicitly processed fences

#### Scenario: a frame is not detected across a fence boundary

- **WHEN** a `┌─…─┐` opener appears outside a ` ``` ` fence and the only matching
  `└─…─┘` closer lies inside the following fenced block
- **THEN** autofix does not join them into one frame and leaves the block
  untouched, preserving fenced sample content

#### Scenario: well-formed frame output is unchanged

- **WHEN** autofix runs on a frame whose inner lines are all well-formed
  `│ … │` rows
- **THEN** the aligned output is identical to the pre-consolidation output

#### Scenario: Frame rows and closer selection

- **WHEN** a frame opener is followed by inner lines, non-inner lines and
  multiple matching closer rows
- **THEN** the first matching closer at the same indent ends the frame even
  after a blank line or stray prose
- **AND** only fully bordered `│ … │` lines count as inner rows. If stray
  prose is present, autofix preserves it and skips alignment and conversion

### Requirement: autofix never rewrites language-tagged fences

Autofix SHALL leave every line of a fence opened with a language tag unchanged, whether or not plain fences are processed. Plain ` ``` ` fences SHALL be processed only when the caller opts in, as `feynman lint --fix` does.

#### Scenario: code fence under --fix

- **WHEN** `feynman lint --fix file.md` runs on a file with a ` ```ts ` or ` ```bash ` fence containing box-drawing characters or arrows
- **THEN** the fence content is byte-identical after the run

- **AND** the same protection applies to language-tagged tilde fences and fences inside Markdown block quotes and lists
- **AND** an unclosed container fence ends at its container boundary, so subsequent outside diagrams are still checked and fixed

#### Scenario: plain fence under --fix

- **WHEN** the same content sits in a plain ` ``` ` fence
- **THEN** autofix repairs it as before

### Requirement: lint rules and autofix pair frame rows with one function

Every lint rule and autofix pass that pairs the opening and closing rows of a frame SHALL use `pairFrames` in `lib/lint/frames.ts`. An opening row SHALL pair with the nearest later closing row that has the same key, and a frame that starts inside a closed frame SHALL be skipped. Rules choose which rows open or close a frame, the key that pairs them, and which rows they check. L08 and L09 key frames by the column of `┌` and `└` and skip frames with no closing row.

#### Scenario: a frame inside a frame

- **WHEN** a closed frame holds a nested frame and a row after the nested frame's closing row is wider than the opening row
- **THEN** L08 and L09 report that row against the outer frame's opening row and report nothing for the nested frame

#### Scenario: frame marks in prose

- **WHEN** prose names `┌─…─┐` in inline code and a later line names `│`
- **THEN** L08 and L09 report nothing

#### Scenario: an unclosed frame

- **WHEN** a `┌` has no `└` below it in the same column
- **THEN** L01 reports it; L08 and L09 do not

### Requirement: verify repairs before writing

The CLI SHALL refuse to write the entire file if a second pass would change it or if the repair changes Markdown fences, HTML block openers, ATX or Setext headings, thematic breaks, link definitions or pipe tables outside fenced code. It SHALL ignore whitespace differences within existing HTML opener lines. It SHALL report the file and reason on stderr, continue with the remaining files and exit with code 2.

#### Scenario: unwrapping a frame would hide the next section

- **WHEN** removing a frame exposes a fence, an HTML comment, a script, style, pre or textarea block, a processing instruction, a declaration, a CDATA section or a CommonMark block-level tag such as div, details or table
- **THEN** the CLI SHALL keep the original bytes and report the opening line of the unsafe frame in the original file

#### Scenario: a literal marker inside a plain fence

- **WHEN** unwrapping a frame inside a plain code fence exposes a marker that does not close that fence
- **THEN** the CLI SHALL treat the marker as code and allow the otherwise safe repair

#### Scenario: unwrapping a frame would create a heading or thematic break

- **WHEN** outside a code fence, removing a frame exposes an ATX heading, a Setext heading with an equals or dash underline, or a thematic break, including inside lists and block quotes
- **THEN** the CLI SHALL refuse the entire file, report the opening line of that frame and leave even otherwise repairable frames in the same file untouched

#### Scenario: unwrapping a frame would hide a link definition or create a table

- **WHEN** a frame outside fenced code exposes a link definition, a standalone HTML tag or a pipe table header and delimiter row
- **THEN** the CLI SHALL refuse the write and identify the frame and the kind of block

#### Scenario: a literal label followed by prose

- **WHEN** a frame exposes a literal label with multiword prose such as `[WARN]: disk is full`, rather than a link destination and optional title
- **THEN** the CLI SHALL allow the otherwise safe repair and preserve the literal text
