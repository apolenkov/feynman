---
status: accepted
---

# Let one fixed comparison decide what the skill may claim

## Context

The repository is a linter for ASCII diagrams in Markdown and also contains an
experimental skill that asks agents to answer with a diagram. In
[the 3ab9de4 run](../evaluation-single-run.md) the skill had 0 wins, 12 ties and 0
losses against answers from the same model without Feynman on twelve new
tasks. Those answers already had the top comprehension and readability score on
every task, so that run showed no benefit of the skill.

The repository owner decided on 2026-12-06 to rewrite the skill and measure it
again. The skill now builds its answer from a fact ledger, and
[the paired comparison plan](../../evals/paired-comparison-plan.md) was fixed
on 2026-12-07, before any answer was generated.

## Decision

The comparison under that plan, and only it, decides what the project says
about the skill's benefit.

- It runs no earlier than 2026-12-12, with one attempt per task and arm. A
  stopped run is repeated once, and only the repeat counts.
- One Gemini judge through Antigravity and one Codex judge on a GPT model other
  than the generating model score the answers without knowing the arms. A win
  or a loss needs both judges.
- The skill passes only if all five conditions of the plan's pass rule hold:
  1. at least 7 wins and at most 2 losses on the twelve unseen tasks;
  2. a reading score on those tasks not below the answers without Feynman;
  3. no more losses than wins on the fourteen seen tasks;
  4. all eight suppression cases pass;
  5. no skill answer to the unseen or seen tasks has a material error, and no
     skill answer has an instruction violation, by either judge.
- Before the freeze the plan allows only two additions, each by its own commit:
  a replacement generating model if `gpt-5.6-luna` is not offered, and the
  exact identifiers of the two judges.
  Nothing else in the plan changes, before or after the freeze. The freeze file
  records the hashes of the plan, the skill, every task file and the runner
  before the first model call.

On a pass, the README may say that on this run the skill beat answers from the
same model without Feynman, naming the model and the counts. A pass is not the
acceptance in the ASCII transformation protocol and does not meet the
requirement for accurate ASCII explanations.

On a failure, including a repeat run that also stops, the README describes the
skill as experimental and links the report. No new prompt patch or rerun
follows without a new decision by the repository owner, which would supersede
this ADR.

## Consequences

Until the result is known, the README keeps calling the skill experimental, and
the hook text stays as it is. The report keeps every attempt, failure,
per-judge record and disagreement, whatever the outcome. The
`repository-quality` spec already requires a comparison under a plan fixed in
advance and the experimental label after a failure; with the plan, this ADR
records that only a new decision by the owner opens another comparison after a
failure.
