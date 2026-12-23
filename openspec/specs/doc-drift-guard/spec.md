# doc-drift-guard Specification

## Purpose

Keep live documentation aligned with the supported Node.js and packaging
contract by rejecting superseded toolchain statements.

## Requirements

### Requirement: Superseded toolchain contract is blocked on live surfaces

The documentation gate `scripts/checks/docs.ts` SHALL exit nonzero when a
superseded toolchain phrase appears in live tracked text. Live surfaces are
all tracked text files except `docs/adr/`, `CHANGELOG.md`, its older releases in
`docs/changelog-earlier.md`, `openspec/changes/` and the guard script itself.
CI SHALL run it through `npm run test:docs` and `npm run ci`.

#### Scenario: Stale phrase on a live surface fails the gate

- **WHEN** a tracked file outside the decision-record paths (e.g. `install.sh`
  or `AGENTS.md`) contains `Node >= 18`
- **THEN** `npm run test:docs` exits non-zero and names the offending file and phrase

#### Scenario: The same phrase inside a decision record passes

- **WHEN** `CommonJS-only` or `no build step` appears only inside `docs/adr/`,
  `CHANGELOG.md`, `docs/changelog-earlier.md`, or an `openspec/changes/` proposal that quotes it as superseded
- **THEN** `npm run test:docs` passes — decision records are excluded by design

#### Scenario: A clean tree passes

- **WHEN** no superseded phrase appears on any live surface
- **THEN** `npm run test:docs` passes with no drift findings

#### Scenario: The fixed set of superseded phrases

- **WHEN** live tracked text includes any exact phrase in the fixed set
  `CommonJS-only`, `CommonJS only`, `Node >= 18`, `Node.js >= 18`, or
  `no build step`
- **THEN** the gate exits nonzero
- **AND** listing the phrases in the guard's source-of-truth constants does
  not itself trigger a finding

### Requirement: Forbidden phrases are a single named constant

The forbidden-phrase set and the excluded decision-record paths SHALL be defined
as named constants in `scripts/checks/docs.ts`, not inlined as magic strings at
the call site, so the contract being enforced is auditable and editable in one
place.

#### Scenario: Auditing the enforced contract

- **WHEN** a maintainer opens `scripts/checks/docs.ts`
- **THEN** the full list of forbidden phrases and excluded paths is readable as
  named constants without tracing through scan logic

### Requirement: Report incomplete drift inspection

The drift check SHALL fail and identify the tracked live path if an unexpected read error prevents inspection. It SHALL keep document contents out of the error.

#### Scenario: A live tracked file cannot be read

- **WHEN** a tracked live path yields an I/O error during the drift sweep
- **THEN** the command returns a nonzero status and names the affected path

#### Scenario: A document was removed from the working tree

- **WHEN** an otherwise clean sweep encounters an intentionally removed file
- **THEN** the existing removal policy continues to apply

### Requirement: examples pass the linter in strict mode

The documentation gate SHALL lint every Markdown file under `examples/` with `--strict`, so a lint warning in an example fails `npm run test:docs`.

#### Scenario: example with a warning

- **WHEN** a file under `examples/` has only lint warnings
- **THEN** `npm run test:docs` exits non-zero and names the file
