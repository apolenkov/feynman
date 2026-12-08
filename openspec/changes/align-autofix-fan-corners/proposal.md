# Line up fan corners next to output arrows

## Why

Since junction shafts are kept whole, `feynman lint --fix` leaves three kinds
of fan uneven: outputs on two neighbouring rows, arrows a space away from their
junction, and an output row next to an unrelated arrow row.

## What Changes

- An arrow separated from its junction by spaces stays in its column: the
  junction moves right into that space, keeping one space before the arrow.
- An arrow written against its junction moves right together with it when the
  fan has a row without an arrow and no arrow alignment is lost or undone.
- The rule "a row of an arrow group whose arrow follows the junction is never
  padded" is replaced by the two cases above.
- Behaviour change for one input: `a ──┤   → x` over `bbb ──┤ → x` was left
  as written and now has its corners lined up. It is what the arrow step makes
  of `a ──┤ → x` over `bbb ──┤ → x`, so the two cannot be told apart.

## Non-goals

- Lint rules, the arrow step and the definition of a flow arrow stay as they are.
- A row whose arrow stands before the junction and cannot move is not padded.
- Two output rows with no other row in the fan, such as `A ────┤──→ x` over
  `BB ────┤──→ yy`, stay as written.
- A fan stays as written when text stands between a junction and its arrow, or
  when moving an output row would bring its head within reach of a neighbour.

## Impact

Code: `lib/lint/align-rows.ts`.
