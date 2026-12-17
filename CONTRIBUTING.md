# Contributing to feynman

feynman is a focused Codex plugin. Small, test-backed pull requests are
welcome.

## Setup

```bash
git clone https://github.com/apolenkov/feynman.git
cd feynman
npm ci
npm run ci
```

`npm install` registers git hooks through [lefthook](https://lefthook.dev/): staged
TypeScript, Markdown, JSON, JSONC and YAML are format-checked, staged Markdown is
linted, staged TypeScript is linted and spell-checked, typecheck and naming checks
run before commit, [Conventional Commits](https://www.conventionalcommits.org/)
are enforced by commitlint, and all local checks and tests run before push.

Use Node.js 22.18 or newer. Tests use Node's built-in `node:test` runner.
Lint changed documentation with `npm run lint -- <files>`.

`npm run eslint` analyzes TypeScript types in application code, automation and
tests and accepts no warnings. Parse external JSON as `unknown` and validate
the fields used by production code. Test assertions may inspect parsed fixtures
as records of unknown values. Test registration from `node:test` is owned by the
runner; its exact declarations are allowed by the floating-Promise rule. Other
asynchronous helpers must be awaited or handle rejection.

The size gate covers implementation TypeScript in `bin/`, `hooks/`, `lib/` and
`scripts/`. It skips declaration files, tests, blank lines and comment-only lines.
The limits are 300 lines per file and 50 per function. Nested functions count
both independently and within their enclosing function.

Local mutation in the same files is an exception too: `let`, `var`,
assignment, `++` and `--`, `delete`, and calls of array, map, set and builder
mutators are reported by `feynman/no-local-mutation`. Only a function whose
name ends in `main`, outside `lib/`, may set `process.exitCode`.

A reviewed exception is a directive at the code it covers, with the reason and
the protecting suite after `--`:

- a long function: `/* eslint-disable-next-line max-lines-per-function -- <reason> Test: tests/<name>.test.ts. */`
  directly above it;
- a long file: `/* eslint-disable max-lines -- <reason> Test: tests/<name>.test.ts. */`
  at the top and `/* eslint-enable max-lines */` at the end;
- local mutation: `/* eslint-disable feynman/no-local-mutation -- <reason> Test: tests/<name>.test.ts. */`
  directly above the function and `/* eslint-enable feynman/no-local-mutation */`
  directly below it. A nested function with its own mutation is named in the
  reason of the enclosing pair.

A directive covers everything between it and its enable, at any length, so a
reviewer checks that a pair surrounds only the function or file its reason
names and that new mutation or growth inside it is intended.

ESLint rejects a directive without a reason, a disable without its enable and a
directive that no longer suppresses anything, so remove the directive when the
code falls within the limit or stops mutating. Adding or widening a directive is
the explicit review point.

Template interpolation permits numbers for diagnostic counts, but rejects
implicit conversion of nullable values, booleans and arbitrary objects.
Non-null assertions are forbidden in the CLI, hooks, automation and state core;
parser index assertions must follow a checked bound. Local algorithm buffers
may mutate; exported defaults and registries are frozen and core inputs are
readonly. The import graph is checked for cycles as well as ownership violations.

Run `npm run format` to apply the pinned Prettier version to TypeScript, module
configuration, Markdown, JSON, JSONC and YAML. `npm run format:check` verifies the
same scope in local CI and GitHub Actions. Markdown diagrams and intentional lint
fixtures retain their exact spacing and are checked by the product linter instead.
Embedded-language formatting is disabled so template-string content is not
rewritten. Archived change records are historical and excluded from formatting.

## Where changes belong

- `rules/` — the Codex-facing Contract and Intensity blocks.
- `bin/feynman.ts`, `bin/feynman-lint.ts` — CLI entry points.
- `bin/commands/` — CLI use cases.
- `bin/adapters/` — Codex configuration, hook construction, and filesystem boundaries.
- `bin/cli/` — CLI presentation only.
- `hooks/` — Codex event adapter.
- `lib/state/` — state model and pure rule parsing; no filesystem access.
- `lib/lint/` — lint core, including the parser, diagnostics, and reporter.
- `scripts/` — evaluation automation and release automation, by operation.
- `plugins/feynman/` — native Codex and Claude Code manifests and shared skill.
- `tests/` — behavior and structural tests.
- `docs/`, `CONTEXT.md`, `openspec/specs/` — architecture and requirements.

Keep dependencies pointing inward as described in
[`docs/architecture.md`](docs/architecture.md). Do not add compatibility
adapters for other assistants or IDEs.

## Pull request checklist

- [ ] `npm run ci` passes.
- [ ] Any new or changed `eslint-disable` directive is listed in the PR with its reason.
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
including build, docs, packaging, and coverage. Release ownership and the
GitHub-to-npm flow are documented in [docs/release.md](docs/release.md).
The gate compares two clean tarballs; do not edit source or install dependencies
while it runs. Coverage scope and missing files are reported explicitly;
see [docs/coverage.md](docs/coverage.md). Live explanation evaluation is separate
from CI and is described in [evals/README.md](evals/README.md).

Security issues must be reported privately as described in
[SECURITY.md](SECURITY.md).
