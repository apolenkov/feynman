## ADDED Requirements

### Requirement: L01 — a frame without a top row is still checked

The linter SHALL run L01 whenever a Visual has a top corner or a whole-row
bottom border `└─…─┘`, even when the Visual has no top corner, and SHALL report
each bottom corner that has no top corner above it at the same display column.
A tree branch row such as `└── item` SHALL NOT count as a bottom border.

#### Scenario: bottom border without a top row

- **WHEN** a Visual holds only a bordered content row `│ A │` and a bottom border `└───┘`, with no top corners
- **THEN** L01 reports both bottom corners as orphans at the bottom-border line

#### Scenario: tree that has no frame

- **WHEN** a Visual holds `root`, `├── a`, and `└── b` and no top corner or whole-row bottom border
- **THEN** L01 reports nothing
