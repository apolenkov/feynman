## ADDED Requirements

### Requirement: the parser recognises both tree branch forms

The parser SHALL treat a block as a diagram when a line starts, after optional spaces, tabs, `|` or `│`, with an ASCII tree branch `+--` followed by a space or a tab, in the same way as for `├──` and `└──`. `+-->`, `+---`, `+--x` and a bare `+--` SHALL NOT count as tree branches. The scan SHALL stay linear in the length of the block.

#### Scenario: ASCII tree

- **WHEN** a paragraph holds a line `Project` followed by `+-- src` and `+-- tests`
- **THEN** the parser reports one diagram, as it does for the same tree drawn with `├──` and `└──`

#### Scenario: flow branch and table border

- **WHEN** a paragraph holds only a line `+--> see below` or `+---+---+`
- **THEN** the parser reports no diagram
