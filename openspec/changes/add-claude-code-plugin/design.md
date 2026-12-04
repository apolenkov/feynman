# Design

Both repository catalogs resolve `plugins/feynman`. Codex keeps its own
manifest and Claude Code gets a manifest in the same directory. Claude Code
discovers `skills/feynman/SKILL.md` by convention and exposes
`/feynman:feynman`. The Claude Code manifest can omit a fixed version so
Claude Code uses the repository revision for hosted installs.

The skills CLI discovers the same standalone skill directly from the repository.
No copy, symlink or build step is needed in the checkout. The shared instructions
work when a host has already loaded the body or supplies an exact catalog path.
Feynman settings remain scoped to the optional Codex SessionStart hook.

The new ADR narrows the scope of ADR-0006 to the runtime integration. No
existing CLI or hook requirement changes.
