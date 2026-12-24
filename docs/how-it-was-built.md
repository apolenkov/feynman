# How this project is built

Requirements live in [OpenSpec](../openspec/specs/); Dependabot opens
dependency updates on its own schedule. Coding agents write code and
documents. At commit `2c7c528` (2026-12-04), 243 of the 413 commits on
`main` carry a Claude co-author trailer. Since 2026-11-29 each change goes
through a pull request and the full `npm run ci` gate. The [review rules](../REVIEW.md) ask for a review in a fresh context, by
default from another model family. Many earlier commits, including the removal
described below, went to `main` directly.

Decisions are recorded in [docs/adr/](adr/). These changed the direction
of the project:

- [ADR 0002](adr/0002-retire-gsd-adopt-openspec.md) retired the earlier
  planning system and moved requirements to OpenSpec, so shipped behavior has a
  contract that can be checked.
- [ADR 0006](adr/0006-codex-only-ports-and-adapters.md) dropped the other
  client runtimes; [ADR 0008](adr/0008-portable-native-skill.md) kept one
  skill for Codex, Claude Code and compatible agents and left the CLI and hook
  Codex-only.

An automated repair pipeline was built with activation switched off and later
removed. Its first manual scan in October failed closed and was fixed
(`6e9cc7d`). After the repository was recreated on 2026-11-19, the nightly run
failed from 2026-11-20 because its pinned commit SHAs returned 404, and the
schedule was disabled on 2026-11-22. On 2026-11-25 the pipeline was removed
instead of being repaired, together with its rules, in commit
[`407cd8b`](https://github.com/apolenkov/feynman/commit/407cd8bd01d85a379bbcfff6e26b8134f3774fe4);
its decision was ADR 0007, and that number is not reused.

Four controlled comparisons with and without the skill did not pass their
acceptance gates. Their reports stay published with those results:
[fa0d2d5](evaluation-repeated-runs.md), [72c6eb9](evaluation-corrected-rerun.md),
[3ab9de4](evaluation-single-run.md) and the latest, the
[paired comparison](paired-comparison.md).

A longer write-up in Russian:
[how I run open source with coding agents](https://apolenkov.github.io/open-source/).
