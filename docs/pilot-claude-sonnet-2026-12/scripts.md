# Scripts used for this pilot

Kept for reproduction. They are not part of the repository tooling. Set
`PILOT_ROOT` to a scratch directory that holds `tasks.json`, `judge-brief.md`
(committed here as `judge-instructions.md`), `prompt-template.txt`, `SKILL.md`
and an empty `cwd/`.

```python
#!/usr/bin/env python3
"""Pilot scripts: freeze | gen RUN | width RUN | judge RUN JDIR | score RUN JDIR"""
import hashlib, json, os, re, subprocess, sys, time, unicodedata
from pathlib import Path

ROOT = Path(os.environ["PILOT_ROOT"])
TASKS = Path(os.environ.get("PILOT_TASKS", ROOT / "tasks.json"))
SEED = "1234"
ARMS = ("baseline", "skill")
JUDGES = ("deepseek", "glm")
SYSTEM = "You are a helpful assistant."
ACTIVATION = "Use the feynman skill for this request."
FLAGS = ["-p", "--model", "sonnet", "--effort", "medium", "--no-session-persistence",
         "--output-format", "json", "--restricted", "--tools", "", "--strict-mcp-config",
         "--disable-slash-commands", "--system-prompt", SYSTEM]

def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def tasks():
    return json.loads(TASKS.read_text())["tasks"]

def dump(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=1) + "\n")

def freeze(main_sha, claude_version, model_id):
    names = ["tasks.json", "judge-brief.md", "prompt-template.txt", "pilot.py", "SKILL.md"]
    dump(ROOT / "freeze.json", {
        "sha256": {n: sha(ROOT / n) for n in names},
        "originMain": main_sha, "claudeVersion": claude_version, "model": model_id,
        "seed": int(SEED), "systemPrompt": SYSTEM, "activationLine": ACTIVATION,
        "flags": FLAGS, "skillArmExtraFlag": "--append-system-prompt-file SKILL.md",
        "armOrder": "P01 baseline first, P02 skill first, alternating",
        "xyOrder": "X is baseline when the first byte of sha256('1234:'+taskId) is even",
        "hiddenQuestions": "question tasks: questions[0] is the answer key, the rest are hidden",
        "generationFailure": "non-zero exit, error result or empty answer stops the run; whole run repeated once",
        "judgeFailure": "exit 64 (includes a truncated reply) or invalid JSON: the same call once more; "
                        "other non-zero exit: judging stops and is repeated once as a whole",
    })

def check_frozen():
    for name, digest in json.loads((ROOT / "freeze.json").read_text())["sha256"].items():
        if sha(ROOT / name) != digest:
            sys.exit(f"frozen file changed: {name}")

def gen(run):
    check_frozen()
    answers = ROOT / run / "answers"
    answers.mkdir(parents=True, exist_ok=False)
    template = (ROOT / "prompt-template.txt").read_text()
    log = []
    for index, task in enumerate(tasks()):
        for arm in ARMS if index % 2 == 0 else ARMS[::-1]:
            prompt = template
            for key in ("prompt", "source", "maxColumns"):
                prompt = prompt.replace("{" + key + "}", str(task[key]))
            command = ["claude", *FLAGS]
            if arm == "skill":
                prompt = ACTIVATION + "\n\n" + prompt
                command += ["--append-system-prompt-file", str(ROOT / "SKILL.md")]
            started = time.time()
            done = subprocess.run(command, input=prompt, capture_output=True, text=True,
                                  cwd=ROOT / "cwd", timeout=600)
            (answers / f"{task['id']}-{arm}.json").write_text(done.stdout)
            try:
                reply = json.loads(done.stdout)
            except ValueError:
                reply = {}
            ok = done.returncode == 0 and not reply.get("is_error", True) and bool(str(reply.get("result", "")).strip())
            log.append({"task": task["id"], "arm": arm, "exit": done.returncode, "ok": ok,
                        "seconds": round(time.time() - started, 1), "models": sorted(reply.get("modelUsage", {}))})
            dump(ROOT / run / "gen-log.json", log)
            print(json.dumps(log[-1]), flush=True)
            if not ok:
                sys.exit(2)

def answer(run, task_id, arm):
    return json.loads((ROOT / run / "answers" / f"{task_id}-{arm}.json").read_text())["result"]

def columns(line):
    return sum(2 if unicodedata.east_asian_width(c) in ("W", "F") else 1 for c in line)

def fenced_lines(text):
    fence = None
    for line in text.split("\n"):
        mark = re.match(r"\s*(`{3,}|~{3,})(.*)$", line)
        if fence is None:
            if mark:
                fence = mark.group(1)
        elif mark and mark.group(1)[0] == fence[0] and len(mark.group(1)) >= len(fence) and not mark.group(2).strip():
            fence = None
        else:
            yield line.rstrip("\r")

