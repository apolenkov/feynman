## MODIFIED Requirements

### Requirement: Review growth of implementation units

The project SHALL review implementation modules above 300 significant lines and functions above 50 significant lines. A retained exception SHALL be an ESLint disable directive at the function or file it covers that names the rule, the reason and the test that protects its behavior. Lint SHALL fail on a directive that no longer suppresses a violation. A reduction elsewhere SHALL NOT offset a new exception.

#### Scenario: A change introduces a long function

- **WHEN** a production or automation function exceeds the review threshold for the first time
- **THEN** the change must either separate cohesive responsibilities with characterization tests or document a specific reviewed exception

#### Scenario: An existing exception changes identity

- **WHEN** a reviewed exception disappears and another symbol crosses the same threshold
- **THEN** the new symbol requires its own review even if the total violation count stays constant

#### Scenario: An exception outlives its violation

- **WHEN** a function with a size exception falls below the threshold
- **THEN** lint fails until its directive is removed
