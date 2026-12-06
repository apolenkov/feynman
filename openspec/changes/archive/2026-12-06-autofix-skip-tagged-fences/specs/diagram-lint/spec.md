## ADDED Requirements

### Requirement: autofix never rewrites language-tagged fences

Autofix SHALL leave every line of a fence opened with a language tag unchanged, whether or not plain fences are processed. Plain ``` fences SHALL be processed only when the caller opts in, as `feynman lint --fix` does.

#### Scenario: code fence under --fix

- **WHEN** `feynman lint --fix file.md` runs on a file with a ```ts or ```bash fence containing box-drawing characters or arrows
- **THEN** the fence content is byte-identical after the run

#### Scenario: plain fence under --fix

- **WHEN** the same content sits in a plain ``` fence
- **THEN** autofix repairs it as before

### Requirement: autofix finds fence boundaries like CommonMark

Every autofix pass SHALL use one fence rule, as CommonMark defines it for backtick fences. A line that starts with three or more backticks (after leading whitespace) and has no backtick in the rest of the line SHALL open a block, and a non-empty rest SHALL make the block language-tagged. Only a line made of backticks alone, at least as many as the opening run, SHALL close it. Every other line inside a block is content. `~~~` lines are not fences.

#### Scenario: nested fence line

- **WHEN** a ```markdown fence contains a line ```ts, then a broken frame, then a closing ```
- **THEN** the ```ts line does not close the block and the block is byte-identical after `feynman lint --fix`

#### Scenario: inline code is not a fence

- **WHEN** a prose line starts with ```npm ci``` and a ```ts fence with a broken frame follows later
- **THEN** the prose line opens no block and the ```ts fence is byte-identical after `feynman lint --fix`
