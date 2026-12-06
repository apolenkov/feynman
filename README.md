<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
    <img alt="feynman: a linter for ASCII diagrams in Markdown" src=".github/assets/banner-light.svg" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/apolenkov/feynman/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/apolenkov/feynman/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://www.npmjs.com/package/@albinocrabs/feynman"><img alt="npm" src="https://img.shields.io/npm/v/@albinocrabs/feynman?color=2563EB"></a>
  <a href="https://www.npmjs.com/package/@albinocrabs/feynman"><img alt="npm downloads, last 18 months" src="https://img.shields.io/npm/d18m/@albinocrabs/feynman?color=2563EB"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/github/license/apolenkov/feynman?color=2563EB"></a>
  <img alt="Node.js 22.18+" src="https://img.shields.io/badge/node-%E2%89%A522.18-2563EB">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-2563EB">
  <a href="https://skills.sh/apolenkov/feynman"><img alt="skills.sh" src="https://skills.sh/b/apolenkov/feynman"></a>
</p>

**feynman is a linter for ASCII diagrams in Markdown.** `feynman lint` runs
fifteen rules (L01 to L15) and reports problems such as unclosed boxes, bad
trees, mixed arrows and frame-width mismatches, each with its line and column.

![feynman lint detects an unclosed ASCII box, then checks the corrected frame](.github/assets/demo.gif)

The repository also contains an **experimental** skill that asks Codex, Claude
Code and compatible agents to answer with a diagram, and an optional Codex
session hook. Neither has been shown to make answers better. In the latest of
three controlled comparisons with ordinary Codex answers, the skill won 0 of 12
new tasks and tied 12; the hook won 0, tied 10 and lost 2. Both failed the
acceptance gates. Over the three runs the skill's answers had 6 material
factual errors (3, 3 and 0 by run; the ordinary answers had errors too, 4 in the
latest run) and 4 explicit instruction violations. Two model reviewers graded
the answers; in the latest run they gave the ordinary answers the top
comprehension and readability score on all 12 new tasks, so no strict win was
possible there. See the [evaluation report](docs/evaluation-3ab9de4.md) and an
illustrative question answered [without and with the skill](examples/service-migration.md).

## Install

Lint a Markdown file with Node.js 22.18 or newer:

```bash
npx @albinocrabs/feynman@2.1.1 lint README.md
```

No output means that no problems were found.

From the repository root, run the demo’s broken-box example:

```bash
node bin/feynman.ts lint tests/fixtures/invalid-l01-unclosed-box.md
```

The first diagnostic points to the missing bottom-left corner:

```text
tests/fixtures/invalid-l01-unclosed-box.md:6:1: L01 error Unclosed box: '┌' at line 6, col 1 has no matching '└' at same column
```

Close the frame and align both edges as in the [valid frame](tests/fixtures/valid-frame.md).
The demo reruns the check on the corrected frame. The CLI reports no errors and
offers style suggestions. See also the [clean flow diagram](tests/fixtures/valid-flow.md).

### Experimental skill

Install the native Codex plugin from your terminal.

```bash
codex plugin marketplace add apolenkov/feynman --ref main
codex plugin add feynman@feynman
```