def width(run):
    result = {}
    for task in tasks():
        for arm in ARMS:
            widths = [columns(l) for l in fenced_lines(answer(run, task["id"], arm))]
            result[f"{task['id']}-{arm}"] = {"budget": task["maxColumns"], "max": max(widths, default=0),
                "linesOver": sum(w > task["maxColumns"] for w in widths), "fencedLines": len(widths)}
    dump(ROOT / run / "width.json", result)

def xy(task_id):
    first = hashlib.sha256(f"{SEED}:{task_id}".encode()).digest()[0] % 2 == 0
    return dict(zip("XY", ARMS if first else ARMS[::-1]))

def document(run, task):
    question = task["type"] == "question"
    hidden = task["questions"][1:] if question else task["questions"]
    parts = [f"# Task {task['id']} ({'question' if question else 'convert'} task)",
             "## Task prompt", task["prompt"], "## Source", task["source"], "## Frozen facts",
             "\n".join(f"{f['id']}: {f['text']}" for f in task["facts"]), "## Hidden questions",
             "\n".join(f"- {q['question']} -> {q['answer']}" for q in hidden)]
    if question:
        parts += ["## Answer key", task["questions"][0]["answer"]]
    for label, arm in xy(task["id"]).items():
        parts += [f"===== ANSWER {label} BEGIN =====", answer(run, task["id"], arm), f"===== ANSWER {label} END ====="]
    return "\n\n".join(parts) + "\n"

def parse(text, task):
    value = json.loads(re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip()))
    ids = sorted(f["id"] for f in task["facts"])
    for label in "XY":
        entry = value[label]
        assert sorted(entry["present"] + entry["missing"] + entry["wrong"]) == ids, "facts"
        assert all(isinstance(entry[k], list) for k in ("additions", "violations")), "lists"
        assert all(entry[k] in (0, 1, 2) for k in ("comprehension", "readability")), "scores"
        assert entry["final_ok"] in ((True, False) if task["type"] == "question" else (None,)), "final"
    return value

def judge(run, jdir):
    if TASKS == ROOT / "tasks.json":
        check_frozen()
    out = ROOT / run / jdir
    out.mkdir(parents=True, exist_ok=False)
    log = []
    for task in tasks():
        doc = out / f"{task['id']}.md"
        doc.write_text(document(run, task))
        for provider in JUDGES:
            for attempt in (1, 2):
                started = time.time()
                done = subprocess.run(["dsh-run", "--review", "--domain", "personal", "--provider", provider,
                    "--brief", str(ROOT / "judge-brief.md"), "--document", str(doc), "--budget-usd", "0.25",
                    "--timeout", "600", "--json", "--json-reply"], capture_output=True, text=True,
                    stdin=subprocess.DEVNULL, timeout=660)
                (out / f"{task['id']}-{provider}-{attempt}.json").write_text(done.stdout)
                row = {"task": task["id"], "judge": provider, "attempt": attempt, "exit": done.returncode,
                       "ok": False, "seconds": round(time.time() - started, 1),
                       "error": done.stderr.strip()[-200:]}
                if done.returncode == 0:
                    reply = json.loads(done.stdout)
                    row.update({k: reply.get(k) for k in ("model", "tokens", "estimatedUsd")})
                    try:
                        parse(reply["text"], task)
                        row["ok"] = True
                    except Exception as error:
                        row["error"] = f"invalid reply: {type(error).__name__} {error}"[:200]
                log.append(row)
                dump(out / "judge-log.json", log)
                print(json.dumps(row, ensure_ascii=False), flush=True)
                if done.returncode not in (0, 64):
                    sys.exit(3)
                if row["ok"]:
                    break

