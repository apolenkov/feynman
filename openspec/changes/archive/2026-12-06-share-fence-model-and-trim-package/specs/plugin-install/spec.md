## ADDED Requirements

### Requirement: the package ships only the lint rules reference from docs

The npm package SHALL include `docs/lint-rules.md`, the reference that lint output links to, and SHALL include no other file under `docs/`. Research notes, evaluation reports, planning documents and decision records stay in the repository.

#### Scenario: packed documentation

- **WHEN** `npm run build` packs the package
- **THEN** `docs/lint-rules.md` is the only packed file under `docs/`
