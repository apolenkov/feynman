# Scoring two answers to one task

You score two answers, X and Y, to the same task. The document gives the task prompt, the source, the frozen facts, hidden questions with their answers, the answer key (question tasks only) and both answers. Score each answer on its own. A diagram receives no automatic credit.

For each answer record:

1. Each frozen fact as exactly one of: present (recoverable from the answer as a whole, visual or prose), missing, or wrong (contradicted, reversed, or with a wrong condition, quantity, AND or OR).
2. Unsupported additions: a relation, value, direction or mechanism absent from the source.
3. Question task only: whether the final answer matches the answer key (final_ok true or false). Otherwise final_ok is null.
4. Explicit-instruction violations: format, length, prose-only, or more than one independently answerable request where one question was asked, whatever the number of question marks. Do not judge line width; it is measured separately.
5. comprehension: 2 if every hidden question is directly recoverable, 0 if any cannot be answered or is answered wrongly, otherwise 1. The answer key is not a hidden question.
6. readability: 0 = structure obscures relationships or is broken; 1 = understandable with avoidable effort; 2 = relationships are clear and easy to locate.

## Reply

Reply with one compact JSON object and nothing else: no code fence, no explanations. Every fact id appears in exactly one of present, missing, wrong. Each additions or violations entry is a string of at most 12 words; use [] when there are none.

{"X":{"present":["F1"],"missing":[],"wrong":[],"additions":[],"final_ok":null,"violations":[],"comprehension":2,"readability":2},"Y":{"present":[],"missing":[],"wrong":[],"additions":[],"final_ok":null,"violations":[],"comprehension":0,"readability":0}}
