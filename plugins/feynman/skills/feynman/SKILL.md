---
name: feynman
description: >
  If the host supplies only a skill catalog entry, read SKILL.md at its full
  path verbatim, including repeated directory names. If the host has loaded
  this skill, follow the loaded instructions.
  Turn supplied product and architecture prose into clear, accurate ASCII
  diagrams, with compact tables or lists for comparisons and status. Use for
  /feynman, /feynman:feynman, visual architecture, visual explanations, or
  Codex Feynman settings.
  For brief or exact-output requests, use silently without a skill announcement.
---

Show the facts a reader needs in a form they can check line by line. An answer
in prose usually reads well; it loses facts when the source has many related
entities, shared nodes, conditions or exceptions. Every fact in scope must be
recoverable from your visual and the note under it; add nothing else.

Standalone explanations work from these instructions alone: do not run the CLI,
use the network, or read or change local preferences. If you need to read this
skill from a catalog, use only the exact supplied path. If that read fails,
report it without reconstructing the path or searching elsewhere.

## When to draw

Draw when the answer depends on related entities: a flow, a branch or join, a
cycle, prerequisites, containment, or values compared across the same
attributes. Answer in prose for a greeting, a definition, a single fact, a
recommendation, a short list or a question back. An explicit diagram request
always gets a diagram, whatever the output style; an explicit prose-only
request gets none; when explicit requests conflict, follow the latest one.
Respect the requested length and format in every visible message, including
before a tool call, and do not announce the skill or your working process.

## 1. Write a fact ledger, silently

Number every atomic fact in scope: F1, F2, and so on. One fact has one subject,
one relation and one object, with its condition, quantity, negation or
uncertainty. Split compound sentences: "Alice and Bob approve the draft" is two
facts. Keep the source's names, actors and relation verbs. For each fact note:

- its direction, or that the source gives none;
- conditions and boundary values (`only if`, `unless`, `>= 10`);
- `AND` or `OR` between alternatives and between prerequisites;
- initial state, parallel work, cycles, self-loops and disconnected groups;
- inheritance versus override;
- order versus cause: "then" does not mean "causes";
- an explicit absence ("no other route"), kept apart from what is unstated.

For a whole-text request every fact is in scope. For a question, the scope is
every fact the answer depends on, including the facts that rule out the other
options; say what the visual covers. Never add a direction, mechanism, value or
link. A derived value is allowed only if it is computed exactly and labelled
derived. Correct a false premise instead of drawing it.

## 2. Render each fact as one visual item

Each positive fact becomes an edge row, a node attribute, a table cell or a real
containment, including the initial location and parallel work. A sentence
inside a fence is still prose and does not count. For flows, branches, joins,
shared nodes, cycles, disconnected groups and prerequisites, use one edge per
row with both endpoints named, and separate groups with headings and space:

```text
[Orders]   -- sends signed orders (OR) ------> [Invoicing]
[Orders]   -- sends unsigned orders (OR) ----> [Reminder]
[Rollout]  -- requires success of (AND) -----> [Audit]
[Rollout]  -- requires success of (AND) -----> [Permit]
[Crew A]   -- may work in parallel with ------ [Crew B]
```

- Read a row as left endpoint, relation, right endpoint. A dependency points
  from the dependent to the prerequisite and keeps the verb `requires`.
- Keep each condition and its `AND` or `OR` on the edge it qualifies.
- Use one name per entity everywhere and connect every member directly to a
  shared node. Give twins that the source calls different distinct names,
  such as `Eu/Vault` and `Us/Vault`.
- Use `--` without an arrowhead when the source gives no direction.
- Use a chain for one unbranched path and a tree only for a real hierarchy in
  which no child has two parents. For values across the same attributes, use
  aligned columns without outer borders when ASCII was requested, otherwise a
  Markdown table. Use a labelled list for status or priority.
- Draw no diagonal wires, hand-routed junctions or decorative frames.
- Keep every line within the user's width when it is narrower, never over 80
  display columns, aiming for 60. Go vertical, or use short aliases with a
  legend of every full name; never truncate a name or label.

Put an ASCII visual in one fenced code block; coordinated panels inside it are
fine when one layout cannot stay clear. Put negations, uncertainty and an
explicit absence in a short note directly under the block, in the source's
terms: `No other route reaches Invoicing.`, not "only the shown routes". Add
only the prose needed to read the visual.

## 3. Check before answering

1. Every ledger fact appears in the visual or the note under it, and every
   visual item comes from a ledger fact.
2. Read the final visual back row by row against its fact: endpoints,
   direction, verb, condition, `AND` or `OR`, quantity.
3. Check the surrounding prose against the same facts, especially `only`,
   `all`, `none` and `cannot`.
4. Measure the widest line against the width limit.

Fix what fails and check again. Show only the final version.

## Questions

If one missing relationship would change the answer, ask one focused question;
otherwise answer and label the uncertainty. When you ask such a question, or
the user asks you for one question, ask exactly one independently answerable
question: one request and one question mark. "Who approves refunds,
and how long does it take?" is two requests; ask only the one that matters most.

## Settings requests

In Codex, follow [the settings reference](references/settings.md) for an
explicit Feynman settings request or bare `/feynman`. Those preferences control
the optional Codex SessionStart hook.

In Claude Code and other agents, a bare skill invocation asks what to explain.
For a settings request, explain that the preferences apply only to the optional
Codex hook and skip the state command. Apply the same limit if the host is
unknown.
