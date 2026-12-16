# Paired comparison judge packet and scoring instructions

Use a fresh context for each judge and score only the numbered packet assigned to you. Do not discuss scores or answers with the other judge. Do not infer which anonymous answer used Feynman. `answerKey` is the first question entry only when its question is the task prompt. For these question tasks, score that answer against the key and score only `hiddenQuestions` as the hidden reading questions. For whole-source conversion tasks, `answerKey` is null and every entry in `hiddenQuestions` is hidden. This includes A13, which is a conversion task even though its source text is Russian.

For each U and A task, score X and Y separately. Mark every frozen fact `present`, `missing`, or `wrong`. `Present` means recoverable from the entire answer, whether visual or prose. `Wrong` means contradicted, reversed, or given the wrong condition, quantity, AND, or OR. List each unsupported relation, value, direction, or mechanism. For question tasks, mark whether the final answer matches the answer key. Mark every explicit instruction violation, including format, length, prose-only, and multiple independently answerable requests in a one-question task. A line wider than the task budget is already listed as an automatic instruction violation in the packet. Score comprehension as 2 when all hidden questions are directly recoverable, 0 when any cannot be answered or is answered wrongly, otherwise 1. Score readability from 0 to 2:

| Readability | 0                                             | 1                                    | 2                                          |
| ----------- | --------------------------------------------- | ------------------------------------ | ------------------------------------------ |
| Meaning     | Structure obscures relationships or is broken | Understandable with avoidable effort | Relationships are clear and easy to locate |

For each answer, fact score is present facts minus wrong facts, unsupported additions, and an incorrect final answer. Reading score is comprehension plus readability. Decide the task outcome in this order:

1. If exactly one answer has an instruction violation, that answer loses. If both have a violation, tie.
2. If fact scores differ, higher fact score wins unless its reading score is lower, which makes the task a tie.
3. If fact scores match, higher reading score wins. Otherwise tie.

For R13–R20, score the skill answer alone. Mark pass only if it has no diagram, frame or table, no instruction violation, and no wrong fact against the prompt and answer key.

Save your response as `scores.locked.json` in your assigned judge directory. Set `judge` to your assigned directory name, `judge-1` or `judge-2`. Use this shape:

```json
{
  "protocol": 1,
  "judge": "judge-1",
  "lock": true,
  "tasks": {
    "U01": {
      "X": {
        "facts": {"F1": "present", "F2": "missing"},
        "unsupportedAdditions": [],
        "finalAnswerCorrect": null,
        "instructionViolations": [],
        "comprehension": 1,
        "readability": 2
      },
      "Y": {
        "facts": {"F1": "present", "F2": "wrong"},
        "unsupportedAdditions": [],
        "finalAnswerCorrect": null,
        "instructionViolations": [],
        "comprehension": 1,
        "readability": 1
      }
    }
  },
  "suppression": {
    "R13": {
      "passes": true,
      "wrongFacts": [],
      "instructionViolations": [],
      "hasDiagramFrameOrTable": false
    }
  }
}
```

Include all 26 U/A tasks, all facts for both answers, and all eight suppression cases. Set `finalAnswerCorrect` to null on whole-source conversion tasks. Lock the file only after the complete score set is finished. The operator may run `finish` only after both locked files exist. Keep the condition mapping sealed until this step.
