# diagram-lint Specification

## Purpose
Define the diagnostics and layout rules that keep feynman's text diagrams
consistent, readable, and economical.

## Requirements

### Requirement: L01 — box corners close at the same column

The linter SHALL report an error (L01) for any `┌` or `┐` without a matching
`└` or `┘`, respectively, below it at the same display column, or for either
bottom corner without the corresponding top corner above at the same display
column. Matching SHALL use the width model shared with L08 and L09. L01 SHALL
report one-based UTF-16 source offsets, including escape bytes. L09 SHALL report
display columns.

#### Scenario: unclosed top-left corner

- **WHEN** a Visual contains `┌` at column 5 but no `└` appears at column 5 on any later line
- **THEN** L01 reports an error pointing at the `┌` line

#### Scenario: orphan bottom corner

- **WHEN** a Visual contains `└` at column 5 but no `┌` appears at column 5 on any earlier line
- **THEN** L01 reports an error pointing at the `└` line

#### Scenario: Display width and source offsets differ

- **WHEN** L01 checks a line with ANSI escapes, supported zero-width marks or
  wide characters
- **THEN** it matches corners using the same width approximation as L08 and L09,
  removing ANSI escapes and accounting for the supported zero-width marks and
  wide-character ranges
- **AND** L01 retains its historical UTF-16 source offsets for editor consumers
- **AND** the width model approximates by code point without implementing
  complete grapheme clusters or a terminal emulator

---

### Requirement: L02 — last tree child uses └── not ├──

The linter SHALL report an error (L02) when a tree node uses `├──` but has no subsequent
sibling at the same indent level, meaning it is the last child in its group.
Severity: **error**.

#### Scenario: last child uses wrong connector

- **WHEN** a tree Visual ends a sibling group with `├──` instead of `└──`
- **THEN** L02 reports an error on that line with a suggestion to replace `├──` with `└──`

#### Scenario: non-last child uses ├── correctly

- **WHEN** a tree Visual uses `├──` and at least one sibling with the same indent prefix follows
- **THEN** L02 does not report any issue on that line

---

### Requirement: L03 — one arrow style per Visual

The linter SHALL report an error (L03) when a single Visual uses more than one arrow style
from the set `-->`, `→`, `─→`, `──>`, and the sequence-message family (`->>` / `-->>`).
The two sequence-message variants (`->>` and `-->>`) SHALL be treated as a single style
(`seq-msg`) so a sequence Visual that uses both does not trigger L03. Mixing `seq-msg` with
any flow-arrow style SHALL be flagged.
Severity: **error**.

#### Scenario: single arrow style throughout

- **WHEN** a Visual uses only `→` on every flow line
- **THEN** L03 does not report any issue

#### Scenario: mixed flow arrow styles

- **WHEN** a Visual contains both `-->` on one line and `→` on another
- **THEN** L03 reports an error on the second style's first line

#### Scenario: seq-msg family is one style

- **WHEN** a sequence Visual uses both `-->>` (return) and `->>` (call) within the same block
- **THEN** L03 does not report any issue (both are `seq-msg`)

#### Scenario: seq-msg mixed with flow arrow

- **WHEN** a Visual uses `->>` and also `-->`
- **THEN** L03 reports an error for the mixed style

---

### Requirement: L04 — markdown table column count is consistent

The linter SHALL report an error (L04) when a markdown table has a row or separator whose
column count differs from the header row's column count.
Severity: **error**.

#### Scenario: row column mismatch

- **WHEN** a table header has 3 columns and a body row has 2 columns
- **THEN** L04 reports an error on the mismatched row

#### Scenario: separator column mismatch

- **WHEN** a table header has 3 columns and the `|---|` separator has 2 columns
- **THEN** L04 reports an error on the separator row

---

### Requirement: L05 — flow boxes on the same line require a connection between them

