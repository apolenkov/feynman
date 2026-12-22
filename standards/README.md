# Shared code standard

Common files that repositories copy with `standards:sync` and compare with `standards:check`.

- `eslint.ts` exports `standardEslintConfig`; a repository imports it and adds its own layers and paths.
- `test-syntax.ts` lists banned test patterns: silent skips, `only`, `todo`, tests registered under `if`; `eslint.ts` applies it to every test in TypeScript: `*.test.*`, `*.spec.*`, `*.check.*`.
- `eslint.ts` also applies ready `eslint-node-test` rules (`only`, `skip`, `todo`, empty tests, repeated titles, constant assertions); `test-syntax.ts` covers only the remainder. A repository that copies the standard adds `eslint-node-test` 1.0.1 to its `devDependencies`. Lint catches the usual forms, not a deliberate disguise: a test runner also has to check the run result (no skipped or todo tests, not fewer tests than expected).
- `layout.ts` exports `layoutConfig`: which folders a repository of each type may have; it checks every file, not only TypeScript. It also exports `standardLayerRules` for dependency-cruiser: no cycles at run time, no tests in working code, `lib` lowest, subjects apart, packages without applications.
- `ls-lint.yml` holds the names of files and folders. `optional/limit-12.yml` holds the limit of 12 sources of one suffix in a folder, `optional/names-chezmoi.yml` the names of a chezmoi repository.
- `tsconfig-base.json` holds the shared strict compiler options; a repository extends it. `lib` names the language only; a repository with browser code adds `DOM` itself.
- `checks.json` lists the mandatory package scripts, the scripts each lefthook stage calls, by name, and the settings file a script must use.
- `jscpd.json` (8 lines, 30 tokens, 0 %), `prettier.json` (width 100) and `cspell.json` (shared part) hold the thresholds; a repository connects them: `jscpd --config standards/jscpd.json`, `...import("./standards/prettier.json")`, `"import": ["./standards/cspell.json"]`.
- `verify-hash.ts` checks copied files against `version.json` without network access. Its script is `standards:verify` in every repository; `standards:check` is the full comparison and exists only in the source repository.

## What is mandatory, and when

At once, in every repository:

1. the copy of this folder with the right hash, `standards:verify` before a push;
2. ESLint: `standardEslintConfig` and `layoutConfig` with the profile the repository names;
3. TypeScript options: `extends` of `tsconfig-base.json`;
4. Prettier with the width of `prettier.json`;
5. layers: `standardLayerRules`;
6. names: `ls-lint.yml`; the profile `chezmoi` adds `optional/names-chezmoi.yml`.

The scripts `unused`, `copies` and `spell` stay mandatory, as in 1.2.1.

Later, each switched on together with moving the folders it concerns:

| Part              | What it forbids                                                                                                                | How to switch it on                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `limit-12`        | more than 12 sources of one suffix in a folder; a number at the end of a folder in `apps/`, `packages/`, `prisma/` (`admin-2`) | `parts`, and a second run: `ls-lint --config standards/optional/limit-12.yml --config .ls-lint.yml` |
| `no-dates`        | a date in a folder name, `openspec/changes/archive`                                                                            | `parts`                                                                                             |
| `no-test-folders` | `tests/`, `test/`, `__tests__/` outside `tests/` of a site and `e2e/`                                                          | `parts`                                                                                             |

Limit of `limit-12`: ls-lint counts each set of suffixes apart, so 7 `*.ts` and 7 `*.service.ts` in one folder pass; `.ts` and `.tsx` without another suffix count together.

`parts` is a list in `standards.local.json`: `"parts": ["no-dates"]`. Another kind of value, an unknown part and an unknown field of the file fail. The source repository has all three.

## Connecting ESLint

