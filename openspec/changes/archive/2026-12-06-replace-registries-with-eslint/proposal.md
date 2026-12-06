## Why

Two JSON registries hold the reviewed exceptions to the code rules: `tests/fixtures/size-policy.json` (38 functions and files over the size limits) and `tests/fixtures/mutation-policy.json` (59 functions with local mutation, 225 sites). Each record carries a content hash, so every edit to an excepted function also edits a registry record, and the records sit far from the code they excuse. Six test and helper files (1 794 lines), among them a TypeScript scanner, keep the registries in step with the code, and `eslint-suppressions.json` repeats the size counts. ESLint can hold the same exceptions next to the code: a disable directive with its reason, checked for being used.

## What Changes

- A rule `feynman/no-local-mutation` reports local mutation in `bin/`, `hooks/`, `lib/` and `scripts/`: `let` and `var` declarations, assignments, `++` and `--`, `delete`, and calls of array, map, set and builder mutators by name. It is the built-in `no-restricted-syntax` rule under a second name, so it does not share options or directives with the dynamic-import restriction in `lib/`. On the current code it reports exactly the 225 sites of the mutation registry.
- Assignment to `process.exitCode` outside a function whose name ends in `main` is an error in `bin/`, `hooks/` and `scripts/`; in `lib/` `process` is already a restricted global.
- Each registry record becomes a directive at the code it covers, with the record's reason and test after `--`: an `eslint-disable`/`eslint-enable` pair around each function with local mutation, `eslint-disable-next-line max-lines-per-function` above each long function, and `eslint-disable max-lines` at the top of each long file.
- `linterOptions.reportUnusedDisableDirectives` is `error`, and `@eslint-community/eslint-plugin-eslint-comments` rejects a directive without a reason, a disable without its enable and a directive for all rules.
- The snapshot helpers of `scripts/ascii-delivery.ts` move unchanged to `scripts/ascii-delivery-snapshots.ts`, so that the file stays under 20 000 bytes with its directives.
- The registries, `eslint-suppressions.json`, the scanner, the size measurement and their tests are removed. A sentinel test shows that the effective configuration rejects each mutation kind, a long function, an unused directive, a directive without a reason and an unpaired disable.

## Impact

Affects `eslint.config.mjs`, `package.json`, `package-lock.json`, the 38 + 59 excepted places in `bin/`, `lib/` and `scripts/`, `tests/`, `.prettierignore`, `CONTRIBUTING.md`, `docs/architecture.md`, `openspec/specs/repository-quality/spec.md` and `openspec/specs/repository-quality/strict-code.md`. Runtime behavior does not change.

What is given up: a registry record failed when the code inside an excepted function changed, because its hash changed. A directive keeps covering the function after such a change, so review of the diff takes over that check. A new function over a limit, a new function with mutation, or a directive that no longer suppresses anything still fails lint.

## Non-goals

- Reducing the number of exceptions. Each directive keeps the reason of its record word for word.
- A custom ESLint rule or a check of directive text beyond what the plugin provides.
