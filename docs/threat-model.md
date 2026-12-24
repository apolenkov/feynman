# Threat model

Scope: the `@albinocrabs/feynman` npm package, its Codex SessionStart hook, local CLI, native skill, and the GitHub-to-npm release path. This document follows OSPS-SA-03.01. Reviewed 2026-12-24.

## What we protect

- User-owned Codex configuration and local state: `~/.codex/hooks.json`, `~/.codex/.feynman/state.json`, `.feynman-active`, and the `injections` counter. The hook validates the SessionStart envelope, reads packaged rules and state, and writes rules to stdout; it does not use or echo prompt or response fields ([hooks/feynman-session-start.ts](../hooks/feynman-session-start.ts)).
- User files passed explicitly to `feynman lint --fix`: writes use `atomicWrite` and keep previous bytes on failure ([bin/adapters/fs.ts](../bin/adapters/fs.ts), [tests/bin/atomic-write.test.ts](../tests/bin/atomic-write.test.ts)).
- Integrity and provenance of the published tarball and the commit/tag it came from, plus release credentials, which are not stored as npm tokens.

## Who can harm

- A malicious or compromised dependency, maintainer account, GitHub Actions runner, or release artifact.
- A contributor or outsider who can merge a change or create a release tag.
- A local process without the full rights of the user's account that can still edit the Codex home, plant symlinks, or control hook environment variables (`FEYNMAN_HOME`, `FEYNMAN_RULES_PATH`, `PATH`).
- A Codex host or caller sending malformed or oversized SessionStart input, or untrusted Markdown to the linter.

Out of scope: an attacker with the user's OS account or root, physical access, and compromise of the Codex executable itself.

## Entry points and existing controls

### hooks.json

`inspectJsonConfig` treats the file as untrusted: absent or empty is `{}`, while invalid JSON or the wrong hook shape is refused with exit status 2 without rewriting user bytes. Writes are atomic and merge foreign keys, hook groups, and events; only literal `node` commands naming Feynman scripts are owned, and the shell-word parser rejects expansions, globs, and compound commands ([bin/adapters/codex-config.ts](../bin/adapters/codex-config.ts), [bin/commands/install.ts](../bin/commands/install.ts), [bin/adapters/fs.ts](../bin/adapters/fs.ts), [tests/bin/cli.test.ts](../tests/bin/cli.test.ts), [tests/bin/hook-command.test.ts](../tests/bin/hook-command.test.ts), [tests/bin/command-arguments.test.ts](../tests/bin/command-arguments.test.ts), [tests/bin/atomic-write.test.ts](../tests/bin/atomic-write.test.ts)).

### Session input

