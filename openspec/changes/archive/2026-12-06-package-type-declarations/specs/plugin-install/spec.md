## ADDED Requirements

### Requirement: the published package declares its library API

The published package SHALL ship type declarations for the API behind `main` and SHALL name the entry declaration in `types`. Declarations SHALL be built with the package, so they cannot drift from the code. Only `lib/` declarations SHALL ship, because the CLI and hook entries in `bin/` and `hooks/` are not importable API. Their relative imports SHALL name `.js` files, which every TypeScript version resolves.

#### Scenario: consumer type-checks against the package

- **WHEN** a TypeScript project with `module: NodeNext` and `skipLibCheck: false` imports `lint` from the built package
- **THEN** it compiles, and assigning `lint(text).issues.length` to a `string` fails with TS2322

#### Scenario: tarball contents

- **WHEN** the tarball is listed
- **THEN** `package.json` has `types: lib/lint/index.d.ts`, `lib/` holds `.d.ts` files and `bin/` and `hooks/` hold none
- **AND** no `.d.ts` file imports a `.ts` path
