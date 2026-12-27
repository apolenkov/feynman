# Changelog

All notable changes to this project are documented here.

## [Unreleased]

### Added

- Claude Code plugin: install from this repository with
  `/plugin marketplace add apolenkov/feynman` and
  `/plugin install feynman@feynman` (#38). The CLI and session hook stay
  Codex-only.

### Fixed

- The pre-push source guard skips local file checks only when no commit is sent,
  such as an up-to-date push or deletion. A push containing any outgoing commit
  must match the checked-out clean source, without hidden index flags.
- `feynman-lint` writes complete JSON, GCC and explanation output when stdout
  is a pipe; before, the process could exit before the output drained (#19).
- A failed read of the preferences file no longer resets it, so a disabled
  session hook stays disabled (#19).
- `install` and `uninstall` keep unrelated hooks, including empty groups and
  events, and an ordinary reinstall repairs a stale hook path (#19).
- `bootstrap` assembles the export in a staging directory next to the
  destination: a failed first export leaves no partial directory there, and
  `--force` keeps the previous export until the new one is complete and
  restores it if the replacement fails. Before, a failed copy left a partial
  directory that a retry did not repair (#19, #31).
- `examples --random` help says that it prints a preview; `examples --name`
  prints the full example (#19).
- `feynman lint --fix` leaves fenced blocks with a language tag, such as `ts`,
  `bash`, `mermaid` or `text`, unchanged; untagged fences are repaired as
  before (#44).
- The `install`, `bootstrap` and `doctor` banners print closed frames of equal
  width, and `feynman examples` prints one dash before the question (#45).
- `feynman-lint` counts `⌛` and the other characters with East Asian Width W
  or F in Unicode 17, such as `✅` and `🚀`, as two columns, as terminals draw
  them. A character followed by U+FE0F counts as two columns, so `😀️` and
  keycaps such as `1️⃣` are no longer three. A frame that is level on screen no
  longer gets L01, L08 or L09 errors, and `--fix` aligns it correctly. Frames
  padded for the old count now get the same errors and need realigning (#49).
- L02 reports a last `├──` at depth 2 or deeper that should be `└──`; before,
  another branch below with the same prefix hid it (#49).
- `feynman lint --fix` no longer inserts spaces inside a long junction shaft or
  splits `-→`, `--→` and `+-->`, and it keeps junction corners that already
  share a column. It no longer shifts the arrows of neighbouring one-arrow rows when it
  lines up junctions (#67).
- `feynman lint --fix` lines up fans with output arrows on two neighbouring rows,
  with arrows a space away from their junctions, and with an output row next to an
  unrelated arrow row. This includes arrows already level after uneven junctions,
  left as written since #67: their corners move and the arrows stay in place.
  Fans without room before an arrow, with output arrows on every row, or two fans
  sharing their arrow rows can stay uneven (#69).
- `feynman lint --fix` checks the repaired text again and refuses changes that
  would alter Markdown markup, keeping the whole file unchanged on refusal (#133).
- A repaired frame cannot turn literal text into headings, thematic breaks,
  reference definitions, tables or HTML blocks, including in nested lists
  and block quotes (#134).
- `feynman lint --fix` now accepts a literal warning such as
  `[WARN]: disk is full` inside a frame while still refusing actual Markdown
  reference definitions.

### Changed

- `feynman-lint` refuses `-` together with file paths, and `--fix` together
  with `--json`, `--strict` or `--explain`, with exit code 2.
- `feynman-lint -` refuses input larger than 16 MiB.
- Lint and autofix read `~~~` fences like backtick ones. Fences inside quotes
  or inside lists are left as written, even without a language tag. An
  unfinished nested fence cannot absorb unrelated text outside its container.
- The inventory, function and module registers of the 2026-12-06 quality audit are now
  assets of the `media-v1` release.
- Bounded-work regressions cover long bracket labels, flow arrows, frame
  enumeration, labeled connections and continuous prose (#14, #19).
- Lint rules are split into rule-family modules behind the same lint interface (#23).
- The shared TypeScript standard counts blank lines and comments toward the
  30-line function limit. This repository excludes both from its 300-line
  limit for implementation files.
- CI is disabled. The workflow runs the full suite on Ubuntu with Node 22
  and on macOS for manual runs. Node 24 and 26 on Ubuntu run types,
  build, tests, native checks and package smoke tests. Dependabot groups version
  updates on days 1 and 15, and handles security updates separately.
- Development dependencies are updated, including security fixes for fast-uri,
  minimatch and cross-spawn (#7, #34). The package still has no runtime
  dependencies.
- `docs/lint-rules.md` describes the L14 and L15 checks as the code runs
  them, and the public docs no longer name private paths or removed
  commands (#47).
- The showcase examples `service-migration` and `bug-isolation` use only the
  facts in their question and in the answer without feynman, and their notes
  are in English (#48).
- The README, the banner and the npm package description present feynman as an
  ASCII diagram linter. The explanation skill and the Codex session hook are
  marked experimental. Four documented comparisons with ordinary answers have
  not established an improvement under the stated acceptance gates.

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