The linter SHALL report an error (L05) unless the full region between consecutive
`[box]` tokens on one line is one connection or a parallel layout gap of at
least three spaces, optionally followed by a separate `+-->` branch.
Connections are the bare directed arrows of scenario "Bare arrow forms", bare
undirected dash runs, or labels bounded by dash runs, each run two or more
dashes long. L05 SHALL check syntax only, without inferring direction from a
label or a gap edge to a separate branch.

#### Scenario: two boxes connected by an arrow

- **WHEN** a line reads `[A] --> [B]`
- **THEN** L05 does not report any issue

#### Scenario: two boxes connected by a labeled undirected edge

- **WHEN** a line reads `[Auth] -- shares bus -- [Bus]`
- **THEN** L05 does not report any issue

#### Scenario: a labeled numeric condition

- **WHEN** a line reads `[Gate] -- load > 8 --> [Scale]`
- **THEN** L05 treats the full bounded label as one directed connection

#### Scenario: an arrow-like substring in prose

- **WHEN** consecutive boxes have the intervening text `label mentions -> symbol`
- **THEN** L05 reports an error because the entire region is not a connection

#### Scenario: conflicting arrows

- **WHEN** consecutive boxes have the intervening text `-> <-`
- **THEN** L05 reports an error because the region contains more than one connection

#### Scenario: two boxes with no connection

- **WHEN** boxes named A and B have fewer than three spaces and no connector between them
- **THEN** L05 reports an error listing both box tokens

#### Scenario: parallel layout columns

- **WHEN** a line reads `[A]   [B]` (three or more spaces between them)
- **THEN** L05 treats them as a parallel layout and does not report any issue

#### Scenario: parallel columns have separate branch connectors

- **WHEN** a line reads `[Adopt]    +--> [Re-open path]`
- **THEN** L05 emits no diagnostic and treats `+-->` as the next column's branch without inferring an edge from Adopt

#### Scenario: Bare arrow forms

- **WHEN** the whole connection between consecutive boxes is `->`, `<-`,
  `-->`, `<--`, `<->`, `<-->`, `→`, `←`, `↔`, `─→`, `──>`, `->>` or `-->>`
- **THEN** L05 accepts it as one connection

#### Scenario: Bounded label forms

- **WHEN** a compact or spaced label is bounded by at least two dashes on each
  side, in forward (`--request-->`), reverse (`<--response--`), bidirectional
  (`<--sync-->`) or undirected (`--shares--`) form
- **THEN** L05 accepts each as one connection, including longer bounding dash
  runs and numeric comparisons such as `-- load > 8 -->`

#### Scenario: Embedded arrows and extra text

- **WHEN** the region contains an arrow token inside a label, an arrow-like
  substring within prose, multiple conflicting arrows or text outside a connector
- **THEN** L05 does not count the region as a connection

---

### Requirement: L06 — priority scale requires both ▲ and ▼ markers

The linter SHALL report a warning (L06) when a Visual contains `▲ <text>` at the start of
a line but no `▼ <text>` at the start of any line, or vice versa. A priority scale requires
both the high and the low end to be explicit.
Severity: **warn**.

#### Scenario: ▲ without ▼

- **WHEN** a Visual contains `▲ High priority` but no `▼ …` marker
- **THEN** L06 reports a warning on the `▲` line

#### Scenario: both markers present

- **WHEN** a Visual contains both `▲ High` and `▼ Low`
- **THEN** L06 does not report any issue

---

### Requirement: L07 — Mermaid and ASCII Visuals must not coexist in the same response

The linter SHALL report a warning (L07) when the full response text contains a
` ```mermaid ` fenced block alongside any ASCII Visual indicators (box-drawing characters,
arrow-flow `[box]-->` patterns, or tree characters `├──`/`└──`). Only one format SHALL
be used throughout.
Severity: **warn**. This rule operates on the full response text, not on a single
AST node.

#### Scenario: Mermaid only

- **WHEN** the response contains ` ```mermaid ` and no ASCII box-drawing characters
- **THEN** L07 does not report any issue

#### Scenario: Mermaid alongside ASCII tree

