# AGENTS.md

Repository instructions for coding agents (Claude Code, Codex). Keep this file short; canonical
details live in the files below.

## Before committing

Use Node.js 22.18 or newer and run:

```bash
npm ci
npm ci --prefix tools/codex --ignore-scripts
PATH="$PWD/tools/codex/node_modules/.bin:$PATH" npm run ci
```

`npm run lint:diagrams -- <file.md>` is the product diagram linter.
`npm run eslint` lints TypeScript code and checks that every file, of any type,
lies in an allowed folder. `npm run lint` runs ESLint and checks the public
documentation; it does not take file arguments.

## Canonical sources

| Topic                      | Source                                       |
| -------------------------- | -------------------------------------------- |
| Domain terms               | [CONTEXT.md](CONTEXT.md)                     |
| Architecture and ownership | [docs/architecture.md](docs/architecture.md) |
| Decisions                  | [docs/adr/](docs/adr/)                       |
| Active requirements        | [openspec/specs/](openspec/specs/)           |
| Contribution workflow      | [CONTRIBUTING.md](CONTRIBUTING.md)           |
| Release workflow           | [docs/release.md](docs/release.md)           |

## Scope

The standalone skill supports Codex, Claude Code, and compatible agents via
the skills CLI. The npm CLI and SessionStart hook support Codex only. The CLI
always operates on `~/.codex` and has no target selection option.

## Commits

Use Conventional Commits (`type(scope): subject`) and keep changes focused.
