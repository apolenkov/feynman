## Why

`feynman lint` takes one file per run and rejects a second one with "too many file arguments". A repository with many Markdown files needs a shell loop or `xargs`, and the loop hides which file decided the exit code. Linters such as ESLint and markdownlint take a list of files.

## What Changes

The CLI accepts several files. They are checked in order, an unreadable file does not stop the rest, and the exit code is the worst one (2, then 1, then 0). `--json` keeps one object for one file and prints an array for several; an unreadable file has no entry in it, the error goes to stderr. `--fix` repairs every readable file and sets the exit code instead of calling `process.exit`, so the messages for many failed files are not cut off in a pipe. The argument parser and the entry point are split into small functions, so the size exceptions for `parseArguments` and `main` are gone.

## Impact

Affects `bin/cli/lint-arguments.ts`, `bin/feynman-lint.ts`, the help texts, `README.md`, the tests and the requirement "CLI accepts a file path or stdin" in `diagram-lint` (it said one path and one JSON object; the new requirement is in `cli-structure`). `docs/lint-rules.md` is not touched: it is over the size guard limit already. The one-file behaviour, output and exit codes do not change. The error "too many file arguments" no longer exists, so `feynman-lint a b --help` now prints the help instead of failing.

## Non-goals

- Glob expansion inside the CLI. The shell expands `docs/*.md`.
- A combined JSON object for several files with a total. The array keeps each report as it was.
- Reading a list of files from stdin.
