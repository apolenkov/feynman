# Release guide

This is the release contract for `@albinocrabs/feynman`. Release ownership is
the repository maintainer; `npm run ci` on your computer and the GitHub Release
workflow are the gates. The `CI` workflow is disabled on GitHub. A pull request
requires one status check, CodeQL `Analyze`.

## Preconditions

```bash
git status --short --branch
npm ci
npm ci --prefix tools/codex --ignore-scripts
PATH="$PWD/tools/codex/node_modules/.bin:$PATH" npm run ci
```

Use Node.js 22.18 or newer. The working tree must be clean before the version
bump. Up-to-date pushes and deletion-only pushes need no local checks. For every other push,
including a mix of updates and deletions, the pre-push hook verifies that each outgoing commit
matches HEAD and compares tracked bytes before and after the ordered local checks. Dirty trees
and hidden index flags block these pushes. Do not edit the working tree during the checks.

Native integration checks also need the Codex CLI version pinned in
[tools/codex/package.json](../tools/codex/package.json) on `PATH`. CI, release rehearsal
and the release build install the same version from the lockfile in `tools/codex`.
Validate native compatibility when updating that lockfile.
Native checks live in `tests/**/*.check.ts`: `npm test` does not run them, while
`npm run test:native` and the coverage gate of `npm run ci` do. A missing or
unresponsive app-server fails that lane; nothing in it is ever skipped. The
actionlint check reaches the network unless the pinned archive is already cached.
These tests use temporary homes and do not require a successful model request.

## Package reproducibility

Run the package check after `npm ci` and before publishing:

```bash
node scripts/checks/reproducibility.ts
```

It runs `scripts/release/build-package.ts` twice in sequence, keeps the second tarball
in `dist/`, and accepts only byte-identical package bytes. It prints the
retained tarball's SHA-256. Run it in a worktree where no user, editor, or
process changes source files, lockfiles, or installed dependencies until it
finishes. The checker fingerprints the workspace before and after each build,
excluding its generated outputs; concurrent changes that are reverted before a
snapshot cannot be detected.

## Version and notes

1. Curate the top `[Unreleased]` section in `CHANGELOG.md`.
2. Run `node scripts/release/version-bump.ts <version> --dry-run`.
3. Run the bump with its explicit commit, tag, and push flags:

```bash
node scripts/release/version-bump.ts <version> --commit --tag --push
```

The script updates `package.json`, `package-lock.json`, and the native Codex
manifest. A populated `[Unreleased]` section is promoted to the versioned
section; conventional commits are only a fallback when notes are absent. It
then runs the full `npm run ci` gate before it can create a commit or tag.
If preparation fails, it restores the original bytes of all four release files
and reports any restoration failure. Commit, tag and push happen after this
reversible preparation phase.

Repeated changelog generation preserves curated versioned notes. Generated
sections carry a checksum comment and are replaced only while their contents
remain unchanged. Editing a generated section makes it curated; unmarked older
sections are also preserved. A current-version heading is never duplicated to
promote additional `[Unreleased]` notes: those notes remain pending for review.

## GitHub publication

Pull request checks run on your computer: the `CI` workflow is disabled on
GitHub and runs only after it is enabled. The release workflow runs on Ubuntu
only. After the tag is pushed and while `main` still points at the tagged commit,
enable `CI`, run the full set on it and wait for the macOS job to pass:

```bash
gh workflow enable ci.yml
gh workflow run ci.yml --ref main
```

Then create a GitHub Release for the pushed tag:

```bash
gh release create v<version> --title "<version>" --target main \
  --notes-file <release-notes.md>
```

The release workflow checks out the tag. Its build job runs the full CI/build
gate and uploads the package artifact; its publish job downloads that artifact
and publishes it through npm Trusted Publishing (GitHub OIDC). It then verifies registry propagation; a separate read-only job without OIDC access runs the published-package smoke test. The workflow
does not receive an npm publish token. Every job reads its exact Node.js version from
[.node-version](../.node-version) and check that its bundled npm meets the Trusted
Publishing minimum of 11.5.1 before proceeding.
When adopting a Node.js security or maintenance release, update `.node-version` manually in a PR and run the release dry run with the new pin.

Before any publishing write, the workflow derives `v<version>` from the checked
out `package.json`. A release event must name that exact tag, and any fetched tag
with that name must resolve to the checked-out `HEAD`, including annotated tags.
A publishing dispatch may omit a tag so the workflow can create it, but it must
stop if that version tag already points to another commit. This keeps npm,
GitHub Release, and source provenance bound to one commit.

Workflow permissions default to `contents: read`. Only the publish job gets
repository write and OIDC permissions, and it installs no dependencies; the
build and rehearsal jobs install them with `npm ci --ignore-scripts`.
`dry_run=true` runs a separate read-only job. Release runs are serialized, and
checkout does not persist Git credentials. The exact artifact built and
smoke-tested by the build job is published without rebuilding it. Third-party actions are pinned to full commit
SHAs verified against their official repositories; Dependabot proposes updates.

### One-time npm configuration

In npm package settings for `@albinocrabs/feynman`, add a **Trusted Publisher**
of type **GitHub Actions** with these exact values:

- GitHub user or organization: `apolenkov`
- Repository: `feynman`
- Workflow filename: `release.yml`
- Allowed action: `npm publish`
- Environment: leave empty

Use npm's package settings rather than copying credentials into local files or
chat. After the first successful OIDC release, remove the obsolete GitHub
repository secret named `NPM_TOKEN`.

For a non-publishing rehearsal, use the workflow's `dry_run=true` dispatch.
Validate workflow syntax locally with `actionlint` before changing the release
flow. A local check cannot prove registry permissions or OIDC publication;
retain evidence from an authorized GitHub run for those claims.

## Post-release verification

```bash
gh release view v<version> --json tagName,isDraft,isPrerelease,url
npm view @albinocrabs/feynman@<version> version
npx -y @albinocrabs/feynman@<version> version
```

Confirm that `main`, the tag, GitHub Release, and npm version all refer to the
same package version. Keep the successful release run as operational evidence;
remove only obsolete or failed runs when performing repository housekeeping.
