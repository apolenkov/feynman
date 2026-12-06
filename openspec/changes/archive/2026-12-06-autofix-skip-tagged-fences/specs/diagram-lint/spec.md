## ADDED Requirements

### Requirement: autofix never rewrites language-tagged fences

Autofix SHALL leave every line of a fence opened with a language tag unchanged, whether or not plain fences are processed. Plain ``` fences SHALL be processed only when the caller opts in, as `feynman lint --fix` does.

#### Scenario: code fence under --fix

- **WHEN** `feynman lint --fix file.md` runs on a file with a ```ts or ```bash fence containing box-drawing characters or arrows
- **THEN** the fence content is byte-identical after the run

#### Scenario: plain fence under --fix

- **WHEN** the same content sits in a plain ``` fence
- **THEN** autofix repairs it as before
