**feynman is a linter for ASCII diagrams in Markdown.** It is for anyone who
documents architecture, flows, trees or status as ASCII in Markdown, coding
agents included: `feynman lint` runs fifteen rules (L01 to L15) and reports
unclosed boxes, bad trees, mixed arrows and frame-width mismatches with line
and column, so broken diagrams surface before review. `--fix` straightens borders,
arrows and junctions and simplifies over-framed blocks.

![Feynman finds the crooked right border of a release-status diagram, fixes it in one step, and shows the aligned table in Markdown.](docs/gif/overview.gif)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
    <img alt="feynman: a linter for ASCII diagrams in Markdown" src=".github/assets/banner-light.svg" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@albinocrabs/feynman"><img alt="npm" src="https://img.shields.io/npm/v/@albinocrabs/feynman?color=2563EB"></a>
  <a href="https://www.npmjs.com/package/@albinocrabs/feynman"><img alt="npm downloads, last 18 months" src="https://img.shields.io/npm/d18m/@albinocrabs/feynman?color=2563EB"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/github/license/apolenkov/feynman?color=2563EB"></a>
  <img alt="Node.js 22.18+" src="https://img.shields.io/badge/node-%E2%89%A522.18-2563EB">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-2563EB">
  <a href="https://skills.sh/apolenkov/feynman"><img alt="skills.sh" src="https://skills.sh/b/apolenkov/feynman"></a>
</p>

