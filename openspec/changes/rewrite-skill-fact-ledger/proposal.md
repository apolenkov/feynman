## Why

The last comparison of the skill with a plain answer, `docs/evaluation-3ab9de4.md`, ended with 0 wins, 12 ties and 0 losses on the twelve new tasks. The plain answer already had the maximum comprehension and readability score on all twelve, so no candidate could win on that rubric. The differences were factual: the skill made no material factual error where the plain answer made four, but it lost a required fact when it narrowed the scope of a focused question (task 25) and asked a two-part question where one was requested (task 18). That report stops further model experiments until the repository owner decides on the skill's purpose. On 2026-12-06 the owner decided to rewrite the skill and measure it again.

## What Changes

- `plugins/feynman/skills/feynman/SKILL.md` is rewritten around a fact ledger: number every atomic fact in scope, render each one as a visual item, then check the count and read every row back. It keeps the settings section, the catalog-loading rule and the no-CLI rule.
- The rewrite names the two failures above: a focused answer keeps every fact the answer depends on, and a requested question is one request with one question mark.
- `evals/paired-comparison-plan.md` fixes, before any generation, how the rewritten skill is compared with a plain answer: conditions, tasks (including twelve tasks written by someone who has not seen the skill), the per-task outcome, the pass rule and what happens on failure.
- `repository-quality` gets a requirement that a rewritten skill is compared with a plain answer under a rule fixed before generation, and that a failed comparison leaves the skill marked experimental.

## Impact

Affects `plugins/feynman/skills/feynman/SKILL.md`, `evals/paired-comparison-plan.md`, `evals/README.md` and the `repository-quality` spec. No code, hook text or linter behaviour changes. The frozen ASCII transformation protocol and its task file stay unchanged.

## Non-goals

- Running the comparison. It starts no earlier than 2026-12-12.
- The runner option that reads the new task file and runs only two arms. It is a separate pull request with tests, merged before the freeze.
- Aligning `rules/feynman-contract.md` with what the linter checks (tree syntax, the 80-column limit, edge rows). That needs the owner's decision.
- Changing the hook contract text or the README positioning of the skill before the result is known.
