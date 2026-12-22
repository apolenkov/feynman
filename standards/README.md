# Shared code standard

Common files that repositories copy with `standards:sync` and compare with `standards:check`.

- `eslint.ts` exports `standardEslintConfig`; a repository imports it and adds its own layers and paths.
- `test-syntax.ts` lists banned test patterns: silent skips, `only`, `todo`, tests registered under `if`; `eslint.ts` applies it to `*.test.ts`.
- `tsconfig-base.json` holds the shared strict compiler options; a repository extends it. `lib` names the language only; a repository with browser code adds `DOM` itself.
- `checks.json` lists the mandatory package scripts and the scripts each lefthook stage calls, by name.
- `jscpd.json` (8 lines, 30 tokens, 0 %), `prettier.json` (width 100) and `cspell.json` (shared part) hold the thresholds; a repository connects them: `jscpd --config standards/jscpd.json`, `...import("./standards/prettier.json")`, `"import": ["./standards/cspell.json"]`.
- `verify-hash.ts` checks copied files against `version.json` without network access.

## Connecting ESLint

```ts
import { defineConfig } from "eslint/config";

import { standardEslintConfig } from "./standards/eslint.ts";

export default defineConfig([
  ...standardEslintConfig({ rootDir: import.meta.dirname }),
  {
    files: ["**/*.ts"],
    rules: {
      // Repository-specific layers, paths and exceptions go here.
    },
  },
]);
```

Hooks call scripts by name: `npm run lint`. When the whole run does not fit 10 seconds before a commit,
add a script for changed files, for example `lint:staged`, and call it there; before a push the full script runs.
`project-structure/*` rules are not compared: every repository has its own folder layout.

A repository may be stricter (extra rule, higher severity, smaller numeric limit) without a reason.
A reason in `standards.local.json` is needed only for a removed rule, weaker severity, bigger limit,
a removed type flag, a missing mandatory script or hook call, or a rule setting that cannot be
ranked. A reason without a real difference fails `standards:check`.
