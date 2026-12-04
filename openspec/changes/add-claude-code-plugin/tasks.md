## 1. Package the shared skill

- [x] 1.1 Add the Claude Code marketplace and manifest under `.claude-plugin/` and `plugins/feynman/`.
- [x] 1.2 Update `plugins/feynman/skills/feynman/` for hosts that load the skill body and document the Codex settings boundary.
- [x] 1.3 Record the delivery decision in `docs/adr/` and update `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `openspec/config.yaml`, `docs/architecture.md`, and `docs/launch.md`.

## 2. Verify delivery

- [x] 2.1 Update `tests/codex-only-package.test.ts` to cover the new native marketplace and preserve the runtime boundary.
- [x] 2.2 Install both native plugins in temporary profiles, and exercise repository skill installation for Cursor and OpenCode.
- [x] 2.3 Run `npm ci`, `npm run ci`, strict OpenSpec validation, and fresh Claude review.
