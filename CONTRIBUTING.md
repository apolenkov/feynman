# Contributing to feynman

feynman is an ASCII diagram linter for Markdown with an experimental
visual-explanation skill and a Codex session hook. Small, test-backed pull
requests are welcome.

## Setup

Use Node.js 22.18 or newer. Install Gitleaks before running tests or committing.
Download the archive for your system from the
[pinned Gitleaks 8.30.1 release](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)
and compare the SHA-256 digest with its release manifest and the table below.
Use `shasum -a 256 <archive>` on macOS or `sha256sum <archive>` on Linux. Extract
it only after the digest matches, place the `gitleaks` binary on `PATH`, and check
that `gitleaks version` reports `8.30.1`.

| Archive                               | SHA-256                                                            |
| ------------------------------------- | ------------------------------------------------------------------ |
| `gitleaks_8.30.1_darwin_arm64.tar.gz` | `b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5` |
| `gitleaks_8.30.1_darwin_x64.tar.gz`   | `dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709` |
| `gitleaks_8.30.1_linux_arm64.tar.gz`  | `e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080` |
| `gitleaks_8.30.1_linux_x64.tar.gz`    | `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb` |

```bash
git clone https://github.com/apolenkov/feynman.git
cd feynman
npm ci
npm ci --prefix tools/codex --ignore-scripts
PATH="$PWD/tools/codex/node_modules/.bin:$PATH" npm run ci
```

`npm run ci` and the pre-push hook run the native checks, which need the pinned
Codex CLI on `PATH`: keep `tools/codex/node_modules/.bin` on `PATH` when you push.

