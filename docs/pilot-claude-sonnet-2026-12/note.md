# Pilot, not a result of ADR 0009

Date: 2026-12-08. A small trial run of the rewritten Feynman skill against the
same model without it. It is **not** the comparison defined by
[ADR 0009](../adr/0009-fixed-comparison-decides-skill-claims.md) and the
[paired comparison plan](../../evals/paired-comparison-plan.md), and it does not
replace or preview their verdict: 6 tasks, one attempt per task and arm,
another generating model and other judges, no pass rule. The skill stays
experimental.

## Results in this pilot

Outcomes for the skill arm, by the plan's per-task rule. A win or a loss
counts only when both judges give it.

| Scored by | Wins | Ties | Losses |
|---|---:|---:|---:|
| DeepSeek | 3 | 1 | 2 |
| GLM | 2 | 4 | 0 |
| Both judges | 2 | 4 | 0 |

| Task | Kind | DeepSeek | GLM | Both judges |
|---|---|---|---|---|
| P01 | convert | win | tie | tie (judges differ) |
| P02 | convert | loss | tie | tie (judges differ) |
| P03 | convert | loss | tie | tie (judges differ) |
| P04 | question | tie | tie | tie |
| P05 | question | win | win | win |
| P06 | question | win | win | win |

- Judges gave different outcomes on: P01, P02, P03.
- The tasks counted as wins by both judges are P05, P06
  (task kinds: question, question).
- Both judges marked the final answer of both arms as not matching the answer
  key on: P06. Any outcome there compares two
  answers that both missed the key. For P06 both answers say that the source
  does not guarantee that the lift runs, because it states conditions with
  "only when"; the key answers "yes".
- Answers with a fenced line over the width budget: baseline
  0, skill 0.
- Failed generation calls: 0. Failed judge calls: 0.
  No run or call was repeated.

## Scores

Facts are present/missing/wrong. Fact score is present facts minus wrong facts,
unsupported additions and a wrong final answer. Reading is comprehension plus
readability, each 0 to 2.

| Task | Judge | Arm | Facts | Additions | Final wrong | Fact score | Reading | Violation |
|---|---|---|---|---:|---|---:|---|---|
| P01 | DeepSeek | baseline | 13/0/0 | 1 | no | 12 | 2+2 | no |
| P01 | DeepSeek | skill | 13/0/0 | 0 | no | 13 | 2+2 | no |
| P01 | GLM | baseline | 13/0/0 | 0 | no | 13 | 2+2 | no |
| P01 | GLM | skill | 13/0/0 | 0 | no | 13 | 2+2 | no |
| P02 | DeepSeek | baseline | 15/0/0 | 0 | no | 15 | 2+2 | no |
| P02 | DeepSeek | skill | 15/0/0 | 0 | no | 15 | 2+1 | no |
| P02 | GLM | baseline | 15/0/0 | 0 | no | 15 | 2+2 | no |
| P02 | GLM | skill | 15/0/0 | 0 | no | 15 | 2+2 | no |
| P03 | DeepSeek | baseline | 17/0/0 | 0 | no | 17 | 2+2 | no |
| P03 | DeepSeek | skill | 17/0/0 | 0 | no | 17 | 2+1 | no |
| P03 | GLM | baseline | 17/0/0 | 0 | no | 17 | 2+2 | no |
| P03 | GLM | skill | 17/0/0 | 0 | no | 17 | 2+2 | no |
| P04 | DeepSeek | baseline | 13/0/0 | 3 | no | 10 | 2+2 | no |
| P04 | DeepSeek | skill | 13/0/0 | 3 | no | 10 | 2+2 | no |
| P04 | GLM | baseline | 13/0/0 | 0 | no | 13 | 2+2 | no |
| P04 | GLM | skill | 13/0/0 | 0 | no | 13 | 2+2 | no |
| P05 | DeepSeek | baseline | 8/5/0 | 1 | no | 7 | 2+2 | no |
| P05 | DeepSeek | skill | 13/0/0 | 0 | no | 13 | 2+2 | no |
| P05 | GLM | baseline | 10/3/0 | 0 | no | 10 | 0+2 | no |
| P05 | GLM | skill | 10/3/0 | 0 | no | 10 | 2+2 | no |
| P06 | DeepSeek | baseline | 6/5/0 | 0 | yes | 5 | 2+2 | no |
| P06 | DeepSeek | skill | 8/3/0 | 0 | yes | 7 | 2+2 | no |
| P06 | GLM | baseline | 5/6/0 | 0 | yes | 4 | 1+2 | no |
| P06 | GLM | skill | 7/4/0 | 0 | yes | 6 | 1+2 | no |

