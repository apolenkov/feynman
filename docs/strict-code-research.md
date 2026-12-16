# Strict TypeScript/Node standard

Research date: 2026-09-05. This is a source-backed implementation standard for
the TypeScript code in this repository. It records a recommended gate and the
remaining migration work; it does not certify the current checkout.

## Decision

Adopt `@typescript-eslint`'s type-aware strict configuration as the lint base,
then add a small project policy for ownership, input validation, exhaustiveness,
and module boundaries. Add the three TypeScript options that close the current
runtime and control-flow gaps: `noImplicitReturns`,
`noUncheckedSideEffectImports`, and `erasableSyntaxOnly`.

The immutability contract is about ownership. Core functions must not mutate
caller-owned data, public data parameters are deeply readonly, and state/flag
updates return a new value. A scanner may mutate a newly allocated result
buffer or a counter when that keeps the algorithm linear and the ownership is
obvious. This is a reviewable, named case; it is not permission to mutate an
input or to replace every `let` and loop mechanically.

Use guards and decoders at `unknown` boundaries, require exhaustive handling of
discriminated unions, and reject narrowing assertions and non-null assertions.
Keep iteration idiomatic to the algorithm: `map`/`filter`/`find` for value
transforms, `for...of` when an index is not needed, and an indexed or stateful
loop when it expresses early exit or a one-pass state machine.

This recommendation separates four kinds of evidence:

| Evidence                             | What it can establish                                                   |
| ------------------------------------ | ----------------------------------------------------------------------- |
| TypeScript and Node documentation    | Language, compiler, and runtime behavior                                |
| `typescript-eslint` documentation    | Preset and rule behavior; not a universal language standard             |
| Local commands and source inspection | The current checkout's gaps and compatibility                           |
| Project policy below                 | The stricter ownership and acceptance contract chosen for this codebase |

## Current baseline and gap

The observed source revision is `fa0d2d5521ae7f21576d8f67152a8cc9d69dc504`.
The worktree had unrelated in-progress changes when this note was prepared;
the observations below refer to committed source unless a command is named.

- [`tsconfig.json`](../tsconfig.json) already has `strict`, unused local and
  parameter checks, `noImplicitOverride`, `noFallthroughCasesInSwitch`, exact
  optional properties, unchecked indexed access, index-signature property
  checks, verbatim module syntax, and isolated modules.
- [`eslint.config.ts`](../eslint.config.ts) uses `flat/recommended` and
  `flat/recommended-type-checked`, with `projectService: true` and several
  useful local rules. It does not yet use the strict or stylistic type-checked
  presets. `no-param-reassign` is scoped to `lib/`, and the non-null rule is
  scoped to production paths rather than the whole first-party test surface.
- [`package.json`](../package.json) declares Node `>=22.18.0`, TypeScript
  `6.0.3`, ESLint `10.9.1`, and `@typescript-eslint` `8.69.0` in the installed
  tree. The package runs TypeScript source directly in development and builds
  JavaScript for distribution.
- The architecture puts pure parsing, linting, and state-model code under
  `lib/`, with Codex and filesystem I/O under `bin/adapters/` and hooks. See
  [`docs/architecture.md`](architecture.md). That boundary is the right place
  to enforce input ownership and static imports.

A read-only trial adding `strict-type-checked` and
`stylistic-type-checked` produced 301 diagnostics in the saved
`eval/strict-preset-baseline.json` artifact. The primary verified that the artifact has exactly 57 unique paths, matching
all 57 tracked first-party TypeScript files at that revision: 36 production
files and 21 test files, with no duplicates, omissions or extra paths. The largest groups were:

| Rule                        | Diagnostics |
| --------------------------- | ----------: |
| `no-non-null-assertion`     |         122 |
| `prefer-nullish-coalescing` |          40 |
| `prefer-optional-chain`     |          37 |
| `no-unnecessary-condition`  |          32 |
| `array-type`                |          30 |
| `prefer-regexp-exec`        |          23 |
| `prefer-includes`           |           8 |
| Other rules                 |           9 |

This inventory measures migration cost. It does not justify disabling the
rules or presenting the current configuration as strict.

The following read-only compiler probe passed on the current source:

```sh
npx tsc --noEmit \
  --noImplicitReturns \
  --noUncheckedSideEffectImports \
  --erasableSyntaxOnly \
  --allowUnreachableCode false \
  --allowUnusedLabels false
```

That pass is evidence of compatibility with these options at the installed
TypeScript version. It is not proof that the options are already part of CI or
that direct execution has been tested on the Node 22.18 floor.

## Proposed gate

The proposed gate is in [strict-code-gate.md](strict-code-gate.md).

## Why a functional plugin is not the gate

