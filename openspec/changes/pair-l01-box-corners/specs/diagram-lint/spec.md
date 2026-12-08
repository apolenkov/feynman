## ADDED Requirements

### Requirement: A border closes one box

For a visual containing box openers, the linter SHALL use each closing corner at most once, with the nearest unmatched corresponding opener above it at the same display column. Diagnostic locations and grouping SHALL remain stable.

#### Scenario: Two top borders share a single bottom border

- **WHEN** an incomplete box sits above a complete box at the same columns
- **THEN** L01 reports the first box's unmatched top corners and accepts the second box
