# Research on renderers for text diagrams

Check date: 2026-09-05. Scope: deterministic conversion of already extracted
facts into readable ASCII/Unicode text. The research does not prove that a model
can extract relations from arbitrary prose without errors.

## Decision

Do not add `beautiful-mermaid`, Graph::Easy, Dagre or ELK.js to the runtime.
In the current iteration, keep the explanation as instructions, concrete layout
samples and a check of the finished relations. A custom TypeScript renderer is a
considered alternative, not an accepted implementation requirement.
The final rationale and the perception research are collected in the
[main report](ascii-explanation-research.md).

The reasons relate to the product boundary:

- `package.json` sets Node `>=22.18.0` and has no runtime dependencies;
  `lib/lint/parser.ts` currently recognizes blocks that are already written, and
  does not extract relations from prose.
- Reliability must be checked after extraction: first an immutable
  `VisualSpec`/relation ledger with stable node IDs, direction, link label and
  an uncertainty flag, then layout and renderer. When direction is missing, the
  renderer must leave the link undirected or choose a table; it must not turn
  adjacency into causality.
- A possible future renderer could cover four forms: a short sequence,
  branching/shared hub, hierarchy and state flow. Cycles and self-loops need a
  separate orthogonal route around the node. The internal `width.ts` already
  gives a more suitable display width model for CJK, emoji, combining marks and
  ANSI than the external candidates that were checked.

An option for a future deterministic renderer:

```text
source facts → relation ledger / VisualSpec → deterministic grid layout
             → orthogonal routing → ASCII/Unicode canvas → semantic checks
```

If such a renderer is accepted, the layout must have a fixed traversal order and
a tie-break by ID; it must not
rely on a random seed. The checks must include: every node and label
appears exactly the expected number of times, every relation has a route, no route
passes through a box, lines have a consistent display width, and a repeated run
gives the same result. Golden cases should be taken from the cycles, fan-in/fan-out,
self-loop, duplicate labels and multiline labels below.

## Candidates

| Candidate                                                                              | Fact observed in the primary source                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Assessment for Feynman                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `beautiful-mermaid` (the likely current counterpart of the mentioned `pretty-mermaid`) | `renderMermaidASCII()` synchronously produces ASCII or Unicode; flow/state use grid + A*; there are sequence/class/ER/XY renderers. The package is MIT, but the manifest of version 1.1.3 contains `elkjs` and `entities`; the registry reports about 2.1 MB unpacked. README: ASCII Output — <https://github.com/lukilabs/beautiful-mermaid/blob/main/README.md#ascii-output>; package.json — <https://github.com/lukilabs/beautiful-mermaid/blob/main/package.json>                                                                                                                                                                                                                                   | The best reference for routing and fixtures, but the runtime dependency breaks zero-deps and it accepts Mermaid, not source prose. The ASCII part can be isolated only as separate maintenance/a fork. |
| Graph::Easy 0.76                                                                       | A Perl renderer for directed/undirected graphs, ASCII and Unicode boxart; supports edge labels, groups, loops and `textwrap: auto`/fixed width. Layout uses A* and a seed; the source `t/ascii.t` claims 451 checks, fixtures include self-loop and wrapping. The last CPAN release is 0.76 from 2016-06-06. README — <https://github.com/ironcamel/Graph-Easy/blob/master/README>; layout — <https://github.com/ironcamel/Graph-Easy/blob/master/lib/Graph/Easy/Layout.pm>; wrapping — <https://github.com/ironcamel/Graph-Easy/blob/master/lib/Graph/Easy/Node.pm>; tests — <https://github.com/ironcamel/Graph-Easy/blob/master/t/ascii.t>; CPAN release — <https://metacpan.org/release/Graph-Easy> | Close in function, but GPLv2 + Perl/setup are incompatible with a small MIT/Node-only runtime. The code cannot be ported without a separate licensing decision. The behavior is useful as a reference. |
| `@dagrejs/dagre`                                                                       | An MIT layout-only library for directed graphs; the source explicitly separates layout from rendering. The current registry package 3.1.1 has the runtime dependency `@dagrejs/graphlib` and about 1.4 MB unpacked. Tests cover edge labels, cycles and self-loop and return coordinates/points. README — <https://github.com/dagrejs/dagre/blob/master/README.md>; package.json — <https://github.com/dagrejs/dagre/blob/master/package.json>; cycle/layout tests — <https://github.com/dagrejs/dagre/blob/master/test/layout-test.ts>                                                                                                                                                                 | Not a renderer: wrapping, display-width, canvas, glyphs and semantic checks are still needed. It may be a future layout reference, but it should not be added for v1.                                  |
| `elkjs`                                                                                | Layout engine only: the official README says rendering/styling are not provided. `layout()` returns a `Promise`; npm package 0.12.0 has the dual license `EPL-2.0 OR GPL-3.0-or-later` and about 8.0 MB unpacked. README — <https://github.com/kieler/elkjs#readme>; package.json — <https://github.com/kieler/elkjs/blob/master/package.json>                                                                                                                                                                                                                                                                                                                                                          | Too heavy and does not cover a text renderer. In particular, it removes neither the source-prose ambiguity nor the Feynman display width requirements.                                                 |

