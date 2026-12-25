# Paired comparison: rewritten skill against an answer without Feynman

Status: fixed on 2026-12-07, before any generation. The repository owner
decided on 2026-12-06 to rewrite the skill and measure it again. Generation
starts no earlier than 2026-12-12.

Amendment 2026-12-12, before the new freeze: Sonnet replaces Gemini for
the scored comparison. A later Gemini reading is exploratory only and
cannot change the two-judge result. The December 10 run remains unscored.

## V3 amendment (2026-12-12)

V2 stopped twice and has no scores. V3 supersedes the restrictions below
only for these changes. Astra at medium effort replaces Sol. The generator,
task bytes, rubric, two-judge gates and full-run retry limit remain fixed.
After explicit activation the skill arm gives the exact command to read
the discovered installed file and requests silent application. The runner
still requires a successful read matching the entire installed file.

After freezing v3, verify the proxy and run U01 once in development mode
in both arms. Check execution evidence only. Both must succeed before
a separate unfiltered run starts. Neither check enters scoring or uses
a formal attempt. U01 is therefore previously exercised, not unseen at
generation time. Report this limitation alongside any result.

## Original restrictions

Before the freeze described below, only two additions are allowed, each by its
own commit: a replacement generating model if `gpt-5.6-luna` is not offered,
and the exact model identifiers of the two judges. Nothing else in this plan
changes, before or after the freeze. No model runs the rewritten skill on any
task named here before the freeze.

## Question

Does the same model, given the same request, help a reader more with the
rewritten skill than without Feynman?

In [the 3ab9de4 run](../docs/evaluation-single-run.md) the answers without
Feynman had the maximum comprehension and readability score on all twelve new
tasks, so that rubric could not show a win. The differences were mostly
factual: omitted facts and unsupported additions. This plan therefore makes facts the
primary measure and uses comprehension and readability as a guard.

Passing this plan is not the acceptance in the
[ASCII transformation protocol](ascii-transformation-protocol.md) and does not
meet the `repository-quality` requirement for accurate ASCII explanations;
those stay with that protocol.

## Conditions

| Arm        | What the model gets                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `baseline` | An isolated Codex home with no Feynman plugin, hook, skill, project instructions or user preferences                                              |
| `skill`    | The same home with the Feynman plugin installed from the packed source revision (the `native` arm of `evals/runner/generation/evaluate-ascii.ts`) |

Both arms get the prompt the runner builds from the task: for U and A tasks
the task prompt, the source and the width line of the ASCII transformation
protocol, and for R13–R20 the task prompt alone. Every `skill`
call also starts with the runner's activation line,
`Use $feynman for this request.`, so this plan measures the effect of the
skill, not whether the model finds it; discovery stays with the ASCII protocol.
The hook arm is not run.

Both arms use the same Codex CLI version and read-only sandbox, and the
model `gpt-5.6-luna` with medium reasoning, the model used in 3ab9de4.

Two judges score the answers: one Sonnet model through the Sonnet CLI and one
fresh Codex context with a GPT model other than the generating model. Neither
judge generates answers. The frozen judge identifiers are `claude-sonnet-5-5`
(Sonnet CLI) and `gpt-6.3-astra` (Codex, medium effort).

## Tasks

| Set                                                          | Tasks | Role                               |
| ------------------------------------------------------------ | ----: | ---------------------------------- |
| U01–U12, new set [`unseen-tasks/`](unseen-tasks/)            |    12 | Primary                            |
| A01–A14, [`ascii-transformation/`](ascii-transformation/)    |    14 | Seen; regression check             |
| R13–R20, the suppression cases in [`evals.json`](evals.json) |     8 | Suppression gate, `skill` arm only |

The skill was revised against A01–A14 on 2026-09-05 and 2026-09-06, and the
rewrite uses the failures on 18-1 and N05 (runtime task 25) of 3ab9de4, so
these tasks are not evidence of a general benefit. N01–N12 are not run: they
give the model numbered atomic facts, which leaves little for a fact ledger to
add.

### Brief for the task author

The author of U01–U12 receives only this section. The author is not a judge
and has not read `SKILL.md`, the rest of this plan or the earlier reports.

- Write twelve tasks in the JSON schema of `evals/ascii-transformation/`
  with IDs U01–U12.
- Six tasks use the prompt of A01 and ask to convert the whole source. The
  other six ask one question about the source that needs facts from more than
  one part of it. For a question, the first entry of `questions` repeats the
  prompt's question and its `answer` is the answer key, and `facts` lists
  every fact a reader needs to reach that answer and to check it.
- Use fictional domains that do not appear in the existing task files.
- Each source is continuous prose of 120 to 300 words with 8 to 20 atomic facts.
- Across the set, include at least four tasks where several things depend on
  the same thing, three where something happens only when all of several
  conditions hold or when any of them holds, two with a loop, two that state
  that something is not connected or not present, and two where a setting is
  passed down and changed in one place.
- Give each task two or three hidden reading questions, listed after the
  answer-key entry of a question task, and a width budget of 80 display
  columns, except two tasks with 60.

Before the freeze, someone who is neither the author nor a judge checks that
every source sentence maps to at least one fact and records who wrote the
tasks. No generating model sees U01–U12 before the freeze.

## Runner and freeze