Start a new Codex session to use the skill. See
[Installation options](#installation-options) for Claude Code, skills.sh,
the Codex in-app installer, and the local hook and CLI.

## Features

- **ASCII linter.** `feynman lint` checks the diagrams in one or more Markdown
  files against rules L01 to L15, with `--strict` and `--json` modes for CI; the
  exit code is the worst of the files. `--fix`
  rewrites frames in place: it realigns borders and turns over-decorated or
  homogeneous frames into dot-leader lists or plain text (L11, L15). Review its
  diff before you commit. See [lint rules](docs/lint-rules.md).
- **Local only.** The CLI has zero third-party runtime dependencies, and the
  hook writes no telemetry.
- **Visual explanation skill (experimental).** Asks the agent to extract
  entities, relationship verbs, conditions and uncertainty from text, then pick
  a flow, graph, hierarchy, table or list. Model compliance is not guaranteed,
  and the comparisons above found no gain over ordinary answers.
- **SessionStart hook (experimental, optional, Codex only).** Restores the
  diagram rules on `startup`, `resume`, `compact` and `clear`, so they
  survive context compaction without being repeated on every prompt.

## Installation options

### Native Codex plugin via the in-app installer

After adding the marketplace, you can use the Codex UI in place of
`codex plugin add`. Open `/plugins`, search for **Feynman**, install it, and
start a new session. The skill is discoverable for visual architecture, ASCII diagrams,
flows, trees, comparisons, priorities, and status summaries.
Explanation requests work directly from the packaged skill; they do not need
the CLI, a hook, network access, or local state setup.

### Native Claude Code plugin

In Claude Code, run:

```text
/plugin marketplace add apolenkov/feynman
/plugin install feynman@feynman
```

Start a new session and use `/feynman:feynman` followed by what you want to
explain. The plugin includes the standalone visual explanation skill.

### Other agents via skills.sh

Run this from your project to install the same skill for OpenCode, or change
`--agent opencode` to `--agent cursor` for Cursor:

```bash
npx skills add apolenkov/feynman --skill feynman --agent opencode
```

The [skills CLI](https://www.skills.sh/docs/cli) installs from this repository.
Its anonymous install counts feed the skills.sh leaderboard.

### Local hook and CLI

```bash
npm install --global --ignore-scripts @albinocrabs/feynman@2.1.1
feynman install
feynman doctor
```

The installer targets Codex by default and writes only to `~/.codex`. It is
idempotent. Uninstall with:

```bash
feynman uninstall
```

This persistent CLI setup is optional. Feynman settings control the Codex
hook. For a Codex settings request, the skill uses an existing `feynman`
executable from `PATH` or an absolute executable path you provide. Upgrade by
installing the intended version explicitly. The npm package
`@albinocrabs/feynman` is built from `apolenkov/feynman`.
Get the attestation URL with
`npm view @albinocrabs/feynman@2.1.1 dist.attestations.url`. Open that URL and
decode the SLSA attestation's base64 `bundle.dsseEnvelope.payload`; its
`predicate.buildDefinition` identifies the repository, release workflow and
source commit. Check these against the intended GitHub release. Provenance
identifies the source and build; it does not establish that the code is safe.

The CLI installer registers the `SessionStart` hook that injects the selected
ruleset into a Codex session.
After installing or updating the hook, open `/hooks` in Codex, review and trust
its current definition, then start a new session. Codex skips new or changed
hooks until they are trusted. This step applies to the optional hook; standalone
skill explanations need no hook setup.

## Usage

### Skill (experimental)

Ask for a visual explanation: architecture, a flow, a tree, a
comparison, priorities or a status summary. The instructions separate meaning
from layout: preserve entities, relationship verbs, conditions and uncertainty,
then choose a flow, graph, hierarchy, table or list. Whole-text transformations
must retain every in-scope fact. Shared nodes and cycles need explicit
connections; a tree is reserved for a hierarchy. Diagrams use the requested
width, or 80 display columns by default.

An explicit diagram request takes precedence over automatic style limits;
prose-only requests remain prose. Model compliance is not guaranteed.

```text
[Build] --> [Test] --> [Deploy]
```

### CLI

```bash
feynman lint README.md      # lint ASCII visuals in a file
feynman lint docs/*.md      # lint several files in one run
feynman lint --strict FILE  # treat warnings as errors
feynman lint --json FILE    # print issues as JSON
feynman install             # register the Codex hook
feynman doctor              # inspect the local Codex installation
feynman state lite          # set diagram intensity
feynman state style short   # choose an output-style preset
feynman status              # show current state
feynman uninstall           # remove feynman registration, keep state
feynman examples            # list bundled examples
feynman bootstrap --out DIR # export an operable local bundle
feynman version
```

The CLI has zero third-party runtime dependencies and requires Node.js 22.18 or
newer. The native explanation skill does not need Node.js until you explicitly
request a CLI operation.

`bootstrap --force` replaces only a previous Feynman export with ownership
metadata. It refuses unrelated, symlinked and protected destinations.

## Configuration

The hook has three persistent settings (intensity, output style, on/off), managed only through the CLI:

```bash
feynman state lite|full|ultra   # diagram intensity, default: full
feynman state style short       # output-style preset: short, middle or full
feynman state on|off            # enable or disable diagram assistance
feynman status                  # show current state
```

State lives under `~/.codex/.feynman/`. These preferences apply to the
CLI-installed hook; standalone skill explanations follow their packaged
instructions and your request.

## Repository map

```text
core contract       rules/, lib/state/     Contract, state model, pure rules
application         bin/commands/          CLI use cases
adapters            bin/adapters/, hooks/  Codex filesystem and SessionStart integration
lint subsystem      lib/lint/              parser, rules, reporter
quality             tests/, scripts/       tests, checks, package build
skill distribution  plugins/feynman/       native plugin manifests and shared skill
documentation       docs/, CONTEXT.md      architecture, decisions, vocabulary
specifications      openspec/specs/        active testable requirements
```

The core contract never depends on commands or adapters; commands coordinate
the local Codex/filesystem adapters. The linter is a separate application path
sharing only small domain-neutral utilities. See
[Architecture](docs/architecture.md) for the full map and boundaries.

## How this project is built

The maintainer sets the work, approves its requirements in
[OpenSpec](openspec/specs/), and accepts every change; Dependabot opens
dependency updates on its own schedule. Coding agents write code and
documents. At commit `2c7c528` (2026-12-04), 243 of the 413 commits on
`main` carry a Claude co-author trailer. Since 2026-11-29 each change goes
through a pull request and the full `npm run ci` gate, and the maintainer
merges. The [review rules](REVIEW.md) ask for a review in a fresh context, by
default from another model family. Many earlier commits, including the removal
described below, went to `main` directly.

Decisions are recorded in [docs/adr/](docs/adr/). These changed the direction
of the project:

- [ADR 0002](docs/adr/0002-retire-gsd-adopt-openspec.md) retired the earlier
  planning system and moved requirements to OpenSpec, so shipped behavior has a
  contract that can be checked.
- [ADR 0006](docs/adr/0006-codex-only-ports-and-adapters.md) dropped the other
  client runtimes; [ADR 0008](docs/adr/0008-portable-native-skill.md) kept one
  skill for Codex, Claude Code and compatible agents and left the CLI and hook
  Codex-only.
- [ADR 0007](docs/adr/0007-disabled-issue-driven-night-factory.md) records an
  automated repair pipeline that was built with activation switched off. Its
  first manual scan in October failed closed and was fixed (`6e9cc7d`). After
  the repository was recreated on 2026-11-19, the nightly run failed from
  2026-11-20 because its pinned commit SHAs returned 404, and the schedule was
  disabled on 2026-11-22. On 2026-11-25 the maintainer removed the pipeline
  from the repository (commit `407cd8b`) instead of repairing it.

Three controlled comparisons with and without the skill did not pass their
acceptance gates. Their reports stay published with those results; the latest
is [docs/evaluation-3ab9de4.md](docs/evaluation-3ab9de4.md).

A longer write-up in Russian:
[how I run open source with coding agents](https://apolenkov.github.io/open-source/).

## Development

```bash
git clone https://github.com/apolenkov/feynman.git
cd feynman
npm ci
npm run ci
```

Before opening a pull request, run `npm run ci` and lint each changed Markdown file
with `npm run lint -- <file.md>`. Use Conventional Commits. Keep changes focused and
add a test for changed behavior.

The quality gate checks formatting, types, typed lint, behavior, coverage scope,
documentation and byte-for-byte package reproducibility. The live comparison
of explanations is separate: the latest 96-answer experiment completed and
failed its acceptance criteria. See the [results](docs/evaluation-3ab9de4.md)
and [protocol](evals/protocol-v2.md).
The new [ASCII transformation protocol](evals/ascii-transformation-protocol.md)
tests complete fact preservation and readable relationships through the actual
delivery paths. Its [research rationale](docs/ascii-explanation-research.md) (in Russian)
distinguishes these checks from unproven claims about human reading speed.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution workflow,
[SECURITY.md](SECURITY.md) for private vulnerability reports, and
[docs/release.md](docs/release.md) for publishing. See
[docs/codex-plugin.md](docs/codex-plugin.md) for the native plugin contract.

## Privacy and license

feynman is local-only: its hook reads packaged rules and Codex-local state and
writes no telemetry. Skill settings invoke only an already installed local CLI;
they do not fetch packages. The hook itself makes no network request.
See [PRIVACY.md](PRIVACY.md). Licensed under the MIT License.
