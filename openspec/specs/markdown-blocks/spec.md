# markdown-blocks Specification

## Purpose

Find the fenced blocks of a Markdown file one way for the linter and for autofix, so `feynman lint` and `feynman lint --fix` agree on which lines form a block and on line numbers.

## Requirements

### Requirement: lint and autofix find fence boundaries like CommonMark

The linter and every autofix pass SHALL use one fence rule, as CommonMark defines it for backtick fences. A line that starts with three or more backticks (after leading whitespace) and has no backtick in the rest of the line SHALL open a block. Only a line made of backticks alone, at least as many as the opening run, SHALL close it. Every other line inside a block is content. `~~~` lines are not fences.

#### Scenario: nested fence line

- **WHEN** a ` ```markdown ` fence contains a line ` ```ts `, then a broken frame, then a closing ` ``` `
- **THEN** the ` ```ts ` line does not close the block and the block is byte-identical after `feynman lint --fix`

#### Scenario: inline code is not a fence

- **WHEN** a prose line starts with ` ```npm ci``` ` and a ` ```ts ` fence with a broken frame follows later
- **THEN** the prose line opens no block and the ` ```ts ` fence is byte-identical after `feynman lint --fix`

#### Scenario: a longer fence holds a shorter one

- **WHEN** a plain ` ```` ` fence holds a ` ``` ` line, a frame and another ` ``` ` line
- **THEN** the linter reads one block from the line after the opening ` ```` ` to the line before the closing ` ```` `

### Requirement: the linter skips language-tagged blocks

A non-empty rest of an opening line SHALL make the block language-tagged. The linter SHALL check plain blocks and skip tagged ones, whatever the tag looks like.

#### Scenario: any non-empty tag

- **WHEN** a block opens with ` ``` ts `, ` ```c++ ` or ` ```ts title="a.ts" ` and holds a broken frame
- **THEN** the linter reports nothing for it and `feynman lint --fix` leaves it byte-identical

### Requirement: lint numbers lines the same for every line ending

The linter SHALL end a line at CRLF, CR or LF alike, so every rule reports the same line numbers whichever line ending a file uses.

#### Scenario: CR line endings

- **WHEN** a file with CR line endings has prose directly above a fenced frame
- **THEN** L14 reports the same line as for the same file with LF line endings
