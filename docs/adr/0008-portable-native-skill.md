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

## Delivery forms compared

- **Skill only.** A focused `SKILL.md` with its references is enough to explain
  text: the work needs packaged instructions and no live data. A bare skill
  has no manifest, so the plugin marketplaces of Codex and Claude Code cannot
  list or install it. The skills CLI and manual copying use this form
  ([OpenAI: build skills](https://developers.openai.com/plugins/build/skills)).
- **Plugin with one skill (chosen).** A manifest beside the same skill adds
  discovery and installation in Codex and Claude Code and no runtime code
  ([OpenAI: package a plugin](https://developers.openai.com/plugins/build/plugins)).
- **CLI with a hook (optional).** Only this form keeps preferences and restores
  the rules after context compaction. It costs a global npm install, a write to
  `~/.codex/hooks.json` and a trust review: Codex skips a new or changed hook
  until the user trusts it
  ([Codex hooks](https://developers.openai.com/codex/hooks)). The linter is
  useful without the skill, so the CLI ships separately.
- **MCP server, app UI or sign-in (not applicable).** They serve external data
  and controlled remote actions; feynman has neither.

None of these forms proves that diagrams help a reader. Only a comparison with
answers without the skill can, see
[ADR-0009](0009-fixed-comparison-decides-skill-claims.md).

## Consequences

Skill changes reach every installation route from the same source files.
Claude Code and skills CLI users get the standalone visual explanation workflow.
Feynman settings continue to control only the optional Codex hook.