The maintained [`eslint-plugin-functional` rule documentation](https://github.com/eslint-functional/eslint-plugin-functional/tree/main/docs/rules)
describes `no-let` as disallowing mutable variables and `no-loop-statements` as
disallowing every `for`, `for...of`, `for...in`, `while`, and `do...while` loop.
Those are functional-programming style choices, not TypeScript or Node
requirements. Its own [`no-let` documentation](https://raw.githubusercontent.com/eslint-functional/eslint-plugin-functional/main/docs/rules/no-let.md)
allows a `let` in a classic loop only through an option, while its
[`no-loop-statements` documentation](https://raw.githubusercontent.com/eslint-functional/eslint-plugin-functional/main/docs/rules/no-loop-statements.md)
proposes `map` or `reduce` for all loops.

That package is not a current dependency. Its latest inspected changelog entry
was v10.0.0 (2026-06-03), which supports ESLint 10 and drops Node 18; peer
compatibility with this exact lockfile and Node 22.18 still needs a disposable
pilot. Do not add it just to obtain an immutable-looking score. If a future
pilot is useful, limit it to core ownership rules, run it against the parser's
linear paths, and reject any configuration that needs a broad ignore pattern or
forces needless copies.

## Rollout and acceptance

1. Retain the verified 57-path strict-preset inventory, then add
   `strict-type-checked` and `stylistic-type-checked` to the flat config. Keep
   the version pinned and review changes to these unstable presets on upgrades.
2. Add the three compiler options and make the probe above part of the normal
   `typecheck` command. Run it on Node 22.18 as well as the development version.
3. Fix assertion and nullability findings with guards and decoders. Convert
   mutable public data parameters to readonly contracts, and make state/flag
   updates copy-on-write. Keep named local algorithm buffers only where their
   ownership and linearity are clear.
4. Add the selected rules for assertions, errors, conditions, exhaustiveness,
   API boundaries, and `prefer-for-of`. Use no global rule-disable or path-based
   exemption for migration debt. An unavoidable external invariant must be
   isolated in a named adapter, documented at the line, and covered by a test.
5. Verify behavior with the repository's existing typecheck, ESLint, product
   linter, tests, coverage, docs check, package build, and release smoke test.

The implementation is ready to call strict when all of these denominators are
explicit and green:

| Acceptance denominator                                                                | Required result                                                                                                                         |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Every unique file in `tsconfig.json`'s include globs                                  | TypeScript and typed ESLint complete with zero errors and zero warnings                                                                 |
| Every first-party `.ts` file under `hooks/`, `lib/`, `bin/`, `scripts/`, and `tests/` | Zero non-null assertions and zero unsafe narrowing assertions; no path-wide suppression                                                 |
| Every function parameter in the exported/core ownership surface                       | Deeply readonly unless the parameter is a primitive, callback, or an explicitly owned mutable adapter value                             |
| Every exported production function                                                    | Explicit input and return contract; returned mutable data is either intentionally owned or copied                                       |
| Every incoming object/array at a core boundary                                        | Frozen-input or equivalent aliasing test proves it remains unchanged                                                                    |
| Every finite union or discriminated mode                                              | All cases handled, with unknown external values rejected or mapped explicitly                                                           |
| Every side-effect import and core dependency                                          | Import resolves, is statically visible, and has a documented adapter/hook purpose                                                       |
| Every loop changed during migration                                                   | Review records why a combinator is clearer or why the loop preserves one-pass/early-exit behavior; hot paths retain measured complexity |

## Unresolved questions

- The final configuration must publish its current unique-file denominator;
  new first-party files join the verified 57-path baseline rather than being
  omitted from the acceptance scope.
- The exact Node 22.18 runtime path and coverage command have not been exercised
  in this environment. Node 26 passing would not prove the floor.
- `@typescript-eslint` strict presets are intentionally unstable under semver;
  the repository currently uses caret ranges, so the release policy must decide
  whether exact dependency pins or a reviewed lockfile update are required.
- The adapter mutation sites named above require implementation work. This
  research note does not claim that the current source already satisfies the
  copy-on-write policy.
- A functional-plugin pilot would require package metadata and peer-dependency
  verification in an isolated temporary install. Until that evidence exists,
  it is a deferred experiment rather than a project gate.

## Primary sources

- [TypeScript `strict`](https://www.typescriptlang.org/tsconfig/strict.html),
  [compiler option reference](https://www.typescriptlang.org/tsconfig/),
  [narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html),
  [object and readonly types](https://www.typescriptlang.org/docs/handbook/2/objects.html),
  and [`satisfies`](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-9.html#the-satisfies-operator).
- `typescript-eslint` [shared configurations](https://typescript-eslint.io/users/configs/),
  [typed linting](https://typescript-eslint.io/getting-started/typed-linting/),
  [readonly parameters](https://typescript-eslint.io/rules/prefer-readonly-parameter-types/),
  [unsafe assertions](https://typescript-eslint.io/rules/no-unsafe-type-assertion/),
  [non-null assertions](https://typescript-eslint.io/rules/no-non-null-assertion/),
  and [switch exhaustiveness](https://typescript-eslint.io/rules/switch-exhaustiveness-check/).
- Node 22.18 [TypeScript modules](https://nodejs.org/download/release/v22.18.0/docs/api/typescript.html),
  [ES modules](https://nodejs.org/download/release/v22.18.0/docs/api/esm.html),
  and [CLI/test options](https://nodejs.org/download/release/v22.18.0/docs/api/cli.html).
- `eslint-functional` [rule sources](https://github.com/eslint-functional/eslint-plugin-functional/tree/main/docs/rules)
  and [changelog](https://raw.githubusercontent.com/eslint-functional/eslint-plugin-functional/main/CHANGELOG.md).

Release-note classification is also checked against [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/): breaking footers and the `!` marker carry the breaking signal, `BREAKING-CHANGE` is an equivalent footer token, and commit types are case-insensitive. These checks correct observed classification and history-preservation defects; they do not add a new release format.

## Implementation decisions

The project adopted both complete presets, the listed compiler checks and
additional ownership/error rules in the strengthened acceptance contract.
The lockfile remains the reproducible dependency boundary: `npm ci` is required,
and dependency updates must review effective rule changes and pass the sentinel
suite. No functional-plugin dependency was introduced. A narrowly scoped AST
mutation guard complements readonly contracts without making every loop illegal.
The historical floor-runtime runs do not validate the changed source; final
Node 22.18 checks and an updated inventory remain required.
