# Report script for this pilot

Written after the run; it copies replies and formats the numbers.

```python
#!/usr/bin/env python3
"""render.py RUN JDIR OUT: copy the raw replies and write note.md from summary.json."""
import json, os, sys
from pathlib import Path

ROOT = Path(os.environ["PILOT_ROOT"])
run, jdir, out = ROOT / sys.argv[1], sys.argv[2], Path(sys.argv[3])
load = lambda p: json.loads(Path(p).read_text())
s, freeze, tasks = load(run / "summary.json"), load(ROOT / "freeze.json"), load(ROOT / "tasks.json")["tasks"]
widths, log, gen = load(run / "width.json"), load(run / jdir / "judge-log.json"), load(run / "gen-log.json")
probes = []
for arm in ("baseline", "skill"):
    for probe in ("instr", "skills"):
        r = load(ROOT / "probe" / f"{arm}-{probe}.json")
        probes.append({"arm": arm, "prompt": (ROOT / "probe" / f"{arm}-{probe}.prompt").read_text(), "reply": r["result"],
            "inputTokens": sum(r["usage"].get(k, 0) for k in ("input_tokens", "cache_creation_input_tokens",
            "cache_read_input_tokens")), "outputTokens": r["usage"]["output_tokens"],
            "total_cost_usd": r["total_cost_usd"], "duration_ms": r["duration_ms"]})
dry = load(ROOT / "drytest" / "judge-dry" / "judge-log.json")
ARMS, JUDGES = ("baseline", "skill"), ("deepseek", "glm")
NAME = {"deepseek": "DeepSeek", "glm": "GLM"}

def put(name, text):
    path = out / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)

usage = {}
for t in tasks:
    for arm in ARMS:
        r = load(run / "answers" / f"{t['id']}-{arm}.json")
        put(f"answers/{t['id']}-{arm}.txt", r["result"] + "\n")
        usage[f"{t['id']}-{arm}"] = {"usage": {k: r["usage"].get(k, 0) for k in ("input_tokens",
            "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens")},
            "total_cost_usd": r["total_cost_usd"], "duration_ms": r["duration_ms"]}
for row in log:
    if row["exit"] == 0:
        suffix = "" if row["attempt"] == 1 else f"-attempt{row['attempt']}"
        put(f"judges/{row['task']}-{row['judge']}{suffix}.json.txt",
            (run / jdir / f"{row['task']}-{row['judge']}-{row['attempt']}.json").read_text())
for name, value in (("claude-usage", usage), ("gen-log", gen), ("judge-log", log), ("width", widths), ("summary", s),
                    ("probes", probes), ("trial-judge-log", dry)):
    put(f"{name}.json.txt", json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n")

def cell(c):
    return (f"{c['present']}/{c['missing']}/{c['wrong']} | {c['additions']} | {'yes' if c['finalWrong'] else 'no'} | "
            f"{c['factScore']} | {c['comprehension']}+{c['readability']} | {'yes' if c['violation'] else 'no'}")

rows = []
for r in s["tasks"]:
    for p, j in r["judges"].items():
        for arm in ARMS:
            rows.append(f"| {r['task']} | {NAME[p]} | {arm} | {cell(j[arm])} |")
outcomes = ["| Task | Kind | DeepSeek | GLM | Both judges |", "|---|---|---|---|---|"]
for r, t in zip(s["tasks"], tasks):
    got = [r["judges"][p]["outcome"] if p in r["judges"] else "no result" for p in JUDGES]
    outcomes.append(f"| {r['task']} | {t['type']} | {got[0]} | {got[1]} | {r['consensus'] or 'no result'}"
                    f"{' (judges differ)' if r['disagreement'] else ''} |")
kind = {t["id"]: t["type"] for t in tasks}
won = [r["task"] for r in s["tasks"] if r["consensus"] == "win"]
both_missed = [r["task"] for r in s["tasks"] if r["judges"] and all(
    j[a]["finalWrong"] for j in r["judges"].values() for a in ARMS)]
extra = round((s["claude"]["skill"]["inputTokens"] - s["claude"]["baseline"]["inputTokens"]) / len(tasks))
count = lambda c: f"{c['win']} | {c['tie']} | {c['loss']}"
failed = sum(j["failedCalls"] for j in s["judges"].values())
cost = [f"| Claude, {a} | {len(tasks)} | {s['claude'][a]['inputTokens']} in, {s['claude'][a]['outputTokens']} out | "
        f"{s['claude'][a]['listPriceUsd']:.4f} (list price reported by the CLI) | {s['claude'][a]['seconds']} |" for a in ARMS]
cost += [f"| {NAME[p]} | {j['calls']} | {j['tokens']} total | {j['estimatedUsd']:.4f} (estimate) | {j['seconds']} |"
         for p, j in s["judges"].items()]
total = lambda rows_, key: sum(r[key] for r in rows_)
cost.append(f"| Claude, isolation probes | {len(probes)} | {total(probes, 'inputTokens')} in, {total(probes, 'outputTokens')} out | "
            f"{total(probes, 'total_cost_usd'):.4f} (list price reported by the CLI) | {total(probes, 'duration_ms') / 1000:.1f} |")
cost.append(f"| Judges, trial on a toy task | {len(dry)} | {total(dry, 'tokens')} total | "
            f"{total(dry, 'estimatedUsd'):.4f} (estimate) | {total(dry, 'seconds'):.1f} |")
models = ";\n  ".join(f"{NAME[p]} `{', '.join(m.split(' (')[0] for m in j['models'])}`" for p, j in s["judges"].items())
p06 = ('''
  For P06 both answers say that the source does not guarantee that the lift
  runs, because it states conditions with "only when"; the key answers "yes".''' if "P06" in both_missed else "")
nl = "\n"

put("note.md", f"""# Pilot, not a result of ADR 0009

Date: 2026-12-08. A small trial run of the rewritten Feynman skill against the
same model without it. It is **not** the comparison defined by
[ADR 0009](../adr/0009-fixed-comparison-decides-skill-claims.md) and the
[paired comparison plan](../../evals/paired-comparison-plan.md), and it does not
replace or preview their verdict: {len(tasks)} tasks, one attempt per task and arm,
another generating model and other judges, no pass rule. The skill stays
experimental. It also does not meet the `repository-quality` requirement for
comparing a rewritten skill: among other things, it is not shown that the task
author had not seen the skill.

## Results in this pilot

Outcomes for the skill arm, by the plan's per-task rule. A win or a loss
counts only when both judges give it.

| Scored by | Wins | Ties | Losses |
|---|---:|---:|---:|
| DeepSeek | {count(s['perJudge']['deepseek'])} |
| GLM | {count(s['perJudge']['glm'])} |
| Both judges | {count(s['consensus'])} |

{nl.join(outcomes)}

- Judges gave different outcomes on: {', '.join(s['disagreements']) or 'none'}.
- The tasks counted as wins by both judges are {', '.join(won) or 'none'}
  (task kinds: {', '.join(kind[w] for w in won) or '-'}).
- Both judges marked the final answer of both arms as not matching the answer
  key on: {', '.join(both_missed) or 'none'}. Any outcome there compares two
  answers that both missed the key.{p06}
- Answers with a fenced line over the width budget: baseline
  {s['widthViolations']['baseline']}, skill {s['widthViolations']['skill']}.
- Failed generation calls: {s['generationFailures']}. Failed judge calls: {failed}.
  {'No generation or judge call of the run was repeated.' if not (failed or s['generationFailures']) else 'See the logs for repeats.'}

## Scores

Facts are present/missing/wrong. Fact score is present facts minus wrong facts,
unsupported additions and a wrong final answer. Reading is comprehension plus
readability, each 0 to 2.

| Task | Judge | Arm | Facts | Additions | Final wrong | Fact score | Reading | Violation |
|---|---|---|---|---:|---|---:|---|---|
{nl.join(rows)}

## Method

- Tasks: [tasks.json.txt](tasks.json.txt), six new tasks (three conversions,
  three questions), stored byte for byte; SHA-256
  `{freeze['sha256']['tasks.json']}`.
- Inputs, prompt template, judge instructions and scripts were committed before
  the first generation call: [freeze.json.txt](freeze.json.txt),
  [prompt-template.txt](prompt-template.txt),
  [judge-instructions.md](judge-instructions.md), [scripts.md](scripts.md).
  The report script, written after the run, is in
  [scripts-report.md](scripts-report.md).
- Skill: `plugins/feynman/skills/feynman/SKILL.md` at `{freeze['originMain'][:7]}`
  (SHA-256 `{freeze['sha256']['SKILL.md'][:16]}…`).
- Generator: {freeze['claudeVersion']}, model `{freeze['model']}`, effort medium,
  run from an empty directory with
  `--no-session-persistence --output-format json --restricted --tools ""
  --strict-mcp-config --disable-slash-commands` and the system prompt
  "{freeze['systemPrompt']}"
- The skill arm adds `--append-system-prompt-file SKILL.md` and starts the
  request with "{freeze['activationLine']}" It receives SKILL.md, about
  {round(extra, -2):,} input tokens per call more than baseline.
- Network settings that the host normally takes from its user configuration
  were supplied to both arms as environment variables, because `--restricted`
  skips that configuration.
- Isolation probes before the run, two per arm (standing user instructions;
  available skills and commands): both baseline probes and the skill arm's
  instruction probe answered NONE. The skill arm's skill probe named only
  `feynman`, the file appended to it. This was accepted as the difference
  between the arms. Prompts and replies: [probes.json.txt](probes.json.txt).
  An earlier set of the same four calls, made without the network variables,
  was rejected with HTTP 403 before reaching a model; its output was not kept.
  The raw files record neither the network variables (their names and values are
  not published) nor that rejected attempt: both statements rest on the account
  of whoever ran the pilot and cannot be checked from this directory.
- Judges: {models}.
  One call per task and judge, arms hidden as X and Y in an order fixed by seed
  {freeze['seed']}. Line width was measured by script and not shown to the judges.
- `dsh-run` in the scripts is a local client for the two judge services and is
  not part of this repository. By its source it sends one request without
  tools, with thinking disabled for DeepSeek, low reasoning effort for GLM and a
  JSON response format. Those settings are not recorded in the raw files.
- Before the inputs were fixed, each judge was called once on a toy task with
  two hand-written answers to check the pipeline:
  [trial-judge-log.json.txt](trial-judge-log.json.txt).

## Cost

| Calls | Count | Tokens | USD | Seconds |
|---|---:|---|---|---:|
{nl.join(cost)}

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
""")
```