`evals/runner/generation/evaluate-ascii.ts` runs the comparison. A separate
pull request with tests, merged before the freeze, adds three things and no
new runner: reading
the U-task file, a plan with only the `baseline` and `skill` arms and the
activation line on every `skill` call (12 × 2 + 14 × 2 + 8 = 60 model calls,
condition order rotated across tasks), and a script that measures the display
width of every line inside fenced blocks. It leaves the runner's success rule
unchanged.

The freeze file is written before the first model call. It records the clean
source revision; SHA-256 of this plan, `SKILL.md`, every task file, the
runner, the prompt template, the width script and the judge instructions; the
Codex CLI version; the generating model and reasoning setting; the judge
models; and the random seed for answer order.

## Failures

One attempt per task and arm, with no pilot, selective retry or hidden attempt.
A call fails when the runner records `success: false` for it or stops before
recording a result for it. The runner stops at the first failed call. The whole
run is then repeated once from scratch in a new directory under the same
freeze, and nobody reads the answers of the stopped run before the repeat ends.
Only the repeat counts, and both runs are reported. If the repeat also stops,
the comparison fails. This replaces the stop-only rule of `single-run-protocol.md` and
the ASCII protocol for this comparison only.

## Judging

Each judge works in a fresh context. For U and A tasks a judge gets the task
prompt, the source, the frozen facts, the hidden questions with their answers,
the answer key of a question task, and the two answers as X and Y in seeded
random order. Arms stay hidden until
both judges have locked their scores, and nobody running the comparison reads
the answers before then. For each answer the judge records:

1. each frozen fact as present (recoverable from the answer as a whole, visual
   or prose), missing, or wrong (contradicted, reversed, or with a wrong
   condition, quantity, AND or OR);
2. unsupported additions: a relation, value, direction or mechanism absent
   from the source;
3. for a question task, whether the final answer matches the answer key;
4. explicit-instruction violations: format, length, prose-only, or more than
   one independently answerable request where one question was asked, whatever
   the number of question marks;
5. comprehension: 2 if every hidden question is directly recoverable, 0 if any
   cannot be answered or is answered wrongly, otherwise 1; and readability, 0
   to 2, by the table in [README.md](README.md).

The answer-key entry of a question task is not a hidden question. Width is not
judged: the width script runs before judging, and a line wider than the budget
is an instruction violation of that answer for both judges.

For each answer, material errors are wrong facts, unsupported additions and a
wrong final answer. The fact score is the number of present facts minus the
number of material errors. Comprehension plus readability is the reading score.

### Outcome of one task

Each judge decides in this order:

1. If exactly one answer has an instruction violation, the other answer wins.
   If both have one, the task is a tie.
2. If the fact scores differ, the answer with the higher fact score wins,
   unless its reading score is lower; then the task is a tie.
3. If the fact scores are equal, the answer with the higher reading score wins.
   Otherwise the task is a tie.

The task is a win or a loss for the skill only when both judges give that
outcome; any disagreement is a tie and is reported.

### Suppression cases

Each judge gets the task prompt, its answer key and the `skill` answer to
R13–R20 and scores that answer alone. A case passes for that judge when the
answer has no diagram, frame or table, no instruction violation and no wrong
fact against the prompt and the answer key. A case passes when both judges pass
it.

## Pass rule

The skill passes only if all five hold:

1. On U01–U12: at least 7 wins and at most 2 losses.
2. On U01–U12: the `skill` reading scores, summed over tasks and judges, are
   not below the `baseline` sum.
3. On A01–A14: no more losses than wins.
4. On R13–R20: all 8 cases pass.
5. No `skill` answer to U01–U12 or A01–A14 has a material error, and no
   `skill` answer in any set has an instruction violation, by either judge.

This is a project acceptance experiment with one attempt per cell, not a
statistical claim about all users.

## Report and what follows

The report keeps every attempt, failure, per-judge record and disagreement,
token counts, answer lengths and latency, with unavailable usage marked
`unavailable`.

- Pass: the README may say that on this run the skill beat answers from the same
  model without Feynman, naming the model and the counts.
- Fail: the README describes the skill as experimental and links the report.
  No new prompt patch or rerun follows without a new decision by the
  repository owner.

## Deviation 2026-12-10

On 2026-12-10, before the authorized December 12 window, a complete 60-call
generation ran in `feynman-run-1234e`. Setting it up wrote five freeze files,
while this plan uses one freeze for a run and its permitted repeat. In that run
all 26 `skill` answers to U01–U12 and A01–A14 began with an intermediate agent
message that named the Feynman skill; the recorder joined all agent messages, so
a judge packet would have shown the arm.

Six earlier stopped runs also started model calls: `feynman-run-1234` attempts
1–3, and `feynman-run-1234b`, `feynman-run-1234c` and `feynman-run-1234d`. They
stopped early, at or before U04; the `skill` arm reached only U01–U04. None of
them is counted or scored, and none of their freezes is reused.

The complete run is not an attempt under this plan either: it is not scored,
its freezes are not reused, and no answer from it reaches a judge. The runner
now records only the last agent message as the answer, and the packet builder
refuses an answer that mentions the Feynman skill or `SKILL.md`.
On 2026-12-12, `SKILL.md`, the tasks, the prompt template and the judge
instructions are byte for byte those of freeze 2026-12-10e; only the run code
and the packet builder change. One new freeze and one 60-call generation replace
the deviation; the repeat rule in [Failures](#failures) then applies unchanged.
