# cli-structure Specification

## Purpose

Keep the feynman CLI entrypoint as a small dispatcher while command behavior
remains implemented and tested in focused modules.

## Requirements

### Requirement: The feynman CLI entrypoint is a thin dispatcher

The entrypoint `bin/feynman.ts` SHALL contain only argument parsing and
dispatch, with each subcommand's implementation imported from its own module,
and SHALL stay within a small fixed line cap. Command bodies SHALL live under
`bin/commands/`, presentation under `bin/cli/`, and Codex/filesystem boundaries
under `bin/adapters/`.
Every subcommand SHALL behave exactly as it did before the split.

#### Scenario: the entrypoint stays a dispatcher

- **WHEN** the structural guard test inspects `bin/feynman.ts`
- **THEN** the file is at or below the line cap and defines no command body
  inline (no `function cmd…` declaration); the test fails if either condition is
  violated

#### Scenario: every command resolves through an imported module

- **WHEN** the CLI runs any subcommand (`install`, `uninstall`, `doctor`,
  `state`, `status`, `bootstrap`, `examples`, `lint`, `version`)
- **THEN** the dispatcher delegates to that command's module under
  `bin/commands/` and the command produces the same output and exit code as
  before the decomposition

#### Scenario: behaviour is unchanged by the split

- **WHEN** the existing CLI and installed-hook integration tests run against the
  decomposed entrypoint
- **THEN** they pass unchanged, confirming no subcommand's behaviour, flags, or
  exit codes drifted during the move

#### Scenario: Responsibilities stay in their modules

- **WHEN** the CLI implementation is inspected
- **THEN** the command bodies for install, doctor, state, bootstrap, examples,
  lint and version are under `bin/commands/`
- **AND** presentation and Codex/filesystem boundaries remain under `bin/cli/`
  and `bin/adapters/`, respectively

### Requirement: feynman-lint checks several files in one run

`feynman-lint` and `feynman lint` SHALL accept one or more file arguments and check them in argument order. A file that cannot be read SHALL be reported on stderr and SHALL NOT stop the other files. The exit code SHALL be the worst of the files: 2, then 1, then 0.

#### Scenario: one file fails

- **WHEN** `feynman-lint good.md bad.md` runs and only `bad.md` has errors
- **THEN** the issues of `bad.md` are printed and the exit code is 1

#### Scenario: one file is missing

- **WHEN** `feynman-lint missing.md bad.md` runs
- **THEN** stderr names `missing.md`, the issues of `bad.md` are still printed and the exit code is 2

#### Scenario: JSON output for one and for several files

- **WHEN** `feynman-lint --json` runs with one file
- **THEN** stdout is one JSON object, as before
- **WHEN** it runs with several files
- **THEN** stdout is one JSON array with one report per readable file, in argument order, each with its `file`
- **AND** an unreadable file has no report; it is named on stderr and the exit code is 2

#### Scenario: repair under --fix

- **WHEN** `feynman-lint --fix a.md missing.md b.md` runs
- **THEN** `a.md` and `b.md` are repaired, `missing.md` is reported and the exit code is 2

#### Scenario: input modes are mutually exclusive

- **WHEN** a `-` argument is given together with files
- **THEN** status is 2, no input is linted, and `--fix` with `-` stays a usage error