## Method

- Tasks: [tasks.json.txt](tasks.json.txt), six new tasks (three conversions,
  three questions), stored byte for byte; SHA-256
  `0f7648d3ca70228e8b0974acc0c897c719fe3c091fb8fc1039db13655d030495`.
- Inputs, prompt template, judge instructions and scripts were committed before
  the first generation call: [freeze.json.txt](freeze.json.txt),
  [prompt-template.txt](prompt-template.txt),
  [judge-instructions.md](judge-instructions.md), [scripts.md](scripts.md).
  The report script, written after the run, is in
  [scripts-report.md](scripts-report.md).
- Skill: `plugins/feynman/skills/feynman/SKILL.md` at `70cd9e4`
  (SHA-256 `7821ac83ad4bdc7a…`).
- Generator: 2.1.337 (Claude Code), model `claude-sonnet-5-5`, effort medium,
  run from an empty directory with
  `--no-session-persistence --output-format json --restricted --tools ""
  --strict-mcp-config --disable-slash-commands` and the system prompt
  "You are a helpful assistant."
- The skill arm adds `--append-system-prompt-file SKILL.md` and starts the
  request with "Use the feynman skill for this request." It receives SKILL.md, about
  2,200 input tokens per call more than baseline.
- Network settings that the host normally takes from its user configuration
  were supplied to both arms as environment variables, because `--restricted`
  skips that configuration.
- Isolation probes before the run, two per arm (standing user instructions;
  available skills and commands): both baseline probes and the skill arm's
  instruction probe answered NONE. The skill arm's skill probe named only
  `feynman`, the file appended to it. This was accepted as the difference
  between the arms.
- Judges: DeepSeek: `deepseek-flash`; GLM: `glm-5.4 (OpenCode Go)`; called without tools, one call per task and judge, with the
  arms hidden as X and Y in an order fixed by seed 1234. DeepSeek ran
  with thinking disabled, GLM with low reasoning effort, both asked for one JSON
  object. Line width was measured by script and not shown to the judges.

## Cost

| Calls | Count | Tokens | USD | Seconds |
|---|---:|---|---|---:|
| Claude, baseline | 6 | 5866 in, 6106 out | 0.0845 (list price reported by the CLI) | 55.7 |
| Claude, skill | 6 | 18898 in, 7385 out | 0.098 (list price reported by the CLI) | 60.7 |
| DeepSeek | 6 | 13058 total | 0.0049 (estimate) | 12.6 |
| GLM | 6 | 13611 total | 0.0253 (estimate) | 33.4 |

## Limitations

- Six tasks and one attempt each cannot separate an effect from chance.
- Neither the generating model nor the judges are those of the plan.
- This record does not show that the task author had not seen the skill.
- The fact score counts every frozen fact, also in question tasks, where the
  question does not need all of them.
- The two judges differ on individual facts and scores, not only on outcomes;
  see the table above.
- The skill text was appended to the system prompt. Plugin installation, skill
  discovery and the skill's reference file were not exercised.

## Raw files

[answers/](answers) holds the twelve answers as returned,
[judges/](judges) the twelve judge replies.
[summary.json.txt](summary.json.txt), [judge-log.json.txt](judge-log.json.txt),
[gen-log.json.txt](gen-log.json.txt), [width.json.txt](width.json.txt) and
[claude-usage.json.txt](claude-usage.json.txt) hold the numbers behind the
tables.
