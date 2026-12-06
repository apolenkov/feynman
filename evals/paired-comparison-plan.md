# Paired comparison: rewritten skill against a plain answer

Status: fixed on 2026-12-06, before any generation. The repository owner
decided on 2026-12-06 to rewrite the skill and measure it again. Generation
starts no earlier than 2026-12-12. Change this plan only by a commit made
before the freeze described below; after the freeze nothing in it changes.

## Question

Does the same model, given the same request, help a reader more with the
rewritten skill than without Feynman?

In [the 3ab9de4 run](../docs/evaluation-3ab9de4.md) the plain answer had the
maximum comprehension and readability score on all twelve new tasks, so that
rubric could not show a win. The differences were factual: omitted facts and
unsupported additions. This plan therefore makes fact recovery the primary
measure and keeps comprehension, readability and instructions as gates.

## Conditions

| Arm | What the model gets |
|---|---|
| `baseline` | An isolated Codex home with no Feynman plugin, hook, skill, project instructions or user preferences |
| `skill` | The same home with the Feynman plugin installed from the packed source revision (the `native` arm of `scripts/evaluate-ascii.ts`) |

The hook arm is not run: the hook text does not change in this round. Both arms
use the same Codex CLI version, model, reasoning setting, prompt, sandbox and
tool prohibition. For comparability with 3ab9de4 the model is `gpt-5.6-luna`
with medium reasoning. If it is not offered on the run date, a commit before
the freeze names the replacement; the two arms never use different models.
Skill discovery is checked separately before the run, as in the
[ASCII transformation protocol](ascii-transformation-protocol.md).

## Tasks

| Set | Tasks | Role |
|---|---:|---|
| U01–U12, new file `evals/unseen-2026-12.json` | 12 | Primary |
| A01–A14, [`ascii-transformation.json`](ascii-transformation.json) | 14 | Seen; regression check |
| R13–R20, the suppression cases in [`evals.json`](evals.json) | 8 | Suppression gate, `skill` arm only |

The skill was revised against A01–A14 on 2026-09-05 and 2026-09-06, and the
rewrite uses the failures on tasks 18 and N05 (runtime task 25) of 3ab9de4, so
those tasks are not evidence of a general benefit. N01–N12 are not rerun: they
hand the model numbered atomic facts, which leaves little for a fact ledger to
add.

U01–U12 are written after this plan by an author who has not read
`SKILL.md`, this plan's rule or the earlier reports, and who is not a judge.
They use the schema of `ascii-transformation.json` with IDs U01–U12:

- six whole-text requests ("Convert the entire supplied prose …") and six
  focused questions whose answer depends on constraints that rule out the
  other options;
- fictional domains that do not appear in existing task files;
- a continuous prose source of 120 to 300 words with 8 to 20 atomic facts;
  for a focused question, `facts` lists every fact the answer depends on;
- across the set: at least four tasks with a shared node or join, three with
  conditions joined by AND or OR, two with a cycle, two with an explicit
  absence and two with inheritance and override;
- two or three hidden reading questions per task, and a width budget of 80
  display columns, except two tasks with 60.

Before the freeze the coordinator checks that every source sentence maps to at
least one fact, and records who wrote the tasks.

## Runner and freeze

`scripts/evaluate-ascii.ts` runs the comparison. A separate pull request with
tests, merged before the freeze, lets it read the U-task file and run only the
`baseline` and `skill` arms: 12 × 2 + 14 × 2 + 8 = 60 model calls, condition
order rotated across tasks. No other runner is written.

The freeze file is written before the first model call. It records the clean
source revision; SHA-256 of this plan, `SKILL.md`, every task file, the runner,
the prompt template and the judge instructions; the Codex CLI version, model and
reasoning setting; and the random seed for answer order.

One attempt per task and arm. No pilot, selective retry or hidden attempt. If a
call fails without producing answer text (quota, network, timeout), the whole
run may be restarted once from scratch in a new directory; both runs are
reported. Development runs of the skill on A01–A14 are allowed before the
freeze and are labelled development; no model sees U01–U12 before the freeze.

## Judging

Two judges score every pair, each in a fresh context. Neither is the generating
model, and at least one belongs to another model family. A judge gets the task
prompt, source, frozen facts, hidden questions with answers, width budget, and
the two answers as X and Y in seeded random order. Arms stay hidden until both
judges have locked their scores, and the coordinator does not read answers
before then. For each answer the judge records:

1. each frozen fact as present, missing or wrong (contradicted, reversed, or
   with a wrong condition, quantity, AND or OR);
2. unsupported additions: a relation, value, direction or mechanism absent
   from the source;
3. for a focused question, whether the final answer is correct;
4. explicit-instruction violations: format, width, length, prose-only, or more
   than one question where one was requested;
5. comprehension and readability, 0 to 2 each, by the table in
   [README.md](README.md).

A material error is a wrong fact, an unsupported addition or a wrong final
answer.

### Outcome of one task

Each judge decides in this order:

1. If exactly one answer has a material error or an instruction violation, the
   other answer wins. If both have one, the task is a tie.
2. Otherwise the answer with at least one more present fact wins, provided its
   comprehension plus readability is not lower.
3. Otherwise the task is a tie.

The task is a win or a loss for the skill only when both judges give that
outcome; any disagreement is a tie and is reported.

## Pass rule

The skill passes only if all four hold:

1. On U01–U12: at least 7 wins and at most 2 losses.
2. On A01–A14: no more losses than wins.
3. On R13–R20: all 8 suppression cases pass for the `skill` arm.
4. No `skill` answer in any set has a material error or an
   explicit-instruction violation, by either judge.

This is a project acceptance experiment with one attempt per cell, not a
statistical claim about all users.

## Report and what follows

The report keeps every attempt, failure, per-judge outcome and disagreement,
token counts, answer lengths and latency, with unavailable usage marked
`unavailable`.

- Pass: the README may say that on this run the skill beat a plain answer,
  naming the model and the counts.
- Fail: the README describes the skill as experimental and links the report.
  No new prompt patch or rerun follows without a new decision by the
  repository owner.
