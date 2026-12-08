## MODIFIED Requirements

### Requirement: L07 — Mermaid and ASCII Visuals must not coexist in the same response

The linter SHALL report a warning (L07) when a response contains a fenced `mermaid` block alongside an ASCII Visual outside that block. Box-drawing characters, tree connectors, and arrow-flow `[box]-->` patterns inside a Mermaid fence SHALL NOT count as ASCII Visual indicators. Only one format SHALL be used throughout. Severity: **warn**. The rule operates on the full response text, not on a single AST node.

#### Scenario: Mermaid only

- **WHEN** the response contains a `mermaid` fence and no ASCII Visual outside it
- **THEN** L07 does not report any issue

#### Scenario: Mermaid alongside ASCII tree

- **WHEN** the response contains a `mermaid` fence and a real ASCII tree (`├──`/`└──`) outside that fence, not inside the Mermaid block
- **THEN** L07 reports a warning

#### Scenario: box-drawing labels in Mermaid

- **WHEN** a `mermaid` fence contains box-drawing characters only inside labels and node text
- **THEN** L07 does not treat them as ASCII Visual indicators and reports no issue

#### Scenario: tree connector labels in Mermaid

- **WHEN** a `mermaid` fence contains `├──` or `└──` only inside labels and node text
- **THEN** L07 does not treat them as ASCII Visual indicators and reports no issue

#### Scenario: opening-fence location

- **WHEN** L07 reports coexistence for a Mermaid block
- **THEN** the warning points at that block's opening fence line

#### Scenario: ASCII Visual after Mermaid

- **WHEN** an ASCII Visual appears outside and after a `mermaid` fence
- **THEN** L07 reports a warning
