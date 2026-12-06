## ADDED Requirements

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

#### Scenario: stdin keeps precedence

- **WHEN** a `-` argument is given together with files
- **THEN** stdin is linted and the files are ignored, and `--fix` with `-` stays a usage error
