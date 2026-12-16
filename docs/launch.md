# Launch guide

feynman is a linter for ASCII diagrams in Markdown. The repository also
contains an experimental skill that asks Codex, Claude Code and compatible
agents to answer with a diagram, and an optional Codex session hook; no
comparison so far has shown that either makes answers better. Install the
skill as a native Codex or Claude Code plugin, or use the skills CLI for
another compatible agent. The npm CLI supplies the diagram linter and the
hook.

## Install

```bash
codex plugin marketplace add apolenkov/feynman --ref main
codex plugin add feynman@feynman
npm install --global --ignore-scripts @albinocrabs/feynman@2.1.1
feynman install
feynman doctor
```

The optional CLI installation is persistent. The installer writes only to
`~/.codex` and is idempotent. Verify the installed CLI with `feynman version`.
Install a newer pinned version only as a separate explicit upgrade.

## Claude Code marketplace

```text
/plugin marketplace add apolenkov/feynman
/plugin install feynman@feynman
```

In a new session, use `/feynman:feynman` followed by a visual explanation request.

## skills.sh discovery

Install the same standalone skill for a compatible agent:

```bash
npx skills add apolenkov/feynman --skill feynman --agent opencode
```

Use `--agent cursor` for Cursor or `--global` for a user-wide installation.
The repository is the install source. Anonymous installs feed the catalog
rankings without a separate submission.

## Release checklist

- `npm run ci` passes locally.
- CI is green on `main` (run the full set manually with `gh workflow run ci.yml --ref main`).
- The top `[Unreleased]` section of `CHANGELOG.md` is curated.
- `npm run build` and `npm publish --dry-run --access public` pass.
- A GitHub Release is created from the matching `v<version>` tag.
- The package and clean-consumer CLI smoke test are verified after publication.

See [release.md](release.md) for the complete procedure.
