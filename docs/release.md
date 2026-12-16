# Release guide

This is the release contract for `@albinocrabs/feynman`. Release ownership is
the repository maintainer; CI and the GitHub Release workflow are the gates.

## Preconditions

```bash
git status --short --branch
npm ci
npm run ci
```

Use Node.js 22.18 or newer. The working tree must be clean before the version
bump.

Native integration checks also need the Codex CLI version pinned in
[tools/codex/package.json](../tools/codex/package.json) on `PATH`. CI, release rehearsal
and publishing install the same version from the lockfile in `tools/codex`.
Validate native compatibility when updating that lockfile.
With `CI=true`, a missing or unresponsive app-server fails the native tests.
A local run without Codex may skip them, which is incomplete acceptance;
inspect the test summary and require zero skips before release. These tests
use temporary homes and do not require a successful model request.

## Package reproducibility

Run the package check after `npm ci` and before publishing:

```bash
node scripts/check-reproducibility.ts
```

It runs `scripts/build-package.ts` twice in sequence, keeps the second tarball
in `dist/`, and accepts only byte-identical package bytes. It prints the
retained tarball's SHA-256. Run it in a worktree where no user, editor, or
process changes source files, lockfiles, or installed dependencies until it
finishes. The checker fingerprints the workspace before and after each build,
excluding its generated outputs; concurrent changes that are reverted before a
snapshot cannot be detected.

## Version and notes

1. Curate the top `[Unreleased]` section in `CHANGELOG.md`.
2. Run `node scripts/feynman-bump.ts <version> --dry-run`.
3. Run the bump with its explicit commit, tag, and push flags:

```bash
node scripts/feynman-bump.ts <version> --commit --tag --push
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

The CI run on a pull request uses only the Ubuntu matrix, and the release
workflow runs on Ubuntu only. After the tag is pushed and while `main` still
points at the tagged commit, run the full set on it and wait for the macOS job
to pass:

```bash
gh workflow run ci.yml --ref main
```

Then create a GitHub Release for the pushed tag:

```bash
gh release create v<version> --title "<version>" --target main \
  --notes-file <release-notes.md>
```

The release workflow checks out the tag, runs the full CI/build gate, uploads
the package artifact, and publishes it through npm Trusted Publishing (GitHub
OIDC). It then verifies registry propagation and runs the published-package
smoke test. The workflow has the required `id-token: write` permission and
does not receive an npm publish token. Both jobs read their exact Node.js version from
[.node-version](../.node-version) and check that its bundled npm meets the Trusted
Publishing minimum of 11.5.1 before proceeding.
When adopting a Node.js security or maintenance release, update `.node-version` manually in a PR and run the release dry run with the new pin.

Before any publishing write, the workflow derives `v<version>` from the checked
out `package.json`. A release event must name that exact tag, and any fetched tag
with that name must resolve to the checked-out `HEAD`, including annotated tags.
A publishing dispatch may omit a tag so the workflow can create it, but it must
stop if that version tag already points to another commit. This keeps npm,
GitHub Release, and source provenance bound to one commit.

Workflow permissions default to `contents: read`. Only the publishing job gets
repository write and OIDC permissions; `dry_run=true` runs a separate read-only
job. Release runs are serialized, and checkout does not persist Git credentials.
The exact artifact built and smoke-tested by CI is uploaded and published
without rebuilding it afterward. Third-party actions are pinned to full commit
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

## Fixture commit 1fb1989 in the v2.1.0 history

The v2.1.0 and v2.1.1 tags contain two commits that are not ordinary work.
This is what the repository history shows about them.

- `1fb1989` (2026-09-05 02:49 +0300) has the author
  `Fixture <fixture@example.invalid>` and the message
  `feat: change API` / `BREAKING CHANGE: removed old API`. The test
  "regenerates the current section twice without deleting older releases" in
  `tests/generate-changelog.test.ts` at `336f480` ran `git commit --allow-empty`
  with exactly that author and message. It built the Git environment from
  `process.env`, so it kept every inherited `GIT_*` variable.
- The commit's content is a version bump from 2.0.0 to 2.0.1 in the four
  release files of `scripts/feynman-bump.ts`: `package.json`,
  `package-lock.json`, `plugins/feynman/.codex-plugin/plugin.json` and
  `CHANGELOG.md`.
- `ff2a123` (02:56, about six minutes later), "fix(release): restore verified source
  after rehearsal isolation failure", reverts exactly those five lines. The
  history was not rewritten, so both commits stay in it.
- `509383f` (04:08) adds `tests/helpers/git-environment.ts`. Its
  `gitFixtureEnvironment` drops every inherited `GIT_*` variable and sets
  `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1`. A regression test
  points `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`
  and `GIT_CONFIG_*` at a protected repository, makes a fixture commit and
  checks that the protected repository did not change.
- `178e9bd` (2026-10-11) applies the same isolation to the process
  environment, so child processes inherit it too. Its message records that
  fixtures inherit repository variables when tests run from a Git hook in a
  linked worktree.

A fixture commit that inherits a repository's `GIT_DIR` and `GIT_INDEX_FILE`
commits that repository's staged files, which is the case the 509383f
regression test covers. The history does not record which command ran the
tests at 02:49 or why the 2.0.1 bump was staged then.

A test that runs a real `git` process must use `gitFixtureEnvironment` or
`withGitFixtureEnvironment` from `tests/helpers/git-environment.ts`. The other
tests that mention `git` pass a fake command runner.
