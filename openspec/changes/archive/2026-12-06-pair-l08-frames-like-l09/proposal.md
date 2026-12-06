## Why

L08 and L09 check the same frames but pair their rows differently. L09 closes a frame at the nearest later row whose `└` is under its `┌` and leaves an unclosed frame to L01. L08 closes a frame at the nearest later row holding `└` and `┘` in any column and checks the first unclosed frame to the end of the block. On the tracked Markdown files this gives one false L08 error: a list item of an archived spec names a `┌─…─┐` frame in inline code, and L08 measures the next line, which names `│`, as a row of that frame. Inside a frame that holds a nested frame, L08 closes the outer frame at the nested frame's closing row and does not check the rows after it.

## What Changes

- L08 pairs frames as L09 does: by the visual column of `┌` and `└`, closed frames only. Neither rule checks a frame with no closing row; L01 reports a `┌` with no `└` under it.
- A new test file, `tests/lint-frame-pairs.test.ts`, covers frame characters in prose, an unclosed frame and a row after a nested frame.
- `docs/lint-rules.md` says which frames L08 checks. The pairing requirement names the key of L08 and L09, and the frame-definition requirement names L13, which uses `iterateFrames`, instead of L08, which does not.

## Impact

Affects `lib/lint/frame-geometry.ts`, `tests/lint-frame-pairs.test.ts` and `docs/lint-rules.md`. On the 177 tracked Markdown files three L08 diagnostics go and none is added: the false one in `openspec/changes/archive/2026-06-02-add-diagram-lint-spec/specs/diagram-lint/spec.md` and two on the unclosed frame of `tests/fixtures/invalid-l01-unclosed-box.md`, which L01 reports. `--fix` output is unchanged on all 177 files.

## Non-goals

- L01, which matches single corners, not rows, and is left as it is. It also reports the two prose lines of that archived spec. A frame whose bottom corners sit on different rows, each under its top corner, satisfies L01 but has no closing row, so no rule reports it; before, L08 measured such a frame to the end of the block.
- The false L09 errors on two frames side by side with different heights, which L08 now repeats.
