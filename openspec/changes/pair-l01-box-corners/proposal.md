## Why

L01 returned early when a Visual had no top corner, so a frame that kept its
content row and bottom border but lost the top row passed with two unmatched
bottom corners. The earlier attempt to pair every corner with the nearest
unmatched opener (#73) also changed how a bottom border closes the boxes above
it and was reverted in #75, so the gap stayed open.

## What Changes

Run L01 whenever a Visual has a top corner or any whole-row bottom border, and
report the bottom corners that have no opener above them. A tree branch such as
`└── item` is not a border and is never reported. The closure check itself stays
as it was before #73.

## Non-goals

- Reworking closure into nearest-unmatched-opener pairing. That behavior was
  proposed in #73 and reverted in #75; a later change would have to show it does
  not change existing golden cases.
- Treating content rows alone as a frame. Only a whole-row `└─…─┘` border starts
  the check.

## Impact

`lib/lint/rules.ts` (L01 entry condition and orphan reporting),
`lib/lint/frames.ts` (bottom-border row predicate), `docs/lint-rules.md`, and
`tests/lint.test.ts`. L01 diagnostic order, coordinates, and the width model are
unchanged.
