# Changelog

All notable changes to this project are documented here.

## [Unreleased]

### Added

- Claude Code plugin: install from this repository with
  `/plugin marketplace add apolenkov/feynman` and
  `/plugin install feynman@feynman` (#38). The CLI and session hook stay
  Codex-only.

### Fixed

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

### Changed

- Lint work on long input no longer grows quadratically or faster:
  bracket-label and flow-arrow matching (#14), frame enumeration, labeled
  connections and continuous prose (#19). Parse, lint and autofix results are
  unchanged on 280,000 generated inputs (#14).
- Lint rules are split into rule-family modules; output is unchanged (#23).
- Implementation functions are limited to 50 lines and files to 300. Each
  exception is an ESLint directive with its reason next to the code (#29, #62).
- CI runs the full gate on Node 22, 24 and 26 on Ubuntu and on Node 22 on
  macOS (#40). Dependabot checks monthly and opens one grouped pull request
  (#11, #17).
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
  marked experimental, with the results of three comparisons with ordinary
  answers (#51).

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

## 1.4.0 - 2026-05-25

### Features

- **L15 — homogeneous frame → plain format** (`--fix` + lint warn):
  Frames whose inner lines are ALL the same content type (key:value pairs,
  bullet list, or plain prose) are automatically converted to lightweight
  plain text. The frame structure adds no information when content is
  homogeneous — removing it saves border/padding characters.
  - k:v frames → `key: value` lines
  - bullet frames → `- item` lines (bullet chars normalized to `-`)
  - prose frames → plain lines; titled top (`┌─ Title ─┐`) becomes a heading
  - Excluded: complex frames (nested trees, arrows, embedded tables),
    status frames (state markers `←` / `✓`/`✗` — handled by L11),
    and frames with a single inner line (too ambiguous).
  - Idempotent: double-pass produces identical output.
  - Conservative: `convertL15` is opt-in. `--fix` enables it; stop-hook does
    not (consistent with L11 conservative-first policy).
  - L11 and L15 coexist: when both flags are on, L15 converts non-status
    frames to plain; L11 still converts status frames to dot-leader.

### Upgrade notes

No breaking changes. `feynman-lint --fix` now enables L15 in addition to
L11 and the four 1.3.0 patterns. Stop-hook remains conservative (does not
enable L15). If you call `autofix()` programmatically, pass
`{ convertL15: true }` to opt in.

## 1.3.0 - 2026-05-25

### Features

- **`--fix` expanded to 4 autofix patterns** (conservative-first heuristics,
  idempotent, ±3 column guard on all positional patterns):
  - **Pattern D** — frame alignment now handles titled tops (`┌─ Title ─┐`).
    Width is computed from the full visual width of the top bar (including the
    title) instead of a dash count. Bottom bar is always plain `└─…─┘`.
  - **Pattern A** — arrow column alignment: consecutive lines each containing
    exactly one `→` / `-->` / `──>` are padded so all arrows start at the
    same visual column.
  - **Pattern B** — junction fan alignment: consecutive lines each containing
    exactly one `──┐` / `──┤` / `──┘` connector are padded so all connectors
    start at the same column.
  - **Pattern C** — separator length normalization: all `─`-only lines (≥3
    chars) in the document are normalized to the document-maximum length when
    ≥2 such lines are present.
- All patterns skip fenced code blocks (unless `--processFenced` is set) and
  frame border/inner lines to prevent cross-pattern interference.

### Upgrade notes

No breaking changes. Stop-hook (`feynman-session-start`) calls `autofix()`
with conservative defaults (`processFenced: false`, `convertL11: false`) — all
four patterns fire automatically at session-start. The ±3 column guard and ≥2
consecutive-lines requirement prevent false positives on unrelated prose.

## 1.2.1 - 2026-05-25

### Fixes

- OpenCode `rules.md` is now correctly emptied when feynman is disabled
  (`/feynman off`), and re-written at the correct intensity after
  `/feynman lite|full|ultra`. Previously `installOpenCodeTarget` ignored
  the `enabled` field in `state.json`, leaving stale rules in the file
  OpenCode reads at startup.
- `feynman` skill (SKILL.md) gains step 2b: after any state change, calls
  `feynman install --target opencode` to propagate the new state into
  `rules.md`. This step is a no-op for claude/codex targets (the file
  only exists for opencode).

## 1.2.0 - 2026-05-25

### Features

- **OpenCode target**: `feynman install --target opencode` injects the
  ASCII-diagram rules via OpenCode's native `instructions[]` array in
  `~/.config/opencode/opencode.json`. No hook required — OpenCode reads
  the rules file at startup.
- `--target all` (or `--target *`) installs all three targets: claude,
  codex, and opencode. `--target both` retains its legacy meaning
  (claude + codex only).
- `feynman doctor --target opencode` performs a 5-point diagnostic.
- `feynman uninstall --target opencode` removes the rules path from
  `instructions[]` and cleans up the `.feynman/` directory.

### Internal

- `TargetAdapter` interface introduced — `install`, `uninstall`, and
  `doctor` are now dispatched through a typed adapter map. Eliminates the
  if/else ternary per target in the CLI.

## 1.1.1 - 2026-05-22

### Fixes

- Lint engine now understands the sequence-message arrows shipped in 1.1.0.
  L03 recognizes `->>` (sync) and `-->>` (return) as a single `seq-msg` family,
  so a sequence diagram using both does not falsely trip the mixed-arrow-styles
  rule; L05 counts them as connectors so bare-token sequence lines are not
  flagged "no arrow". Mixing flow (`-->`) and sequence (`->>`) arrows in one
  diagram is still flagged (intended — different idioms)
- examples/activity-flow.md: normalized a single-dash `--yes->` straggler to
  `--yes-->` for consistent arrow style

## 1.1.0 - 2026-05-22

### Features

- New lightweight diagram triggers in the injected rules, all using
  token-frugal minimal notation (no heavy frames, no UML boilerplate):
  - sequence messages: `A->>B: msg` (sync) / `A-->>B: ok` (return)
  - activity-flow arrow chains through a decision
  - C4 context notation without Boundary macros
  - 2-column comparison via a single `│` separator (not a markdown table)
- Seven design principles baked into the `<contract>` blocks: explicit
  smallest-visual-fits ladder, mutex (now in lite too), terse-label rule,
  horizontal-flow default for ≤5 nodes, single-`│` 2-column compare, and
  plan-then-render (enumerate entities before drawing) for >3 entities
- New lint rule **L14 — blank-line separation**: warns when a fenced diagram
  block is not separated from surrounding prose by a blank line

### Documentation

- New clean examples: sequence-messages, activity-flow, layout-columns,
  mapping-pairs; C4 example realigned to the minimal arrow notation
- README: honest "Prompt caching" section — the rule block sits below
  Anthropic's cache token thresholds, so caching is a harness-level concern,
  not a plugin feature; savings come from SessionStart-only injection +
  concise output

### Internal

- +12 characterization tests close the line-coverage gap; CI coverage gate
  restored from temporary 94% back to 95% (all-files now 96.75%)
- eslint flat config (`eslint.config.mjs`) added for eslint 10; `npm run
  eslint` (0 findings) is now a CI gate (ubuntu, Node 22)
- `FEYNMAN_RULES_PATH` env override added as a test seam — lets the hook tests
  drive the real source instead of patched copies (feynman-activate.ts 87.83%
  → 98.41%). Production behaviour unchanged when the var is unset
- codex-app-server test now skips gracefully when the server is unreachable;
  suite is 404 pass / 0 fail / 1 skip
- token-heavy example frames (incident-response, activity-sequence, C4
  delivery-readiness) converted to dot-leader lists, modelling the plugin's
  own L11 guidance

## 1.0.1 - 2026-05-22

### Fixes

- Public docs (README pitch, docs/launch.md positioning, CHANGELOG summary)
  no longer claim "status into frames" as the rules-emitted shape. The
  smallest-visual-fits ladder still keeps frame as a last-resort fallback
  when lighter forms lose information — docs now match that contract
- Plan-writer checklist in docs/token-economy-planning.md updated from
  "status frame" to "status list"

## 1.0.0 - 2026-05-22

Stability marker after four breaking releases (0.4 IDE compat, 0.5 ABC ruleset,
0.6 ESM, 0.7 SessionStart). Frame blocks are no longer the default for status
visuals — dot-leader and markdown table take over; the smallest-visual-fits
ladder still allows frame as a last resort when lighter forms lose information.

### Changed

- **Breaking behaviour:** rules no longer recommend `frame block` for status
  visuals. `<intensity name="lite|full|ultra">` triggers map `status` to
  `dot-leader list` (default) or `markdown table` for ≥6 items. The
  `<patterns selection="one-of">` block (status→frame, retro→frame,
  handoff→frame, review→frame, incident→frame, release→frame,
  decision→frame, verification→frame, roadmap→frame, phase→frame,
  UAT→frame, risk-register→frame) is removed entirely
- Motivation: frame blocks (`┌─...─┐`) wasted tokens on `─` and `│`
  decoration without adding semantic separation in linear chat output.
  Dot-leader lists and markdown tables convey the same status structure
  with lower visual noise
- Mutex semantics preserved: the `Mutex: at most one primary visual per
  response.` rule moved from `<patterns>` into the `<contract>` block
  of full intensity

### Maintenance

- CI matrix dropped Node 20 (incompatible with `engines.node >=22.6`
  since v0.6.0)
- Release workflow now pins Node 22
- devDependencies bumped via dependabot (PR #3 `@types/node`, #4 eslint 10,
  #5 typescript 6) — merged in this release

### Migration

- Existing installations: run `npx @albinocrabs/feynman install` to pick up
  the new rules. `state.json` and `injections` counter are preserved
- Plugin authors who depended on the `<patterns selection="one-of">` block
  in feynman-activate.md must switch to the survived mutex rule in
  `<contract>`

## 0.7.0 - 2026-05-17

### Changed

- **Breaking behaviour:** rules now inject only at `SessionStart`
  (`startup|resume|compact|clear`). The `UserPromptSubmit` hook is removed.
  Token cost per session drops by ~1 100 tokens × number of user turns.
  Rules survive `/compact` and `/clear` natively via the expanded matcher.
- Motivation: per-turn injection was redundant once rules entered session
  history. Cache-invalidation framing was investigated and rejected — the
  verified cause of cache misses in long sessions is `/compact` summarisation
  rewriting history, not feynman injection. The real gain is reduced context
  noise and fewer tokens per turn.
- Installer (`feynman install`) now registers only the `SessionStart` hook.
  Legacy `UserPromptSubmit` feynman entries are removed during any install
  (migration path for v0.6.x users).
- `feynman doctor` no longer checks for a `UserPromptSubmit` hook entry.

## 0.6.1 - 2026-05-12

### Fixes

- build pipeline: publish compiled .js tarball, not raw .ts sources

## 0.6.0 - 2026-05-12

Changes since v0.5.0.

### Features

- TypeScript + ESM migration (Node.js v26 native strip-types, no build step)
- WR-01/02/03: sanity-assert `<intensity>` tag pairs with malformed-rules fallback
- explicit application of rules to markdown plan files

### Documentation

- token-economy-planning article with v0.5.0 benchmark data
- subagent-delegation cross-reference
- v0.5.0 milestone archive + v0.4.0 audit backfill
- lint `--fix` before/after sample for frame alignment

## 0.5.0 - 2026-05-11

Changes since v0.4.0.

### Features

- verbosity economy: apply winner ABC rule set to production rules
  - A: caption brevity — shortest noun phrase labels, no articles or verbs
  - B: no narration — diagram-first, no "Here is the X:" preamble
  - C: length budget — ≤50 prose words (structural) / ≤120 (general)
  - combined ABC achieves −54.7% verbosity vs v0.4.x on 50-prompt corpus
  - lint compliance: 100% (364/364 tests pass)
- rules compaction: free 431 bytes (4443 → 4049 base) before ABC addition

### Evaluation

- 7-arm measurement on 50-prompt corpus (eval/v0.5.0-compliance/)
- all 4 candidates (A/B/C/ABC) exceed −20% verbosity threshold with 100% lint
- ABC is the clear winner: −54.7% average verbosity reduction

## 0.4.0 - 2026-05-11

Changes since v0.3.3.

### Features

- rules add smallest-visual-first ladder per intensity
- compliance A/B harness — 2-arm subagent run + REPORT.md
- IDE compat — install/doctor for cline, cursor, windsurf (IDE-01..04)
- /feynman style subcommand + status output (STYLE-02)
- output_style suffix injection in hook (STYLE-01 + STYLE-03)
- autofixFrameToDotLeader + dispatcher with two orthogonal opts
- add --explain CLI flag with per-frame cost annotation
- implement L13_double_wrap detection rule
- implement L12_token_budget + estimateFrameCost helper
- implement L11_overdecoration detection rule

### Documentation

- morning housekeeping — Phase 11 closed, rule ext logged
- autonomous overnight handoff — Phases 9/10/12 closed
- add SUMMARY — Phase 12 IDE compat complete
- README adds IDE Support section listing 5 targets (IDE-05)
- add SUMMARY — Phase 10 output-style presets complete
- README + architecture.md document output_style axis (STYLE-04)
- add SUMMARY — Phase 9 complete (22/22 reqs, +70 tests)
- document L11/L12/L13 + --explain flag (DOCS-L11)
- SUMMARY — LINT-14 autofix shipped via two-opt dispatcher
- Phase 9 — 4 of 6 plans shipped (323 tests)
- add SUMMARY — --explain CLI flag complete
- add SUMMARY — L13 complete; Phase 9 detection trio done
- add SUMMARY — L12 + estimateFrameCost complete
- add SUMMARY — L11 detection complete
- Phase 9 planned and ready to execute
- generate context for Phase 9 from research notes
- create milestone v0.4.0 roadmap (5 phases)
- define milestone v0.4.0 requirements
- start milestone v0.4.0 Visual Economy
- retroactive VERIFICATION.md + milestone audit passed
- SUMMARY for 03 + close 04 (was PARTIAL) + STATE sync to v0.3.3

### Tests

- add failing hook tests for output_style suffix (RED)
- add failing tests for autofixFrameToDotLeader (RED)
- add failing CLI tests for --explain flag (RED)
- add L13 unit tests + L11/L13 complementarity check
- add failing fixtures for L13_double_wrap (RED)
- add L12 unit tests for cost-shape and threshold
- add failing fixtures for L12_token_budget (RED)
- add L11 unit tests for boundary + whitelist behaviour
- add failing fixtures for L11_overdecoration (RED)

### Maintenance

- gitignore .planning/memory/ (local handoff mirror)
- remove REQUIREMENTS.md for v0.3.0 milestone
- archive v0.3.0 milestone files

### Other

- revise 09-04 fixtures + 09-05 walker per plan-checker
- smallest-visual-first lint rules — 6 plans, 16 tasks, 5 waves

## 0.3.3 - 2026-05-10

Changes since v0.3.2.

### Features

- wire autofix into Stop-hook with fallback to rule-feedback
- extract lib/lint/width.js as single source — L08/L09 use visual width

### Documentation

- L10 entry + L09 visual-column note + README --fix mention
- add short/middle/full output-style preset proposal
- token-economical ASCII visuals + proposed L11/L12/L13
- SUMMARY for 01/02/04(partial); STATE sync to v0.3.2

### Tests

- add L08/L09 fixtures for combining marks, ZWJ, CJK, Unicode markers (RED)

## 0.3.2 - 2026-05-10

Changes since v0.3.1.

### Features

- CLI --fix flag — repair frames in place using autofix engine
- Wave 1 — autofix engine + L10 mixed-script rule
- /feynman accepts bump/highlight/eval subcommands

### Fixes

- replace c8 with native Node coverage (Node 26 compat)

### Tests

- add failing autofix tests (RED)

### Other

- runtime alignment check + autofix — CONTEXT, SPEC, 4 plans

## 0.3.1 - 2026-05-10

Changes since v0.3.0.

### Fixes

- close 6 WARNING from advisory code review (v0.3.1)

### Documentation

- sync ROADMAP+STATE after v0.3.0 release
- add 0.3.0 entry — 25 commits since v0.2.6

## 0.3.0 - 2026-05-10

Changes since v0.2.6.

### Features

- run iteration-2 3-way A/B harness — 60 answer.md files + findings
- rewrite feynman-activate.md as XML three-faced contract (GREEN)
- implement dual-format XML+HTML intensity extractor (GREEN)
- add L09 right-edge alignment rule (detection-only); bump v0.2.7

### Documentation

- mark VERIFICATION passed — human-verify items approved during 08-04 checkpoint
- complete iteration-2 plan — add SUMMARY.md
- produce 08-VERIFICATION.md — all 14 SPEC criteria ✓ with evidence
- complete plan — add SUMMARY.md (executor stalled, orchestrator rescue)
- update CLAUDE.md rule-file format section to XML element form
- complete hook XML intensity extractor plan
- complete plan — add SUMMARY.md
- explain compaction-survivor value-prop in README
- capture phase context — implementation decisions for XML rewrite
- SPEC + Q-2026-05-09-01 XML compat answer + runglish research
- capture Phase 8 evidence base — research + 28-run eval iteration
- pre-dispatch plan for L09 right-edge alignment lint rule

### Tests

- add failing rules-file integrity tests (RED)
- add failing XML intensity extraction tests (RED)
- add failing fixtures for L09 right-edge alignment

### Maintenance

- v0.3.0 — XML rule contract, token economy, suppression
- merge executor worktree (worktree-agent-ad5a4e26a5943d96d)
- merge executor worktree (worktree-agent-af28cf8b6f28457e1)
- merge executor worktree (worktree-agent-a7bc6060fbee54b82)
- merge quick task worktree (worktree-agent-a26deefae26181a12)

### Other

- 4 plans across 3 waves for XML rewrite phase

## 0.2.6 - 2026-05-08

Changes since v0.2.5.

### Features

- harden feynman runtime checks
- add roadmap phase uat risk patterns
- add sdlc output patterns to feynman
- add terminal-safe feynman rendering rules

### Fixes

- clarify terminal table rendering rules
- harden feynman hook lifecycle

### Documentation

- restore GSD validation coverage

### Tests

- cover codex app-server hook visibility
- cover ci threshold branches

### Maintenance

- use global gsd defaults
- remove gsd model bindings from repo config

## 0.2.5 - 2026-05-08

### Features

- add SessionStart hook priming alongside UserPromptSubmit reinforcement
- keep full diagram rules enabled by default for Claude Code and Codex

### Fixes

- preserve explicit /feynman off behavior with silent hooks
- keep feynman hooks quiet by omitting status messages

### Maintenance

- bump package and plugin manifest versions to 0.2.5
- expand tests for SessionStart registration and runtime behavior

## 0.2.4 - 2026-05-07

Changes since v0.2.2.

### Fixes

- normalize hook bypass docs and lint-safe examples

### CI/CD

- make coverage badge commit non-blocking on protected branch
- stabilize release note extraction by version section
- auto-update release notes and add npm publish verification

### Documentation

- expand examples gallery and add activity sequence
- update changelog for v0.2.3
- add advanced before-after examples

### Maintenance

- v0.2.4
- regenerate changelog for 0.2.3 updates
- auto-merge #2
- finalize launch docs, examples and PR auto-merge wiring
- complete v0.2.0 milestone audit docs
- sync plugin manifest versions for 0.2.2

## 0.2.3 - 2026-05-07

Changes since v0.2.2.

### Fixes

- normalize hook bypass docs and lint-safe examples

### CI/CD

- make coverage badge commit non-blocking on protected branch
- stabilize release note extraction by version section
- auto-update release notes and add npm publish verification

### Documentation

- expand examples gallery and add activity sequence
- update changelog for v0.2.3
- add advanced before-after examples

### Maintenance

- auto-merge #2
- finalize launch docs, examples and PR auto-merge wiring
- complete v0.2.0 milestone audit docs
- sync plugin manifest versions for 0.2.2
