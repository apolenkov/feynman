# Add the Claude Code plugin

## Why

Claude Code users need the same ASCII visual explanation skill that Codex users
can install from their marketplace. Users of other compatible agents need an
installation command that resolves the same skill from the repository.

## What Changes

- Add a Claude Code plugin manifest and marketplace entry.
- Use the existing skill directory for both native plugins and skills.sh.
- Document installation and the scope of the Codex settings.
- Keep regression checks for the supported delivery paths and the CLI boundary.

## Capabilities

- `portable-skill-distribution`: discover and install the same standalone skill
  via either native plugin or the skills CLI.

## Impact

Affects plugin metadata, the shared skill's host-specific instructions,
installation documentation, and packaging tests.

## Non-goals

Claude Code hooks, settings, CLI targets, separate agent-specific skill copies,
and publication to a central marketplace.
