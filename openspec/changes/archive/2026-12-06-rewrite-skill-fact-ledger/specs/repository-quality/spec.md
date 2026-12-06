## ADDED Requirements

### Requirement: a rewritten skill is compared with answers without Feynman under a plan fixed in advance

A rewritten skill SHALL be compared with the same model answering without Feynman under a plan committed before generation. The plan SHALL fix the conditions, task files, per-task outcome and pass rule, and the hashes of the task files SHALL be recorded before the first model call. Tasks SHALL include tasks written by someone who has not seen the skill. Every attempt SHALL be kept, and the rule SHALL NOT change after outputs are seen.

#### Scenario: the plan is committed before generation

- **WHEN** generation for a comparison starts
- **THEN** the committed plan and the frozen hashes of its task files already exist
- **AND** every attempt, including failures, is kept in the report

### Requirement: a failed comparison leaves the skill marked experimental

If a comparison does not meet the pass rule of its plan, the README SHALL describe the skill as experimental and link the report.

#### Scenario: the comparison fails its rule

- **WHEN** the skill does not meet the pass rule of the committed plan
- **THEN** the report records the failure with every attempt
- **AND** the README describes the skill as experimental and links that report