`npm install` registers git hooks through [lefthook](https://lefthook.dev/): staged
TypeScript, Markdown, JSON, JSONC and YAML are format-checked, staged Markdown is
linted, every staged file is checked by ESLint (code rules and the folder
structure), staged TypeScript is spell-checked, typecheck and naming checks run
before commit, [Conventional Commits](https://www.conventionalcommits.org/)
are enforced by commitlint. The pre-commit hook also scans staged changes for
secrets with the pinned Gitleaks binary.

Before push, the hook verifies the checked-out commit and raw tracked file bytes,
then runs formatting, lint, types, Markdown, spelling, layers, naming, standard
hashes, unused code, duplicates and both test lanes. It verifies the source
again after the checks. Run the full `npm run ci` separately before requesting
review: it additionally checks dependencies, workflow syntax, coverage, package
reproducibility and release packaging. Do not edit the worktree during checks.

Tests use Node's built-in `node:test` runner.
Lint changed documentation with `npm run lint:diagrams -- <files>`.
The repository language is English: `tests/repository/cyrillic-exceptions.test.ts` fails when a
tracked file carries Cyrillic outside `*.ru.md` translations and the exception list of data
paths, where each path states its reason.

`npm run eslint` analyzes TypeScript types in application code, automation and
tests and accepts no warnings. Parse external JSON as `unknown` and validate
the fields used by production code. Test assertions may inspect parsed fixtures
as records of unknown values. Test registration from `node:test` is owned by the
runner; its exact declarations are allowed by the floating-Promise rule. Other
asynchronous helpers must be awaited or handle rejection.

A function has at most 30 lines in all TypeScript, tests included; blank and
comment lines count. Nested functions count both independently and within their
enclosing function. An implementation file in `bin/`, `evals/`, `hooks/`,
`lib/` or `scripts/` has at most 300 lines, not counting blank and comment-only lines.

Local mutation in the same files is an exception too: `let`, `var`,
assignment, `++` and `--`, `delete`, and calls of array, map, set and builder
mutators are reported by `feynman/no-local-mutation`. Inside a loop (`for`,
`for…in`, `for…of`, `while`, `do…while`) the rule itself accepts only state
the enclosing function owns: reassigning a `let` or `var` binding the same
function declares (a cursor or a counter) and mutating directly, not through a
field or an element, through a binding the same function created from an array
or object literal or an accepted `new` expression (an accumulator). An accepted
`new` expression names `Array`, `Map`, `Set`, `WeakMap` or `WeakSet` by a plain
name the file does not redefine, or a numeric array (`ArrayBuffer` or a typed
array) with a numeric literal size or no arguments; every other constructor
call, aliased constructor or computed size stays reported until a reviewed
entry names its reason. Everything else stays reported: a parameter, a loop element
of a caller's collection, an alias of a value the function did not create,
module-level state or `process`, and any mutation outside a loop, still
require the reviewed entry below.
Only a function whose name ends in `main`, outside `lib/`, may set
`process.exitCode`.

Inline `eslint-disable` comments are forbidden across the repository. A reviewed
local-mutation exception is recorded in `local-mutation-exceptions.json` next to
`eslint.config.ts` with `{ file, owner, reason, test }`, scoped strictly to the
named `owner` function in `file`:

- `file` — repository-relative path to the implementation file;
- `owner` — exact path of one function in that file: `arrowStart` for a function of
  the module, `createSettler.settle` for one declared inside it, `Other#run` or
  `createFrameReader.#next` for a method, property or accessor;
- `reason` — concrete explanation of why local mutation is retained there;
- `test` — path to the protecting test file in `tests/`.

An entry covers only the named function and its anonymous callbacks, so a reviewer checks that new mutation
inside that function is intended and does not leak to sibling functions.

Automated tests in `tests/repository/eslint-exceptions.test.ts` reject duplicate entries,
missing reasons or test paths, and stale entries whose file no longer triggers
`feynman/no-local-mutation` without that owner, so remove the entry when the
function stops mutating. Adding or changing an entry is the explicit review
point.

Template interpolation permits numbers for diagnostic counts, but rejects
implicit conversion of nullable values, booleans and arbitrary objects.
Non-null assertions are forbidden in the CLI, hooks, automation and state core;
parser index assertions must follow a checked bound. Local algorithm buffers
may mutate; exported defaults and registries are frozen and core inputs are
readonly. The import graph is checked for cycles as well as ownership violations.

Run `npm run format:write` to apply the pinned Prettier version to TypeScript, module
configuration, Markdown, JSON, JSONC and YAML. `npm run format` verifies the
same scope in local CI and GitHub Actions. Markdown diagrams and intentional lint
fixtures retain their exact spacing and are checked by the product linter instead.
Embedded-language formatting is disabled so template-string content is not
rewritten.

## Where changes belong

- `rules/` — the Codex-facing Contract and Intensity blocks.
- `bin/feynman.ts`, `bin/feynman-lint.ts` — CLI entry points.
- `bin/commands/` — CLI use cases.
- `bin/adapters/` — Codex configuration, hook construction, and filesystem boundaries.
- `bin/cli/` — CLI presentation only.
- `hooks/` — Codex event adapter.
- `lib/state/` — state model and pure rule parsing; no filesystem access.
- `lib/lint/` — lint core: the entry points, parser, diagnostics, and reporter; `syntax/` (fences, boxes, arrows), `checks/` (rules), `fix/` (autofix passes).
- `scripts/checks/` — repository checks and the pull request title rules.
- `scripts/release/` — package build, version bump, changelog and package verification.
- `scripts/lib/` — helpers shared by more than one of these folders.
- `evals/runner/` — the evaluation runners and judge tools.
- `plugins/feynman/` — native Codex and Claude Code manifests and shared skill.
- `tests/` — behavior and structural tests, in folders that follow the code; shared data in `tests/fixtures/`, shared code in `tests/helpers/`.
- `docs/`, `CONTEXT.md`, `openspec/specs/` — architecture and requirements.

Keep dependencies pointing inward as described in
[`docs/architecture.md`](docs/architecture.md). Do not add compatibility
adapters for other assistants or IDEs.

## Pull request checklist

- [ ] `npm run ci` passes.
- [ ] Any new or changed entry in `local-mutation-exceptions.json` is listed in the PR with its reason.
- [ ] Changed behavior has a focused test.
- [ ] Changed documentation passes `npm run test:docs` and product lint.
- [ ] User-facing behavior is reflected in `README.md`.
- [ ] Commit uses Conventional Commits.
- [ ] The PR explains ownership or boundary changes when architecture is involved.

## Rules authoring

The `SessionStart` hook injects `rules/feynman-contract.md` on Codex session
events (`startup`, `resume`, `compact`, `clear`). Keep the Contract declarative,
precise, and within the per-Intensity size budget. Use the terms in
[CONTEXT.md](CONTEXT.md).

## Testing and release

Run `npm test` for the fast suite and `npm run ci` for the complete gate,
including build, docs, packaging, and coverage. The fast suite is hermetic
and never skips; checks that need the pinned Codex CLI or the network to the
pinned actionlint release live in `tests/**/*.check.ts` and run through
`npm run test:native` and the coverage gate. A test that runs a real `git`
process must use `gitFixtureEnvironment` or `withGitFixtureEnvironment` from
`tests/helpers/git-environment.ts`: inherited `GIT_*` variables would point it
at this repository. Release ownership and the
GitHub-to-npm flow are documented in [docs/release.md](docs/release.md).
The gate compares two clean tarballs; do not edit source or install dependencies
while it runs. Coverage scope and missing files are reported explicitly;
see [docs/coverage.md](docs/coverage.md). Live explanation evaluation is separate
from CI and is described in [evals/README.md](evals/README.md).

Security issues must be reported privately as described in
[SECURITY.md](SECURITY.md).
