## ADDED Requirements

### Requirement: Prepare the fixed paired comparison

The system SHALL support the fixed comparison in `evals/paired-comparison-plan.md` using reviewed primary tasks and reproducible, blinded judging.

#### Scenario: Verify the frozen task set

- **WHEN** the primary tasks are prepared
- **THEN** twelve independently authored tasks, a sentence coverage record and a verifiable SHA-256 of the fixture bytes are available before formal generation

#### Scenario: Prepare and score a formal run

- **WHEN** the operator prepares a formal comparison and later supplies the completed generation evidence and two independent judge records
- **THEN** the operator can verify the frozen inputs, present the judges with anonymized answers and compute the five published gates using the existing 60-call schedule
