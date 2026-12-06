## Why

`rules/feynman-contract.md` asks the agent for an "ASCII tree (+--)", but the parser looks for trees only by `├──` and `└──` (`lib/lint/parser.ts`). A tree drawn the way the contract says is not a diagram for the linter: no rule runs on it, and `feynman lint` passes a tree that L03 or L06 would flag in the Unicode form.

## What Changes

The parser accepts `+--` as a tree branch next to `├──` and `└──`, in fenced blocks and in standalone blocks. `+-->` (a flow branch) and `+---` (a table border) do not count. One line check, `isAsciiTreeBranch` in `lib/lint/parser.ts`, serves both places. Tests cover both forms.

## Impact

Affects `lib/lint/parser.ts`, a new `tests/ascii-tree-contract.test.ts` and the `diagram-rules` spec (`diagram-lint` is at its size limit). A document with a `+--` tree now gets the rules that already apply to Unicode trees; the contract text does not change.

## Non-goals

- Making rules L02 (last child) and L13 (framed tree) understand `+--`. They check Unicode branches only; extending them needs its own change.
- Changing the contract to ask for `├──`.