Empty input is accepted: the hook creates its state and writes the rules. Other input must be a JSON object whose optional `session_id` is a string without `/`, `\`, or `..`; rejected input exits 0 silently and creates no state. Rules need balanced `<intensity>` tags and a valid block; malformed rules emit nothing. State paths come from `FEYNMAN_HOME` or `~/.codex` ([hooks/feynman-session-start.ts](../hooks/feynman-session-start.ts), [lib/state/rules.ts](../lib/state/rules.ts), [bin/adapters/state-store.ts](../bin/adapters/state-store.ts), [tests/hooks/hook.test.ts](../tests/hooks/hook.test.ts), [tests/lib/state/hook-sanity.test.ts](../tests/lib/state/hook-sanity.test.ts)).

### State files

`state.json` is parsed as unknown JSON and normalized field by field; invalid booleans, enums, and counters fall back to defaults. Corrupt state is renamed to `state.json.bak` and default state is bootstrapped; disabled state removes the active flag. The injection counter is advisory and its write failure is ignored. `atomicWrite` creates new files as 0600, preserves an existing mode and symlink destination, fsyncs before rename, and cleans staging on failure ([lib/state/model.ts](../lib/state/model.ts), [bin/adapters/state-store.ts](../bin/adapters/state-store.ts), [bin/adapters/fs.ts](../bin/adapters/fs.ts), [tests/lib/state/feynman-state.test.ts](../tests/lib/state/feynman-state.test.ts), [tests/hooks/hook.test.ts](../tests/hooks/hook.test.ts), [tests/bin/cli.test.ts](../tests/bin/cli.test.ts)).

### Bootstrap export

`feynman bootstrap --out DIR --force` replaces a folder. It replaces only an earlier Feynman export: the folder must hold the ownership marker with the same path, the marker is opened without following symlinks, and the current directory, the home directory and the package itself are refused ([bin/adapters/bootstrap-publication.ts](../bin/adapters/bootstrap-publication.ts), [tests/bin/bootstrap-publication.test.ts](../tests/bin/bootstrap-publication.test.ts)).

### npm install

`package.json` declares no runtime dependencies. A new version of a development dependency is taken only when it is at least a week old ([.npmrc](../.npmrc)). The build stages compiled `hooks/`, `bin/`, and `lib/` plus an explicit asset list and excludes local OpenSpec adapters ([scripts/release/build-package.ts](../scripts/release/build-package.ts), [tests/scripts/package/packaging-behavior.test.ts](../tests/scripts/package/packaging-behavior.test.ts), [tests/repository/package.test.ts](../tests/repository/package.test.ts)). Release smoke checks every `files[]` entry in the tarball, the packed plugin manifest, and the skill's no-remote-runner rule ([scripts/release/package-inspection.ts](../scripts/release/package-inspection.ts), [scripts/release/smoke.ts](../scripts/release/smoke.ts)). The published-package check installs from the registry with `--ignore-scripts`, then runs `version`, `install`, and `doctor` ([scripts/release/verify-published-package.ts](../scripts/release/verify-published-package.ts)). The skill requires a locally resolved CLI and forbids `npx`/`npm exec`; tests pin the settings text ([plugins/feynman/skills/feynman/references/settings.md](../plugins/feynman/skills/feynman/references/settings.md), [tests/repository/package.test.ts](../tests/repository/package.test.ts)).

### GitHub and npm release

[.github/workflows/release.yml](../.github/workflows/release.yml) defaults to `contents: read`; only the publish job gets `contents: write` and `id-token: write`, installs no project dependencies, and publishes through npm OIDC Trusted Publishing. The build job runs `npm ci --ignore-scripts`, runs the full `npm run ci`, and uploads that tarball; checkout does not persist credentials and actions use full commit SHAs. A source gate before upload, release-note edit, and publish requires, for a release event, a tag `v<version>` that matches `package.json`; an existing tag must point at the checked-out commit. A manual run with `dry_run` off needs no tag: the workflow publishes and creates the tag itself; tests pin the gate and permission split ([tests/repository/release-source.test.ts](../tests/repository/release-source.test.ts), [tests/repository/codex-only-package.test.ts](../tests/repository/codex-only-package.test.ts)). [scripts/checks/reproducibility.ts](../scripts/checks/reproducibility.ts) builds twice and fails unless the tarballs are byte-identical.

## What remains risk

- Installed rules, package files, and `node` resolved from `PATH` have no integrity check; tampering with `node_modules` or hook environment variables is not detected. Codex's `/hooks` trust review is outside this repository and cannot be verified here.
- `readStdin` ([bin/adapters/fs.ts](../bin/adapters/fs.ts)) and state/linter `fs.readFileSync` calls have no size limit; `readLimitedFile` exists but no runtime caller uses it. Oversized input can consume memory.
- Corrupt-state self-heal resets `enabled` to true and overwrites an earlier `.bak`; `atomicWrite` follows existing symlinks and preserves mode, so a local attacker able to write in the Codex home can redirect writes. New directories use the process umask.
- The skill's no-remote-runner rule is prompt text, not enforcement; the host must restrict what the model may run.
- `packageManifest` passes `package.json` through, so the tarball still lists devDependencies and development scripts. Registry installs do not install devDependencies or run `prepare`, but the manifest is not minimized.
- Anyone who may start the release workflow by hand can publish without a release tag.
- The last step of the publish job, `npm run test:published`, installs the new package from the registry and runs its commands while the job still has `contents: write` and `id-token: write`; `--ignore-scripts` blocks install scripts, not the commands.
- Branch/tag protections, required reviews, GitHub environment rules, npm Trusted Publisher settings, and the disabled `CI` workflow live outside this repository; pull-request and release acceptance depend on the maintainer's local checks and GitHub/npm administration ([docs/release.md](../docs/release.md)).
- Local `npm ci` runs development dependency install scripts on the maintainer's machine; the release workflow uses `--ignore-scripts`, but local dependencies remain a trust anchor.
