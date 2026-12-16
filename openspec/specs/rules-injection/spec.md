# rules-injection Specification

## Purpose

Specify the fail-safe SessionStart hook that selects and emits the active
feynman rule block as plain text.

## Requirements

### Requirement: session_id path-traversal guard runs before any file access

The hook SHALL reject any session_id value that contains a path separator (`/`, `\`) or a
`..` sequence by calling `process.exit(0)` before reading the flag file or state.json.
A session_id that is absent or empty SHALL pass the guard without error.

#### Scenario: Malicious session_id with path separator

- **WHEN** the SessionStart hook receives a session_id containing `/` or `\`
- **THEN** the hook exits 0 and injects nothing

#### Scenario: Malicious session_id with directory traversal

- **WHEN** the SessionStart hook receives a session_id containing `..`
- **THEN** the hook exits 0 and injects nothing

#### Scenario: Empty session_id passes the guard

- **WHEN** the SessionStart hook receives an empty or absent session_id
- **THEN** the guard does not trigger and the hook continues to the flag-file check

### Requirement: flag-file check gates injection and is written on first activation

The hook SHALL check for the flag file at `$CLIENT_HOME/.feynman-active` after the path-traversal
guard passes. If the flag file does not exist and `state.json` does not exist, the hook SHALL write
a default `state.json` (enabled `true`, Intensity `full`) and then write the flag file before
injecting rules. If the flag file does not exist and `state.json` exists with `enabled` set to
`false`, the hook SHALL exit 0 and inject nothing without writing the flag file.

#### Scenario: First install — neither flag nor state exists

- **WHEN** neither the flag file nor `state.json` exists at hook run time
- **THEN** the hook writes a default `state.json` and flag file, then injects the `full` rule block

#### Scenario: Flag absent, state disabled

- **WHEN** the flag file is absent and `state.json` has `enabled: false`
- **THEN** the hook exits 0 and injects nothing

#### Scenario: Flag present — normal run

- **WHEN** the flag file already exists
- **THEN** the hook skips first-activation bootstrap and proceeds to read state.json

### Requirement: SessionStart removes the flag file when disabled and backs up corrupt state

The SessionStart hook SHALL delete the flag file at `$CLIENT_HOME/.feynman-active`
when `state.json` has `enabled: false`. This keeps the flag absent while feynman
is disabled, so the next run re-evaluates activation from a clean state. The deletion SHALL be
best-effort and tolerate a missing flag file.

#### Scenario: Corrupt state is backed up before recovery

- **WHEN** the SessionStart hook reads a `state.json` that is not valid JSON
- **THEN** the hook preserves the original bytes in `state.json.bak`, restores default state and injects the full block
- **AND** if the backup fails, it leaves the original state intact and injects nothing

#### Scenario: Disabled state removes the flag

- **WHEN** the SessionStart hook reads `state.json` with `enabled: false`
- **THEN** the hook removes the flag file (if present) and exits 0 without injecting

### Requirement: state.json is read to obtain the enabled flag and Intensity

The hook SHALL read `state.json` from `$CLIENT_HOME/.feynman/state.json` to determine the `enabled`
flag and the `intensity` field. Missing state SHALL be bootstrapped; unparseable state SHALL
be backed up before recovery, as established by ADR-0005. Failed recovery SHALL exit 0
and inject nothing. If `enabled` is `false`, the hook SHALL exit 0 and inject nothing.
An unknown or absent `intensity` value SHALL be treated as `full`.

#### Scenario: Corrupt state.json

- **WHEN** `state.json` exists but is not valid JSON
- **THEN** the hook backs up the corrupt bytes, restores defaults and injects the full block

#### Scenario: Disabled in state.json

- **WHEN** `state.json` has `enabled: false`
- **THEN** the hook exits 0 and injects nothing

#### Scenario: Unknown intensity falls back to full

- **WHEN** `state.json` has an `intensity` value not in `["lite", "full", "ultra"]`
- **THEN** the hook treats the Intensity as `full` and injects the `full` rule block

### Requirement: the rule block matching the active Intensity is injected

The SessionStart hook SHALL read the rules file and extract the block whose `<intensity name="...">`
tag matches the active Intensity. If the tags are unbalanced, or if the file has no XML intensity
tags, the hook SHALL inject nothing. If the matched block is empty after trimming, the hook SHALL
inject nothing. The rules file is XML-only; there is no HTML-comment fallback.

#### Scenario: XML format — correct Intensity block extracted

- **WHEN** the rules file contains `<intensity name="lite">…</intensity>` and the active Intensity is `lite`
- **THEN** the content inside that tag (trimmed) is injected

#### Scenario: No XML intensity tags

- **WHEN** the rules file has no `<intensity name="...">` tags
- **THEN** the hook exits 0 and injects nothing

#### Scenario: Unbalanced intensity tags — SessionStart path

- **WHEN** the rules file has mismatched `<intensity>` open/close counts and the hook is SessionStart
- **THEN** the hook exits 0 and injects nothing

#### Scenario: Empty matched block

- **WHEN** the extracted block for the active Intensity is empty after trimming
- **THEN** the hook exits 0 and injects nothing

### Requirement: the injection hook appends the output_style suffix

The SessionStart hook SHALL append the suffix string mapped to the active `output_style` (from the
`OUTPUT_STYLE_SUFFIX` map) to the rules text before writing stdout. The default style `full`, any
unmapped style, and any non-string value map to no suffix.

#### Scenario: Non-default style appends a suffix

- **WHEN** the SessionStart hook injects rules and an `output_style` with a mapped suffix is active
- **THEN** the suffix is appended to the raw rules text written to stdout

#### Scenario: Default or invalid style appends no suffix

- **WHEN** the active `output_style` is `full` (or has no mapped suffix)
- **THEN** no suffix is appended to the injected rules

### Requirement: the injection hook writes plain text to stdout

The SessionStart hook SHALL write the extracted rules text directly to stdout with no wrapping and
no trailing newline.

#### Scenario: SessionStart plain-text output

- **WHEN** the SessionStart hook injects rules successfully
- **THEN** stdout is the raw rules text (no JSON wrapper, no trailing newline)

#### Scenario: No trailing newline

- **WHEN** the hook writes its output to stdout
- **THEN** the last byte written is the last character of the content, not a newline character

### Requirement: Preserve preferences on a read failure

State reconciliation SHALL distinguish an unavailable preference file from successfully read malformed data. An unexpected read error SHALL preserve the preferences, existing backup and active flag.

#### Scenario: A disabled preference file temporarily cannot be read

- **WHEN** SessionStart cannot read a valid disabled state due to an I/O failure
- **THEN** it emits no instruction block and leaves the preference, backup and flag bytes intact

#### Scenario: Invalid JSON was successfully read

- **WHEN** the preference file is readable but contains invalid JSON
- **THEN** the existing backup-before-recovery contract applies

#### Scenario: Inspecting the preference path fails

- **WHEN** a filesystem error prevents SessionStart from determining whether the preference file exists
- **THEN** it leaves the preference, backup and active flag intact and emits no instruction block
