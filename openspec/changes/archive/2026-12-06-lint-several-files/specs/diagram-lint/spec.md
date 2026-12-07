## MODIFIED Requirements

### Requirement: CLI accepts a file path or stdin and emits gcc-format or JSON output

`feynman-lint` SHALL accept one or more Markdown paths or `-` for stdin, and report in
gcc-compatible format by default or as JSON with `--json` (an object for one file, an
array for several). Exit status SHALL be 0 without errors, 1 for errors (any issue with
`--strict`), or 2 for usage errors or an unreadable file. `--fix` SHALL apply autofix
in-place and requires file paths. `--explain` SHALL annotate each frame with its
token-cost breakdown without modifying the input.

#### Scenario: default gcc output

- **WHEN** `feynman-lint file.md` is run and the file has one L01 error
- **THEN** the CLI writes a gcc-format line to stdout and exits with code 1

#### Scenario: JSON output

- **WHEN** `feynman-lint --json file.md` is run
- **THEN** the CLI writes a JSON object with `file`, `passed`, and `issues` fields and exits
  with the appropriate code

#### Scenario: --strict promotes warnings to errors

- **WHEN** `feynman-lint --strict file.md` is run and the file has only L06 warnings
- **THEN** the CLI exits with code 1

#### Scenario: --fix repairs frames in-place

- **WHEN** `feynman-lint --fix file.md` is run
- **THEN** misaligned ASCII frames are repaired and the file is written back; exit 0

#### Scenario: Input from stdin

- **WHEN** `feynman-lint -` receives Markdown on stdin
- **THEN** it lints the input using the selected reporting format
- **AND** `feynman-lint --fix -` exits with usage status 2

#### Scenario: Token-cost explanation

- **WHEN** `feynman-lint --explain file.md` checks a file containing frames
- **THEN** it shows the cost breakdown for each frame and the file is unchanged
