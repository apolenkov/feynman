---
status: accepted
---

# Let one fixed comparison decide what the skill may claim

## Context

The skill is the product: it turns text into a visual that a reader can check
against the source. In [the 3ab9de4 run](../evaluation-3ab9de4.md) it had 0
wins, 12 ties and 0 losses against answers from the same model without
Feynman on twelve new tasks. Those answers already had the top comprehension
and readability score on every task, so that run showed no benefit of the
skill.

The repository owner decided on 2026-12-06 to rewrite the skill and measure it
again. The skill now builds its answer from a fact ledger, and
[the paired comparison plan](../../evals/paired-comparison-plan.md) was fixed
on the same day, before any answer was generated.

## Decision

The comparison under that plan, and only it, decides what the project says
about the skill's benefit.

- It runs no earlier than 2026-12-12, with one attempt per task and arm. A
  stopped run is repeated once, and only the repeat counts.
- One Gemini judge through Antigravity and one Codex judge on a GPT model other
  than the generating model score the answers without knowing the arms. A win
  or a loss needs both judges.
- The skill passes only if all five conditions of the plan's pass rule hold:
  at least 7 wins and at most 2 losses on the twelve unseen tasks; a reading
  score on those tasks not below the answers without Feynman; no more losses
  than wins on the fourteen seen tasks; all eight suppression cases pass; no
  answer of the skill to the unseen or seen tasks has a material error; and no
  answer of the skill has an instruction violation.
- The plan, the task files and the pass rule do not change after the freeze or
  after any output is seen.

On a pass, the README may say that on this run the skill beat answers from the
same model without Feynman, naming the model and the counts.

On a failure, including a repeat run that also stops, the README describes the
skill as experimental and links the report. No new prompt patch, rerun or
relaxed rule follows without a new decision by the repository owner, which
would supersede this ADR.

## Consequences

Until the result is known, the README and the hook text describe the skill as
they do now. Every attempt, failure and judge record is reported, whatever the
outcome. The `repository-quality` spec requires the comparison under a plan
fixed in advance and the experimental label after a failure, so a later change
of this rule is a spec change too.
