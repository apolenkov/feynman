---
status: accepted
---

# Distribute one visual explanation skill across agents

## Context

[ADR-0006](0006-codex-only-ports-and-adapters.md) retired other client runtime
adapters. Claude Code can now install the standalone Feynman skill through its
plugin marketplace. The skills CLI can expose that same skill to other agents.

## Decision

Keep both native plugin manifests beside the one skill tree in
`plugins/feynman/`. The repository catalogs and the skills CLI use that tree.
Claude Code discovers the skill in `skills/` and derives its cache version from
the Git revision when installing from the hosted marketplace.

Narrow the Codex-only decision in ADR-0006 to the CLI-managed runtime
integration. The CLI, SessionStart hook and local preferences are Codex-specific.
The shared explanation skill needs no hook or CLI.

## Consequences

Skill changes reach every installation route from the same source files.
Claude Code and skills CLI users get the standalone visual explanation workflow.
Feynman settings continue to control only the optional Codex hook.