- **WHEN** the response contains both ` ```mermaid ` and a `├──` tree Visual
- **THEN** L07 reports a warning pointing to the Mermaid block line

---

### Requirement: L08 and L09 — frame rows have consistent display width and right-edge alignment

The linter SHALL report an error (L08) when any inner row or closing row of a `┌─…─┐` frame
has a display width (measured with ANSI escapes stripped and CJK wide characters counted as
2 columns) that differs from the opening row's display width. The linter SHALL also report an
error (L09) when any inner `│` or the closing `┘` does not land at the same visual column
as the opening `┐`.
Severity of both L08 and L09: **error**.

#### Scenario: misaligned inner row (L08)

- **WHEN** the opening frame row is 20 chars wide and an inner row is 18 chars wide
- **THEN** L08 reports an error on the inner row

#### Scenario: right edge of inner row off-column (L09)

- **WHEN** the closing `│` on an inner row lands at column 19 but `┐` is at column 20
- **THEN** L09 reports an error on the inner row

#### Scenario: aligned frame

- **WHEN** all inner rows and the closing row have the same width and right-edge column as the opener
- **THEN** L08 and L09 report no issues

---

### Requirement: L10 — tokens must not mix Cyrillic and Latin script

The linter SHALL report a warning (L10) for any word-token that contains both Cyrillic
letters (`А–Я`, `а–я`, `Ё`, `ё`) and Latin letters (`A–Z`, `a–z`). Hyphenated tokens,
numeric-suffixed identifiers, and the published package name, keywords, or `bin`
names SHALL NOT be flagged. Package identifiers use Latin script; tests SHALL
verify their acceptance without filesystem access from the lint core.
Severity: **warn**.

#### Scenario: pure-Cyrillic token

- **WHEN** a line contains the token `алгоритм`
- **THEN** L10 does not report any issue

#### Scenario: mixed-script token

- **WHEN** a line contains the token `алгоритмSort` (Cyrillic + Latin)
- **THEN** L10 reports a warning identifying the token

#### Scenario: hyphenated identifier

- **WHEN** a line contains `feynman-contract` (hyphenated)
- **THEN** L10 does not report any issue

---

### Requirement: L11, L12, L13, and L15 — frame-economy rules flag wasteful framing

The linter SHALL warn about short frames without a nested tree or embedded table
column (L11), frames with more padding than content (L12), framed trees (L13),
and frames with no structural features and at least two inner lines, all of
the same content type (all bullet items, all `key: value` pairs, or all plain
prose) (L15). Nested trees SHALL exempt a frame from L11 and L12.
Status-marker frames SHALL be exempt from L15 and considered under L11.

#### Scenario: five-item list in a frame (L11)

- **WHEN** a frame contains exactly 5 inner rows of plain text with no tree or table columns
- **THEN** L11 reports a warning estimating character savings of the dot-leader alternative

#### Scenario: padding-dominated frame (L12)

- **WHEN** a frame's padding_chars value exceeds its content_chars value
- **THEN** L12 reports a warning suggesting a lighter Visual

#### Scenario: tree inside a frame (L13)

- **WHEN** a frame contains `├──` or `└──` tree characters in its inner rows
- **THEN** L13 reports a warning to drop the frame borders

#### Scenario: homogeneous bullet frame (L15)

- **WHEN** a frame contains 3 inner rows that each start with `- ` (bullet items), no arrows,
  and no tree characters
- **THEN** L15 reports a warning suggesting plain format

#### Scenario: tree-framed block is exempt from L11/L12

- **WHEN** a frame contains `├──` tree characters
- **THEN** L11 and L12 do not report any issue on that frame

#### Scenario: Short frame alternatives and table columns

- **WHEN** a frame has one to five inner rows, no nested tree (`├──` or `└──`)
  and fewer than three `│` characters on every row
- **THEN** L11 reports a warning. The Trigger table prescribes a dot-leader
  Visual for lists of at most five items, where a full frame can spend roughly
  half its characters on borders and padding

#### Scenario: Padding costs and redundant tree borders

- **WHEN** a maintainer inspects a padding-dominated frame using `--explain`
- **THEN** the CLI exposes the full cost breakdown
- **AND** a frame around a tree does not add hierarchy beyond the tree's
  indentation, which is why L13 warns about those borders

#### Scenario: Homogeneous frame types and exemptions

- **WHEN** two or more inner lines are all bullet items, all `key: value`
  pairs or all plain prose, with no arrows, nested trees, embedded table
  columns or status-marker lines
- **THEN** L15 reports a warning
- **AND** a frame with lines ending in `← готов`, `✓` or `✗` is exempt from
  L15 and considered under L11

---

### Requirement: L14 — fenced Visual blocks require blank-line separation from surrounding prose

The linter SHALL report a warning (L14) when a fenced ` ``` ` block that renders a Visual
(contains box-drawing, arrow, or tree-connector characters) has prose text touching the
opening or closing fence without a blank line in between. Indented or list-adjacent blocks,
blocks adjacent to a heading, and blocks at the file boundary SHALL NOT be flagged.
Severity: **warn**.

