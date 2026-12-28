# Changelog

All notable changes to this project are documented here.

## [Unreleased]

- Reject non-UTF-8 files without rewriting their bytes; preserve the UTF-8 BOM during repair.

## 2.2.0 - 2026-12-27

Run `feynman lint a.md b.md` to check several files at once.
Use `--fix` to align diagrams without rewriting code blocks with a language tag.
If a repair would change Markdown structure, the file stays untouched.
Review any frames you padded by hand around emoji.

### Added

- Use `--json` with several files to get an array of reports.
- Install the experimental skill in Claude Code with `/plugin marketplace add apolenkov/feynman`, then `/plugin install feynman@feynman`. The session hook still requires Codex.
- The npm package includes TypeScript declarations.

### Fixed

- Repairs keep arrow shafts intact and align more branching diagrams.
- Reinstalling repairs stale hook paths and preserves unrelated hooks.
- Piped reports now reach the reader in full, even for large files.
- A failed settings read leaves your preferences alone.
- If a bootstrap export fails, you can retry without cleaning up a partial copy.
- A frame can contain literal text such as `[WARN]: disk is full` without blocking repair.

### Changed

- **Run lint again.** Files that passed 2.1.1 can now fail in CI. For L01, add the missing top border above unmatched bottom corners. For L02, use `└──` instead of `├──` for the last child in a deep tree.
- **Check fenced diagrams.** Lint no longer checks or repairs them in block quotes or when the opening fence shares a line with a list marker. Lint still checks diagrams indented below a list item, and `--fix` can rewrite them.
- **Check your scripts.** Use stdin (`-`, up to 16 MiB) or paths. Mixing them gives exit code 2. Run `--fix` separately from `--json`, `--strict` and `--explain` to avoid the same error.
- **Check repairs.** Only `.md` and `.markdown` files are edited. For other extensions, `--fix` prints a warning and skips the file without failing. If a repair is unsafe, lint skips that file, finishes the others and exits with code 2.
- **Check alignment.** Emoji such as ✅ and 🚀 now count as two columns. A keycap such as 1️⃣ takes two instead of three. Run lint again and review the diff after `--fix`.
- The linter recognizes tilde fences as well as backticks.
- The experimental skill now asks the agent to list the facts before drafting an answer.

## 2.1.1 - 2026-09-08

### Fixed

- Native skill settings invoke only an already installed local CLI. They do not
  use a remote package runner, install or update code, or write state directly.
- Manual publishing rejects a release tag that points to a different source
  commit before changing a GitHub release or publishing to npm.

## 2.1.0 - 2026-09-06

### Fixed

- SessionStart bookkeeping cannot overwrite a concurrent preference change.
  The advisory injection counter is stored separately from user preferences.
- Settings and state writes preserve the previous file when a staged write or
  rename fails. Install backs up corrupt state and rejects malformed hook shapes.
- Install and uninstall preserve unrelated hooks with similar script names.
- Generated hook commands treat paths with quotes, spaces and dollar signs
  literally, including after bootstrap export and repeated installation.
- Bootstrap exports the complete CLI and core runtime. `--force` only replaces
  owned exports and refuses symlinks and protected directories.
- Autofix preserves text in damaged frames instead of deleting unbordered
  content. Frames with ambiguous non-empty rows are left for manual repair,
  including when L11/L15 conversion or fenced processing is requested.
- Invalid state commands no longer bootstrap or repair state before failing.
- Unknown output styles cannot resolve inherited object properties.
- SessionStart ignores malformed event shapes before creating local state.
- ASCII explanations retain relation types, direction, conditions, explicit
  absences, uncertainty and exhaustive scope. Compact layouts preserve complete
  labels, aligned table columns and readable hierarchy branches.
- Native skill loading uses the exact catalog path, including repeated directory
  components, without filesystem discovery or setup actions.

### Changed

- The native skill explains structures directly from its packaged instructions;
  CLI state operations apply only to explicit settings requests.
- Core input contracts are readonly. Core lint checks use TypeScript type
  information and reject outer dependencies, dynamic loading and ambient I/O.
- Type-aware lint now covers CLI, hooks, automation and tests as well as core
  modules; warnings fail the gate.
- A pinned Prettier version enforces source/configuration formatting in local
  CI and GitHub Actions. Diagram strings and Markdown spacing are preserved.
- Workflow actions use verified commit pins, release rehearsals have read-only
  permissions, and publication reuses the artifact validated by CI.
- The complete local gate also runs in CI on Node 22, 24 and 26; it now compares
  two clean package builds and reports production files missing from LCOV.
- ASCII evaluation records a frozen 67-call suite, including native skill,
  installed-hook and baseline arms, settings and suppression cases. Independent
  readers reconstruct diagrams before receiving hidden questions and source
  facts; tool activity and rendered alignment have separate acceptance gates.
- The mixed-script rule no longer loads package metadata during module import;
  regression tests preserve acceptance of all published package identifiers.

## 2.0.0 - 2026-09-01

### Breaking changes

- feynman is now Codex-only. Retired client adapters, hook manifests, skills,
  and target-selection commands are no longer shipped. Use `feynman state` or
  `feynman status` to manage the one supported local runtime.

### Changed

- Codex ships as a native marketplace skill; the explicit installer remains the
  supported way to register its `SessionStart` hook.
- Native-plugin metadata and the skill description now cover visual
  architecture, flows, trees, comparisons, priorities, and status. The skill
  invokes the packaged CLI through `npx`, so it has no global-binary
  prerequisite.
- The supported Node.js baseline is now 22.18 or newer, matching Node's stable
  built-in TypeScript support and the current ESLint runtime requirement.
- Development tooling was refreshed to current compatible releases. TypeScript
  stays on 6.0.x until `typescript-eslint` officially supports TypeScript 7.
- CI is read-only, no longer self-merges pull requests, and retains package and
  coverage artifacts instead of committing generated badge data. The coverage
  gate measures application source rather than optional test-harness probes.

### Fixed

- Package builds accept both npm 11 and npm 12 `npm pack --json` output.
- Release smoke checks use an isolated npm configuration, so workstation-level
  npm policies cannot invalidate a clean-consumer verification.
- `SessionStart` now increments only a valid local injection counter and
  recovers safely from malformed counter values.
- Release bumping requires explicit `--commit`, `--tag`, and `--push` flags.
- Changelog generation promotes a maintained `[Unreleased]` section instead of
  duplicating history when legacy git tags are incomplete.
- npm publication now uses GitHub OIDC Trusted Publishing rather than a
  long-lived repository token.

---

Releases 1.4.0 and earlier: [changelog-earlier.md](https://github.com/apolenkov/feynman/blob/main/docs/changelog-earlier.md).
