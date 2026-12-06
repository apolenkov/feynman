## Why

The linter and `feynman lint --fix` read Markdown fences with different rules. Autofix follows CommonMark; the linter recognises only a fence of exactly three backticks whose tag is a single word. A ```` ````markdown ```` block, a ```` ``` ts ```` block or a ```` ```c++ ```` block is checked by one and skipped by the other, so `lint` can report a problem that `--fix` never touches. The parser also splits lines at CR, LF and CRLF while L14 and L07 split only at LF, so in a file with CR line endings their line numbers disagree with the parser.

The npm package ships every file under `docs/`: research notes, evaluation reports, planning documents and decision records. A user of the CLI needs only the lint rules reference that lint output links to.

Examples are linted in default mode, so a warning in an example passes the documentation gate. Two research documents linked from the README are written in Russian while the rest of the public documentation is in English. Several size exceptions explain themselves with internal step codes (R04, R05, R08, R11, R18, S03) that a reader cannot look up. One test file name, `hook_sanity.test.ts`, breaks the kebab-case convention of the other tests.

Commit 1fb1989, made by a test fixture, and its revert ff2a123 sit in the release history of v2.1.0 and v2.1.1 without a written account.

## What Changes

- A new module, `lib/lint/fences.ts`, holds the one fence model and line splitting. The parser, L14, L07 and every autofix pass use it. The linter reads blocks of four or more backticks and skips any block with a non-empty tag, as autofix does. A property test checks that lint and `--fix` find the same blocks.
- The package ships `docs/lint-rules.md` and no other file from `docs/`.
- The documentation gate lints `examples/` with `--strict`.
- The two research documents are translated into English, with the same content.
- Size exception reasons use plain words instead of step codes; `tests/hook_sanity.test.ts` becomes `tests/hook-sanity.test.ts`.
- `docs/release.md` records what the history shows about 1fb1989 and ff2a123 and the fixes that followed.

## Impact

Affects `lib/lint/` (`fences.ts`, `parser.ts`, `rules.ts`, `flow-rules.ts`, `autofix.ts`, `align-rows.ts`), `package.json`, `scripts/build-package.ts`, `scripts/check-docs.ts`, their tests and the registries in `tests/fixtures/`, and documents in `docs/`. Lint output on all tracked Markdown files is unchanged. The fence rule moves from `diagram-lint` to a new capability, `markdown-blocks`, because it now governs the linter and autofix alike.

## Non-goals

- Merging the frame detection of `frames.ts`, `frame-geometry.ts`, `frame-economy.ts` and `autofix.ts`.
- Changing which status markers or scripts the linter recognises (L10, L15).
- Replacing or narrowing the size and mutation registries.
- Moving research, evaluation or planning documents out of the repository, or editing archived OpenSpec changes.
- Fetching `actionlint` from `PATH` instead of downloading it.
- A new evaluation of the skill.
- Rewriting Git history.