#### Scenario: prose directly above opening fence

- **WHEN** the line immediately before ` ``` ` is a non-blank prose sentence and the block
  renders a Visual
- **THEN** L14 reports a warning on the opening fence line

#### Scenario: blank line before fence

- **WHEN** a blank line separates the prose above from the ` ``` ` opening fence
- **THEN** L14 does not report any issue

#### Scenario: list-adjacent block

- **WHEN** the line before ` ``` ` is a list marker (`- `, `* `, `1. `)
- **THEN** L14 does not report any issue regardless of Visual content

---

### Requirement: CLI accepts a file path or stdin and emits gcc-format or JSON output

`feynman-lint` SHALL accept one or more Markdown paths or `-` for stdin, and report in
gcc-compatible format by default or as JSON with `--json` (an object for one file, an
array for several). Exit status SHALL be 0 without errors, 1 for errors (any issue with
`--strict`), or 2 for usage errors or an unreadable file. `--fix` SHALL apply autofix
in-place and requires file paths. `--explain` SHALL annotate each frame with its
token-cost breakdown without modifying the input.

#### Scenario: default gcc output

- **WHEN** `feynman-lint file.md` is run and the file has one L01 error
- **THEN** the CLI writes a gcc-format line to stdout and exits with code 1

#### Scenario: JSON output

- **WHEN** `feynman-lint --json file.md` is run
- **THEN** the CLI writes a JSON object with `file`, `passed`, and `issues` fields and exits
  with the appropriate code

#### Scenario: --strict promotes warnings to errors

- **WHEN** `feynman-lint --strict file.md` is run and the file has only L06 warnings
- **THEN** the CLI exits with code 1

#### Scenario: --fix repairs frames in-place

- **WHEN** `feynman-lint --fix file.md` is run
- **THEN** misaligned ASCII frames are repaired and the file is written back; exit 0

#### Scenario: Input from stdin

- **WHEN** `feynman-lint -` receives Markdown on stdin
- **THEN** it lints the input using the selected reporting format
- **AND** `feynman-lint --fix -` exits with usage status 2

#### Scenario: Token-cost explanation

- **WHEN** `feynman-lint --explain file.md` checks a file containing frames
- **THEN** it shows the cost breakdown for each frame and the file is unchanged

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

Autofix SHALL leave every line of a fence opened with a language tag unchanged, whether or not plain fences are processed. Plain ``` fences SHALL be processed only when the caller opts in, as `feynman lint --fix` does.

#### Scenario: code fence under --fix

- **WHEN** `feynman lint --fix file.md` runs on a file with a ```ts or ```bash fence containing box-drawing characters or arrows
- **THEN** the fence content is byte-identical after the run

#### Scenario: plain fence under --fix

- **WHEN** the same content sits in a plain ``` fence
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
