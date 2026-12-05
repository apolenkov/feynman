# portable-skill-distribution Specification

## Purpose

Ship one visual explanation skill to Codex, Claude Code and other agents from a single checked-in skill tree, without requiring the CLI, the hook or local state.

## Requirements

### Requirement: Native marketplaces expose one shared Feynman skill

The system SHALL expose the same checked-in visual explanation skill and its
references through the Codex and Claude Code plugin catalogs.

#### Scenario: Install using a native marketplace

- **WHEN** a user adds the repository marketplace in Codex or Claude Code and installs `feynman@feynman`
- **THEN** the host discovers the Feynman skill from the corresponding manifest in `plugins/feynman`
- **AND** Claude Code offers the skill as `/feynman:feynman`
- **AND** the skill can follow an explanation request without using the CLI, a hook, or local state

### Requirement: Other agents can install the shared skill from the repository

The system SHALL let the skills CLI find the same `feynman` skill and its
references for compatible agents and document a verified installation example.

#### Scenario: Install with the skills CLI

- **WHEN** a user selects the Feynman skill and a compatible agent
- **THEN** the installer includes the same skill and reference files as the native plugins

### Requirement: Hook settings are scoped to Codex

The system SHALL keep the optional CLI installation, SessionStart hook and
settings scoped to Codex. The portable skill SHALL explain that scope before
attempting a settings command outside Codex.

#### Scenario: Request settings in another agent

- **WHEN** a user requests Feynman settings from Claude Code or another non-Codex host
- **THEN** the skill describes the Codex settings scope without running a state command