```ts
import { defineConfig } from "eslint/config";

import { standardEslintConfig } from "./standards/eslint.ts";
import { layoutConfig } from "./standards/layout.ts";

export default defineConfig([
  ...layoutConfig({ rootDir: import.meta.dirname }),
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

`*.ts`, `*.tsx`, `*.mts` and `*.cts` follow all rules. `*.js`, `*.jsx`, `*.mjs` and `*.cjs` follow the rules that need no types.
Pass the names a browser provides: `standardEslintConfig({ rootDir, browserGlobals: globals.browser })`; a repository with
`*.mjs` or `*.cjs` adds `globals.node` for them after the standard.

A function at the top level of a `*.tsx` file may start with a capital letter: JSX reads a lower-case tag as an HTML element,
and the naming rule cannot see whether a function returns JSX. A nested function may not.

Colors, numbers and repeated strings need names in code and do not need them in tests.

Comments cannot switch a check off: `prettier-ignore` and every command of the spelling check (`cspell:`, its other names with a colon and `LocalWords:`) are errors.
A word the dictionary does not know goes to the word list of the repository.

Rules that depend on the place, each with its reason next to it in `eslint.ts`:

- Tests are `*.test.*`, browser scenarios `*.spec.*` and tests started by hand `*.check.*`: all follow the rules for tests. The length of a function is not counted there: `describe` is a list of tests. Complexity and depth are.
- `${count}` with a number is allowed in a template string; `undefined`, `null`, booleans and objects are not, except `Error`, `URL` and `URLSearchParams`, which print readable text.
- `value == null` is allowed: it asks for `null` and `undefined` at once. Any other `==` is an error.
- `class LoadError extends Error` is allowed; other classes and `this` are not, except in a NestJS application, which is built from classes. Name its folder in
  `standards.local.json`: `"nest": ["apps/api"]`. The `package.json` of that folder must depend on `@nestjs/core`.
- A default export is allowed only in the settings of tools that read it: `eslint.config.ts`, `knip.ts`, `.dependency-cruiser.ts`,
  `prettier.config.ts`, `stylelint.config.ts`, `playwright.config.ts`. Another list goes to the `configFiles` option.
- A test in `*.tsx` may declare a component inside itself; `app/**/route.ts` of Next.js exports `GET`, `POST` and the other methods.
- `typeof import("./module.ts")` is allowed in tests: Vitest types a mocked module this way.
- A repository with Vitest passes its plugin: `standardEslintConfig({ rootDir, vitest })`, where `vitest` is `@vitest/eslint-plugin`.
  Its `unbound-method` replaces the shared rule in tests and allows only `expect(object.method)`; without the plugin the shared rule stays.

## Folders, names and layers

The repository names its profile in `standards.local.json`: `"profile": "toolset"`.

| Profile     | Repository                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------- |
| `materials` | subjects with texts, data, diagrams, decks; the cards of the Backlog program                            |
| `site`      | pages in `site/` or in the root, several publications of one domain, courses with `stages/`, films      |
| `toolset`   | a skill, a plugin with `bin`, `hooks`, `lib` and `rules`, an installer, evals, requirements with checks |
| `monorepo`  | `apps/` and `packages/`                                                                                 |
| `chezmoi`   | home folder settings; chezmoi sets most names                                                           |
| `gradle`    | one Gradle module with its server settings; Gradle, Java and Ansible set the source tree                |

- `"folders": { "cv": "The CV in two languages." }` declares a subject folder of the root that no profile knows, with what it holds.
- `layoutConfig({ rootDir, trees })` describes a root folder more closely than the profile. Each replaced folder has a reason in `"trees"`. A description that lets any folder in (a pattern for any name such as `*` or `[^/]+`, an empty `children`, `ruleId: "foreign"`) is refused at its first level; deeper levels are read in review.
- `"layout": { "old/**": "Moves with the next wave." }` lists paths that wait for a move. A pattern starts with the name of a folder or a file; `**` is refused. A pattern without files fails `standards:check`.
- Decisions of a repository live in `docs/adr`; `docs/decisions` fails in every profile.

Names: `ls-lint --config standards/ls-lint.yml --config .ls-lint.yml`. Names set by GitHub, agents, Docker, Helm, Prisma, Next.js, Ansible, Flyway and Java are in the shared file.
A chezmoi repository runs `ls-lint --config standards/ls-lint.yml --config standards/optional/names-chezmoi.yml --config .ls-lint.yml`: after a prefix such as `run_` any name passes, in `scripts/` too.
A key in the repository file replaces the shared one everywhere; its other names, each with a reason, go there or to `ignore`.
Two limits of ls-lint: a name without an extension is not checked, and only the part before the first dot is, so `a.BadName.ts` passes.

The shared file ignores `node_modules`, `dist` and `coverage` only in the root. A monorepo keeps its own paths in `.ls-lint.yml`:
`{apps,packages}/*/node_modules`, `{apps,packages}/*/dist`, `{apps,packages}/*/coverage`. Do not write `**/node_modules`: ls-lint then walks every dependency tree.

Layers: `forbidden: [...standardLayerRules, /* own layers */]` in `.dependency-cruiser.ts`.
`no-circular` guards the order in which modules start: it fails when every link of a cycle works at run time. An import of a type disappears before the start,
so a cycle with such a link is allowed.
Known limit: with `tsPreCompilationDeps: true` a runtime cycle of three and more modules passes when the same modules also import types backwards:
dependency-cruiser looks at one cycle per import and may take the one through types. With `false` it finds the runtime cycle.
To check by hand, set `tsPreCompilationDeps: false` in `.dependency-cruiser.ts`, run `npm run layers` once and put `true` back; the command line has no option for it.
Do it when modules that import each other's types are split or merged.

## Comparison

`standards:check` compares a repository with this folder:

- the version and the hash of the copy;
- the ESLint rules of every file Git knows, against the rules the standard gives to the same path, so a rule switched off for one folder is seen; a code file that ESLint skips is a difference named by the widest folder without checked code, `ignores:gen/**`;
- the profile, its root folders, the declared folders and the parts;
- type options, the width of Prettier for one real file of each kind (`.ts`, `.tsx`, `.js`, `.css`, `.md`, `.yml`, `.json`; an override for another folder is read in review), the shared layers, the mandatory scripts, hook calls and settings files.

A repository may be stricter (extra rule, higher severity, smaller numeric limit) without a reason. Everything weaker or not comparable needs one in
`standards.local.json`, in the group the message names: `eslint`, `trees`, `tsconfig`, `checks` or `layers`. A reason without a real difference fails too.
The comment of a layer rule is free.

A reason for an ESLint rule names the rule and its place: `"no-restricted-syntax:tools/audit/stryker.ts"` or `"no-magic-numbers:tools/samples/**"`. The place is a glob that starts
with the name of a folder or a file. The same rule in another place stays a difference.

A reason for skipped files repeats that name: `"eslint": { "ignores:gen/**": "The generator writes this folder." }`. A folder that also holds checked code has no such name:
its skipped files are named one by one, so no reason covers more than what is skipped.
A document or data file that ESLint skips counts as `project-structure/folder-structure` switched off: `"project-structure/folder-structure:home/**/*.age"`.

A repository without a root `tsconfig.json` names its type configs: `"tsconfigFiles": ["tsconfig.scripts.json"]`; each is compared.

Checked in review, not by `standards:check`: whether the profile fits the repository, the folders given to dependency-cruiser and its `exclude`,
keys of `.ls-lint.yml` that replace shared ones, and how wide the place of a reason is.

The comparison finds accidental differences. It does not guard against a deliberate bypass: a mandatory script replaced by `true` or `echo` keeps its name and passes.
