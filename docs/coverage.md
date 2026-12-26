# Coverage

`npm run coverage` emits `coverage/lcov.info` and enforces at least 86% branch
coverage and 92% function coverage through Node's built-in coverage thresholds.
`npm run check:coverage` is the line-coverage gate used by local CI and GitHub
Actions: it requires at least 95% of the aggregate LCOV `LH`/`LF` lines.
Incomplete, duplicate, non-numeric and inconsistent line-total fields are
rejected before calculation.

The gate also requires a coverage record for every first-party TypeScript file
under `bin/`, `evals/`, `hooks/`, `lib/` and `scripts/`, plus the executable
`eslint.config.ts`. Missing sources and arbitrary records outside that inventory
fail acceptance. Tests are excluded from the production measurement,
as are `standards/eslint.ts`, `standards/layout.ts` and
`standards/test-syntax.ts`: they are copies checked by hash, and their own tests
live with the shared standard. New production TypeScript files join the
inventory automatically; there are no unmeasured production-file exceptions.

The configuration file has an explicit inventory entry, so its lines stay in the
denominator even when they are fully covered. To list the
current executable sources and compare them with the measured LCOV records, run
`npm run coverage && npm run check:coverage`. The checker prints each expected
path, the LCOV record count and any missing or unexpected paths.

The same test-result gate checks a minimum of 953 passing fast tests, three
passing native tests, and 956 passing tests in the combined coverage lane. Any
failed, skipped, todo or cancelled test, missing summary, or incomplete count
fails the command. Coverage emits TAP diagnostics and retains the LCOV file;
its line, branch and function thresholds are unchanged.

## Meaning of the evidence

The aggregate is a floor, not proof of correctness. Negative tests separately
exercise malformed data, process failure, cleanup failure, atomic writes,
rollback, source drift, missing coverage and unavailable commands. Script tests
use temporary repositories and explicit fake command boundaries; real local
process-adapter tests cover environment inheritance and `ENOENT`. They do not
claim live model, registry or deployment success. Real packaging smoke and live
skill evaluations remain separate acceptance evidence.
