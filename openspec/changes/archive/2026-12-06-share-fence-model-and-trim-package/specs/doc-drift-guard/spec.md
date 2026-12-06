## ADDED Requirements

### Requirement: examples pass the linter in strict mode

The documentation gate SHALL lint every Markdown file under `examples/` with `--strict`, so a lint warning in an example fails `npm run test:docs`.

#### Scenario: example with a warning

- **WHEN** a file under `examples/` has only lint warnings
- **THEN** `npm run test:docs` exits non-zero and names the file