![feynman lint detects an unclosed ASCII box, then checks the corrected frame](https://github.com/apolenkov/feynman/releases/download/media-v1/demo.gif)

[Project logo (PNG)](https://github.com/apolenkov/feynman/releases/download/media-v1/logo.png)

The repository also contains an **experimental** skill that asks Codex, Claude
Code and compatible agents to answer with a diagram, and an optional Codex
session hook. Neither has been shown to make answers better. In the last of
three earlier controlled comparisons with ordinary Codex answers, the skill won 0 of 12
new tasks and tied 12; the hook won 0, tied 10 and lost 2. Both failed the
acceptance gates. Over the three runs the skill's answers had 6 material
factual errors (3, 3 and 0 by run; the ordinary answers had errors too, 4 in the
third run) and 4 explicit instruction violations. Two model reviewers graded
the answers; in the third run they gave the ordinary answers the top
comprehension and readability score on all 12 new tasks, so no strict win was
possible there. See the [evaluation report](docs/evaluation-single-run.md) and an
illustrative question answered [without and with the skill](examples/service-migration.md).

In the [paired comparison of the rewritten skill](docs/paired-comparison.md),
the skill won 5, tied 4 and lost 3 of 12 primary tasks against ordinary
GPT-5.6 Luna answers. It failed the outcome and accuracy criteria and
remains experimental.

## Install

From your own project directory (not a Feynman source clone), lint an existing
Markdown file with Node.js 22.18 or newer. Replace the path with your own file:

```bash
npx @albinocrabs/feynman@2.2.0 lint /path/to/document.md
```

Exit code 0 with no lint diagnostics means that no problems were found. Warnings
alone also exit with code 0; lint errors exit with code 1 and unreadable input
exits with code 2. On the first use, npx may separately print a package-install
notice.

To run the demo’s broken-box example, clone this repository and enter it:

```bash
git clone https://github.com/apolenkov/feynman.git
cd feynman
node bin/feynman.ts lint tests/fixtures/invalid-l01-unclosed-box.md
```

The broken-box example intentionally exits with code 1. Its first diagnostic
points to the missing bottom-left corner:

```text
tests/fixtures/invalid-l01-unclosed-box.md:6:1: L01 error Unclosed box: '┌' at line 6, col 1 has no matching '└' at same column
```

Close the frame and align both edges as in the [valid frame](tests/fixtures/valid-frame.md).
Rerun the check on the corrected fixture:

```bash
node bin/feynman.ts lint tests/fixtures/valid-frame.md
```

It exits with code 0 and offers a style suggestion. To see a run with no
diagnostics, check the [clean flow diagram](tests/fixtures/valid-flow.md).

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

- **ASCII linter.** `feynman lint` checks unfenced diagrams and plain ` ``` `
  or `~~~` fenced blocks in one or more Markdown files against rules L01 to L15 (diagram
  rules skip fenced blocks with a language tag, such as ` ```text ` or
  ` ```ts `; the full-text rules L07 and L10 still read them), with `--strict` and `--json` modes for CI; the exit code is the
  worst of the files. `--fix` rewrites only `.md` and `.markdown` files in place:
  any other file keeps its bytes, gets a skip note on stderr, and the run still
  exits 0. In Markdown it realigns diagrams under the same fence
  rule: borders, arrow heads and junction corners, evens separators, and
  turns over-decorated or homogeneous frames into dot-leader lists or plain
  text (L11, L15). Review its diff before you commit.
  See [lint rules](docs/lint-rules.md).
- **Local only.** The CLI has zero third-party runtime dependencies, and the
  hook writes no telemetry.
- **Visual explanation skill (experimental).** Asks the agent to extract
  entities, relationship verbs, conditions and uncertainty from text, then pick
  a flow, graph, hierarchy, table or list. Model compliance is not guaranteed,
  and the comparisons above did not meet the acceptance criteria.
- **SessionStart hook (experimental, optional, Codex only).** Restores the
  diagram rules on `startup`, `resume`, `compact` and `clear`, so they
  survive context compaction without being repeated on every prompt.

## Installation options

| Client          | What works                                                       | Setup                                                  |
| --------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| **Codex**       | Native skill plugin, optional session hook, and settings CLI     | [Codex](#native-codex-plugin-via-the-in-app-installer) |
| **Claude Code** | Native standalone skill plugin; no hook or settings CLI          | [Claude Code](#native-claude-code-plugin)              |
| **OpenCode**    | Shared standalone skill only; no runtime plugin or hook          | [OpenCode](#other-agents-via-skillssh)                 |
| **Antigravity** | Manual standalone skill setup only; no built-in manifest or hook | [Antigravity](#antigravity-manual-skill-setup)         |

### Native Codex plugin via the in-app installer

After adding the marketplace as shown in [Experimental skill](#experimental-skill),
you can use the Codex UI in place of `codex plugin add`. Open `/plugins`, search
for **Feynman**, install it, and start a new session. The skill is discoverable
for visual architecture, ASCII diagrams, flows, trees, comparisons, priorities,
and status summaries. Explanation requests work directly from the packaged
skill; they do not need the CLI, a hook, network access, or local state setup.
For the optional persistent hook and CLI, see [Local hook and CLI](#local-hook-and-cli).

Refresh the marketplace snapshot or remove the native Codex plugin from your
terminal:

```bash
codex plugin marketplace upgrade feynman
```

```bash
codex plugin remove feynman@feynman
codex plugin marketplace remove feynman
```

### Native Claude Code plugin

In a Claude Code session, install the standalone skill plugin:

```text
/plugin marketplace add apolenkov/feynman
/plugin install feynman@feynman
```

Start a new session (or run `/reload-plugins`) and use `/feynman:feynman`
followed by what you want to explain. From your shell, update or remove it:

```bash
claude plugin marketplace update feynman
claude plugin update feynman@feynman
```

```bash
claude plugin uninstall feynman@feynman
claude plugin marketplace remove feynman
```

### Other agents via skills.sh

Run this from your project to install or update the same skill for OpenCode (or
change `--agent opencode` to `--agent cursor` for Cursor), and remove it with
`skills remove`:

```bash
npx skills add apolenkov/feynman --skill feynman --agent opencode
```

```bash
npx skills remove feynman
```

The [skills CLI](https://www.skills.sh/docs/cli) (`npx skills`) is an external
third-party tool not shipped in this repository; the command above runs without
a pinned CLI or skill version, and its anonymous install counts feed the
skills.sh leaderboard unless `DISABLE_TELEMETRY=1` is set.

To install or update in OpenCode without `npx skills`, copy the skill contents
from a local clone into `.opencode/skills/feynman/` (or
`.agents/skills/feynman/`):

Run these commands from the target workspace; set `FEYNMAN_REPO` to the absolute path of the existing Feynman clone.

```bash
FEYNMAN_REPO="$HOME/src/feynman" # replace with your clone location
mkdir -p .opencode/skills/feynman
cp -R "$FEYNMAN_REPO/plugins/feynman/skills/feynman/." .opencode/skills/feynman/
```

To uninstall, remove only a directory that you installed manually yourself:

```bash
rm -rf .opencode/skills/feynman
```

### Antigravity manual skill setup

This repository ships no Antigravity plugin manifest or installer. Copy the
shared skill contents from a local clone into your workspace (or into
`~/.gemini/config/skills/feynman/` globally) per the
[Antigravity skills documentation](https://antigravity.google/docs/skills), and
re-run the same commands from a newer revision to update:

Run these commands from the target workspace; set `FEYNMAN_REPO` to your clone location.

```bash
FEYNMAN_REPO="$HOME/src/feynman" # replace with your clone location
mkdir -p .agents/skills/feynman
cp -R "$FEYNMAN_REPO/plugins/feynman/skills/feynman/." .agents/skills/feynman/
```

To uninstall, remove only a directory that you installed manually yourself:

```bash
rm -rf .agents/skills/feynman
```

### Local hook and CLI

```bash
npm install --global --ignore-scripts @albinocrabs/feynman@2.2.0
feynman install
feynman doctor
```

The installer supports Codex only and writes only to `~/.codex`. It accepts no
target flag and is idempotent. Update to a newer version explicitly or remove
the hook registration and global CLI:

```bash
npm install --global --ignore-scripts @albinocrabs/feynman@<version>
feynman install
```

```bash
feynman uninstall
npm uninstall --global @albinocrabs/feynman
```

`feynman uninstall` removes Feynman hook entries and the active flag while preserving other keys in `~/.codex/hooks.json` and `~/.codex/.feynman/state.json`, without guaranteeing an empty `hooks` key or original JSON formatting.

This persistent CLI setup is optional. Feynman settings control the Codex
hook. For a Codex settings request, the skill uses an existing `feynman`
executable from `PATH` or an absolute executable path you provide. The npm
package `@albinocrabs/feynman` is built from `apolenkov/feynman`.
Get the attestation URL with
`npm view @albinocrabs/feynman@2.2.0 dist.attestations.url`. Open that URL and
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
feynman lint docs/*.md      # several files in one run
feynman lint --strict FILE  # treat warnings as errors
feynman lint --json FILE    # print issues as JSON
feynman lint --fix FILE     # rewrite diagrams in place
feynman install             # register the Codex hook
feynman doctor              # inspect the local Codex installation
feynman state lite          # set diagram intensity
feynman state style short   # choose an output-style preset
feynman status              # show current state
feynman uninstall           # remove feynman registration, keep state
feynman examples            # list bundled examples
feynman bootstrap --out DIR # export an operable local Codex bundle
feynman version
```

In 2.2.0, `lint` checks several files in one run. With several files, `--json`
returns an array. `--fix` skips fenced blocks with a language tag such as
`ts` or `bash`. It changes only `.md` and `.markdown` files. For any other
file it leaves the bytes untouched, notes the skip on stderr and finishes with
exit code 0. Files checked by `lint` or repaired by `--fix` must be valid UTF-8.
An invalid file is reported on stderr, remains byte-for-byte unchanged and
causes exit code 2; other requested files are still processed. The UTF-8 byte
order mark (BOM) is preserved during repair. Use stdin (up to 16 MiB) or file
paths. Mixing them exits with code 2.
Run `--fix` separately from
`--json`, `--strict` and `--explain`. Combining these modes also exits with code 2.

`--fix` leaves the entire file untouched if a repair would change
Markdown fences, expose an HTML block, heading, thematic break, link
definition or table, or need another pass. It reports the
file and reason on stderr, including the original opening line of an unsafe
frame. It continues with the other files and exits with code 2.

The CLI has zero third-party runtime dependencies and requires Node.js 22.18 or
newer. Standalone skill explanations do not need Node.js; Codex settings
prompts and bare `/feynman` invoke the optional local CLI when installed.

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

State lives under `~/.codex/.feynman/`, and the active presence flag is written
to `~/.codex/.feynman-active`. These preferences apply to the
CLI-installed hook; standalone skill explanations follow their packaged
instructions and your request.

## Repository map

```text
core contract       rules/, lib/state/     Contract, state model, pure rules
application         bin/commands/          CLI use cases
adapters            bin/adapters/, hooks/  Codex filesystem and SessionStart integration
lint subsystem      lib/lint/              parser, rules, reporter
quality             tests/, scripts/       tests, checks, package build
evaluation          evals/                 fixed task sets, runners, judge tools
skill distribution  plugins/feynman/       native plugin manifests and shared skill
documentation       docs/, CONTEXT.md      architecture, decisions, vocabulary
specifications      openspec/specs/        active testable requirements
```

The core contract never depends on commands or adapters; commands coordinate
the local Codex/filesystem adapters. The linter is a separate application path
sharing only small domain-neutral utilities. See
[Architecture](docs/architecture.md) for the full map and boundaries.

## How this project is built

Coding agents write code and documents with the author: at `6694ffc`
(2026-12-08), 275 of 444 commits on `main` carry a Claude or Codex co-author
trailer. A trailer shows participation, not a share of the code. All 58 pull
requests merged since this GitHub repository was created on 2026-11-19, up to
that commit, were merged from the author's account; Dependabot opened 7 of them.
Decisions:
[OpenSpec for planning and specifications](docs/adr/0002-retire-gsd-adopt-openspec.md),
[a Codex-only CLI and hook built as ports and adapters](docs/adr/0006-codex-only-ports-and-adapters.md),
[one explanation skill shared across agents](docs/adr/0008-portable-native-skill.md).
Four comparisons with and without the skill missed their pass criteria; their
reports stay published, the latest is the
[paired comparison](docs/paired-comparison.md).
More: [how it was built](docs/how-it-was-built.md).

## Development

Install Node.js 22.18 or newer and Gitleaks 8.30.1 first, as described in
[contributor setup](CONTRIBUTING.md#setup).

```bash
git clone https://github.com/apolenkov/feynman.git
cd feynman
npm ci
npm ci --prefix tools/codex --ignore-scripts
PATH="$PWD/tools/codex/node_modules/.bin:$PATH" npm run ci
```

Before opening a pull request, run the last command and lint each changed Markdown file
with `npm run lint:diagrams -- <file.md>`. Use Conventional Commits. Keep changes focused and
add a test for changed behavior.

The quality gate checks formatting, types, typed lint, behavior, coverage scope,
documentation and byte-for-byte package reproducibility. The live comparisons
of explanations are separate; see [how they run](evals/README.md) and the
[latest report](docs/paired-comparison.md).
The [ASCII transformation protocol](evals/ascii-transformation-protocol.md)
tests complete fact preservation and readable relationships through the actual
delivery paths. Its [research rationale](evals/research/ascii-explanation-research.md)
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
