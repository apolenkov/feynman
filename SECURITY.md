# Security Policy

Security fixes are supported for the latest published npm version. The
supported runtime is Node.js 22.18 or newer.

## Report a vulnerability

Open a private GitHub security advisory:

<https://github.com/apolenkov/feynman/security/advisories/new>

Do not disclose vulnerabilities in a public issue. Include the affected
version, reproduction steps, impact, and a suggested fix when available. We
aim to acknowledge reports within 72 hours.

## Security boundaries

feynman is a local Codex hook. Sensitive surfaces are the Codex hook
registration in `~/.codex/hooks.json`, reads from the installed package, and
the local state files under `~/.codex/.feynman/`. The
[threat model](https://github.com/apolenkov/feynman/blob/main/docs/threat-model.md)
covers assets, threat actors, entry points, and residual risks.

The published package has zero runtime npm dependencies. The hook validates
session input, confines state to the selected Codex home, and fails safe on
invalid state or rules.

Native skill settings invoke only an already installed local CLI from `PATH` or
a user-provided absolute executable path. They never use `npx`, `npm exec`, or
another remote runner and never install or update code as a side effect. The CLI
owns all state writes; skill instructions do not write state files directly.

## Release checks

- A pull request requires one status check on GitHub, CodeQL `Analyze`; the
  maintainer runs `npm run ci` locally before merging.
- The release workflow runs `npm run ci` on Ubuntu with the exact Node.js
  version in `.node-version`, in a job without write or publishing permission.
  The separate CI workflow checks the supported Node.js 22 baseline. It does not require
  macOS; the maintainer runs that check by hand, see the [release guide](docs/release.md#github-publication).
- `npm run audit` reports no moderate-or-higher vulnerabilities.
- The GitHub tag matches `package.json` with a `v` prefix.
- An existing release tag must resolve to the source commit being published,
  including for manually dispatched publication.
- npm provenance is enabled.
- A clean-directory npm smoke test passes after publication.
