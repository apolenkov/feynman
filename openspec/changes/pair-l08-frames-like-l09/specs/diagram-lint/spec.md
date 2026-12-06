## ADDED Requirements

### Requirement: L08 and L09 check the same closed frames

L08 and L09 SHALL check the same frames: a row holding `┌` and `┐` opens a frame that closes at the nearest later row holding `└` and `┘` whose `└` is at the visual column of its `┌`, and a frame that starts inside a closed frame is checked only as rows of that frame. A frame with no closing row SHALL be left to L01.

#### Scenario: frame characters in prose

- **WHEN** a line of prose names a `┌─…─┐` frame in inline code and a later line of a different width names `│`
- **THEN** L08 and L09 report nothing

#### Scenario: an unclosed frame

- **WHEN** a frame has no closing row and an inner row is wider than its opening row
- **THEN** L01 reports the frame, and L08 and L09 report nothing

#### Scenario: a row after a nested frame (L08)

- **WHEN** a closed frame holds a nested frame and a row after the nested frame's closing row is wider than the opening row
- **THEN** L08 reports that row against the outer frame's opening row

## MODIFIED Requirements

### Requirement: autofix and the linter share one frame definition

Autofix and L11/L12/L15 SHALL share the canonical frame definition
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
