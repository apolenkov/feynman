## Why

`rules/feynman-contract.md` asks the agent for an "ASCII tree (+--)", but the parser looks for trees only by `├──` and `└──` (`lib/lint/parser.ts`). A tree drawn the way the contract says is not a diagram for the linter: no per-diagram rule runs on it, and `feynman lint` passes a tree that L03 or L06 would flag in the Unicode form.

## What Changes

The parser accepts `+--` as a tree branch next to `├──` and `└──`, in fenced blocks and in standalone blocks. `+--` must be followed by a space or a tab: `+-->` (a flow branch), `+---` (a table border), `+--x` and a bare `+--` do not count. One line check, `isAsciiTreeBranch` in `lib/lint/parser.ts`, serves both places. Tests cover both forms.

## Impact

Affects `lib/lint/parser.ts`, a new `tests/ascii-tree-contract.test.ts` and the `diagram-rules` spec (`diagram-lint` is at its size limit). A `+--` tree is now a diagram for the parser, so the rules that run on any diagram apply to it (L03 mixed arrows, for instance); the contract text does not change. Rules that look for the Unicode tree themselves still see only `├──` and `└──`: L02, L07 (Mermaid next to an ASCII tree), L13 and the tree exceptions in L11, L12 and L15, and the autofix. A tree drawn with `+--` next to a Mermaid block gets no L07. A line `+-- text` in a fence without a language is read as a tree, so a diff that adds an SQL comment with arrows in such a fence can now be linted as a diagram.

## Non-goals

- Making L02 (last child), L07 (Mermaid beside a tree), L13 (framed tree), the tree exceptions in L11, L12, L15 and the autofix understand `+--`. They check Unicode branches only; extending them needs its own change.
- Changing the contract to ask for `├──`.
