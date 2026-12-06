## Why

The package exports a lint API through `main` (`lint`, `format`, rule registry), but the tarball ships only JavaScript and `tsconfig.build.json` sets `declaration: false`. A TypeScript consumer gets an implicit `any` module or an error, so the API is not usable with types although it is a TypeScript code base.

## What Changes

The build emits declarations (`declaration: true`). The staged `package.json` gets `types` next to `main`, derived from it the same way. Only `lib/` declarations are copied into the tarball; `bin/` and `hooks/` are entrypoints, not API. A test builds the declarations, installs them as a package and type-checks a consumer project, including one error case, so the types are proven to be real.

## Impact

Affects `tsconfig.build.json`, `scripts/build-package.ts` (`packageManifest` is exported for the test, `copyDir` takes a filter), the package tests and the `plugin-install` spec. The tarball grows by 17 small `.d.ts` files (about 12 KB before compression). Runtime code does not change.

## Non-goals

- An `exports` map. Deep imports of `lib/` files keep working as before.
- Declaration maps or source maps.
- Shipping declarations for `bin/` and `hooks/`.
