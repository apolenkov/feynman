## MODIFIED Requirements

### Requirement: autofix and the linter share one frame definition

Autofix and L08/L11/L12/L15 SHALL share the canonical frame definition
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

## ADDED Requirements

### Requirement: lint rules and autofix pair frame rows with one function

Every lint rule and autofix pass that pairs the opening and closing rows of a frame SHALL use `pairFrames` in `lib/lint/frames.ts`. An opening row SHALL pair with the nearest later closing row that has the same key, and a frame that starts inside a closed frame SHALL be skipped. Rules choose which rows open or close a frame, the key that pairs them, and which rows of a paired frame they check.

#### Scenario: a frame inside a frame

- **WHEN** a closed frame holds a nested frame and a row after the nested frame's closing row is wider than the opening row
- **THEN** L09 reports that row against the outer frame's opening row and reports nothing for the nested frame