`asciigraph` is not a serious candidate on its own: the official Go project
builds numeric line charts from `[]float64`, not node-edge diagrams with labels,
branching or a cycle. README: <https://github.com/guptarohit/asciigraph/blob/master/README.md>

## What was checked in the closest reference

`beautiful-mermaid` is useful precisely as a compact set of expected situations:

- `src/__tests__/ascii.test.ts` runs 44 ASCII and 22 Unicode golden files,
  and separately checks the ASCII/Unicode mode and the absence of diagonal lines.
- Fixtures show back-reference, self-reference, shared fan-in/fan-out and
  duplicate labels: <https://github.com/lukilabs/beautiful-mermaid/tree/main/src/__tests__/testdata/ascii>.
- `ascii-multiline.test.ts` checks node/edge/subgraph/sequence/class/ER
  multiline labels and long lines: <https://github.com/lukilabs/beautiful-mermaid/blob/main/src/__tests__/ascii-multiline.test.ts>.
- But the width implementation measures strings through JS `String.length` in
  `multiline-utils.ts` (<https://github.com/lukilabs/beautiful-mermaid/blob/main/src/ascii/multiline-utils.ts>)
  and stores the canvas as arrays of single-character strings in
  `canvas.ts` (<https://github.com/lukilabs/beautiful-mermaid/blob/main/src/ascii/canvas.ts>).
  This is an observed gap relative to `lib/lint/width.ts` (<../lib/lint/width.ts>):
  a ready-made renderer cannot be accepted as the source of truth for CJK/emoji/ANSI.
- The public ASCII API really does not call ELK layout, but `package.json`
  still declares `elkjs` and `entities`; this is an important difference between
  "an internal ASCII path without ELK" and "a package without runtime dependencies".

Graph::Easy has the needed ideas of auto-wrap and loop routing, but its layout
can be interrupted by a timeout and depends on a seed; it is a good list of edge
cases, not a contract for Feynman. Dagre and ELK are useful for comparing layout
semantics, but their coordinates alone do not prove that the ASCII output is correct.

## Limits and open questions

1. `pretty-mermaid` as an npm package currently does not resolve in a registry
   lookup (404); before discussing reuse, confirm that `beautiful-mermaid` is
   what is meant. Registry endpoint: <https://registry.npmjs.org/pretty-mermaid>
2. There is no formal source-prose grammar: how to tell a stated fact, a
   condition, an example and an unknown link apart. Layout code cannot
   solve this reliably; the IR and a set of examples/counterexamples
   must be fixed in the skill/eval.
3. The terminal width limit and the policy for non-wrappable multiline
   labels are not set. Before implementation, choose a wrap policy, a glyph mode
   (pure ASCII or Unicode by default) and the behavior on a route conflict.
4. The current linter checks the geometry and style of diagrams that already
   exist, but not semantic edge coverage. A new renderer needs a separate
   `VisualSpec → output` check, otherwise a green lint will not prove that
   relations are preserved.

Next step of the current iteration: fix the full set of source relations
and check finished diagrams from real deliveries. A custom canvas and router
will not remove the error of extracting meaning, and will add a requirement on
the execution environment of the native skill. They should be revisited only if
a need for deterministic layout is confirmed. No candidate code is ported into Feynman.