def outcome(skill, base):
    """Per-task outcome for the skill, in the order of the comparison plan."""
    def better(a):
        return "win" if a else "loss"
    if skill["violation"] or base["violation"]:
        return "tie" if skill["violation"] and base["violation"] else better(base["violation"])
    if skill["factScore"] != base["factScore"]:
        higher, lower = (skill, base) if skill["factScore"] > base["factScore"] else (base, skill)
        return "tie" if higher["reading"] < lower["reading"] else better(higher is skill)
    return "tie" if skill["reading"] == base["reading"] else better(skill["reading"] > base["reading"])

def score(run, jdir):
    widths = json.loads((ROOT / run / "width.json").read_text())
    log = json.loads((ROOT / run / jdir / "judge-log.json").read_text())
    rows = []
    for task in tasks():
        row = {"task": task["id"], "judges": {}}
        for provider in JUDGES:
            good = [r for r in log if r["task"] == task["id"] and r["judge"] == provider and r["ok"]]
            if not good:
                continue
            raw = json.loads((ROOT / run / jdir / f"{task['id']}-{provider}-{good[0]['attempt']}.json").read_text())
            value = parse(raw["text"], task)
            cells = {}
            for label, arm in xy(task["id"]).items():
                e = value[label]
                final_wrong = int(e["final_ok"] is False)
                over = widths[f"{task['id']}-{arm}"]["linesOver"] > 0
                cells[arm] = {"present": len(e["present"]), "missing": len(e["missing"]), "wrong": len(e["wrong"]),
                    "additions": len(e["additions"]), "finalWrong": final_wrong,
                    "factScore": len(e["present"]) - len(e["wrong"]) - len(e["additions"]) - final_wrong,
                    "comprehension": e["comprehension"], "readability": e["readability"],
                    "reading": e["comprehension"] + e["readability"], "judgeViolations": len(e["violations"]),
                    "widthViolation": over, "violation": bool(e["violations"]) or over}
            row["judges"][provider] = {**cells, "outcome": outcome(cells["skill"], cells["baseline"])}
        given = [j["outcome"] for j in row["judges"].values()]
        row["consensus"] = None if len(given) < 2 else given[0] if given[0] == given[1] else "tie"
        row["disagreement"] = len(given) == 2 and given[0] != given[1]
        rows.append(row)
    count = lambda values: {k: values.count(k) for k in ("win", "tie", "loss")}
    gen_log = json.loads((ROOT / run / "gen-log.json").read_text())
    claude = {}
    for arm in ARMS:
        replies = [json.loads((ROOT / run / "answers" / f"{t['id']}-{arm}.json").read_text()) for t in tasks()]
        usage = [r["usage"] for r in replies]
        claude[arm] = {"inputTokens": sum(u["input_tokens"] + u.get("cache_creation_input_tokens", 0)
                           + u.get("cache_read_input_tokens", 0) for u in usage),
            "outputTokens": sum(u["output_tokens"] for u in usage),
            "listPriceUsd": round(sum(r["total_cost_usd"] for r in replies), 4),
            "seconds": round(sum(r["duration_ms"] for r in replies) / 1000, 1)}
    judges = {}
    for provider in JUDGES:
        calls = [r for r in log if r["judge"] == provider]
        known = lambda k: ("unavailable" if any(r.get(k) is None for r in calls)
                           else round(sum(r[k] for r in calls), 4))
        judges[provider] = {"calls": len(calls), "failedCalls": sum(not r["ok"] for r in calls),
            "models": sorted({r["model"] for r in calls if r.get("model")}),
            "tokens": known("tokens"), "estimatedUsd": known("estimatedUsd"), "seconds": known("seconds")}
    dump(ROOT / run / "summary.json", {"tasks": rows,
        "perJudge": {p: count([r["judges"][p]["outcome"] for r in rows if p in r["judges"]]) for p in JUDGES},
        "consensus": count([r["consensus"] for r in rows if r["consensus"]]),
        "disagreements": [r["task"] for r in rows if r["disagreement"]],
        "widthViolations": {arm: sum(widths[f"{t['id']}-{arm}"]["linesOver"] > 0 for t in tasks()) for arm in ARMS},
        "generationFailures": sum(not r["ok"] for r in gen_log), "claude": claude, "judges": judges})

if __name__ == "__main__":
    {"freeze": freeze, "gen": gen, "width": width, "judge": judge, "score": score}[sys.argv[1]](*sys.argv[2:])
```
