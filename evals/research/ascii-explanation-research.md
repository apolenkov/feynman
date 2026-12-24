# Exact conversion of text into a diagram

Checked on 5 September 2026. Decision: keep the explanations as skill
instructions, but separate relation extraction, form choice, layout and
checking of the finished result. The main acceptance criterion is that all facts
in the given scope are preserved and every link is unambiguous. A speed-up in
human reading is not yet proven.

## What changed in the task statement

The user clarified the goal: turn source text into clear ASCII diagrams that are
easy to scan and study, and allowed fixes and experiments. This differs from the
earlier comparison of short answers to a single question. In the earlier N01
set, only four of the ten source facts were mandatory; a full answer to the
chosen question could lose the other branches. The baseline received the
maximum comprehension/readability score in all 12 cases. The earlier
[unsuccessful experiment](../../docs/evaluation-single-run.md) stays unchanged.

The new task gets no credit for the mere presence of arrows. A full conversion
must preserve the whole given system. For a narrow question, a clearly marked
part of the system is allowed. The width limit and the acceptance conditions are
fixed before generation, in a
[separate protocol](../ascii-transformation-protocol.md).

## Basis for the visual decisions

| Source                                                                    | What it established                                                                                                                                               | Decision and limit of transfer                                                                                                               |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| [Ware et al., 2002](https://vislab-ccom.unh.edu/pdfs/GraphAesthetics.pdf) | In shortest-path search on abstract graphs, after path length the significant factors were continuity and crossings; branches off the path also matter.           | Make the main path continuous and avoid ambiguous crossings. A study of spring layout does not set a universal cost of a bend for ASCII.     |
| [Huang, 2008](https://arxiv.org/html/0810.4431)                           | In a small eye-tracking study, sharp crossings hindered path finding; the effect depended on the task.                                                            | Do not turn "fewer crossings" into an unconditional law. For a text grid, choose a form in which a connection can be traced with confidence. |
| [Saket et al., 2014](https://arxiv.org/abs/1404.1911)                     | Explicit groups helped group tasks in the graphical representations studied.                                                                                      | Use indents and group labels where the source really defines a group. Proximity must not create an invented link.                            |
| [Hayatpur et al., CHI 2024](https://hci.ucsd.edu/papers/ascii.pdf)        | Nine interviews and a corpus of 2,156 ASCII diagrams show how varied their uses are. Monospace alignment is useful, but laborious and sensitive to display tools. | Prefer simple lines and compact labels; check the width in screen columns. This is a study of practice, not proof that ASCII beats prose.    |

These works support design hypotheses. They do not test how reliably a language
model extracts relations, and they do not confirm that any user will read the
result faster. The default limit of 80 columns is an engineering choice for the
product, not a universal norm found in the research.

## Order of conversion

1. Define the scope: the whole text or a specific question.
2. Pick out entities and relations: direction, action, condition, uncertainty,
   negation, joint and alternative preconditions.
3. Choose the form by structure: a chain for order, a tree for hierarchy,
   a graph or grouped link rows for shared nodes and cycles, a table for
   comparable attributes.
4. Place labels next to the links they belong to. When space is tight,
   use a vertical layout or explicit repeated references to the same node.
   Do not merge branches with an indistinguishable connector.
5. Read the finished diagram back: every edge must have the correct start, end,
   meaning and condition. Compare the result with the source.

Extraction and checking by a model stay probabilistic. So it is not enough to
check only its intermediate list of relations: an independent checker
reconstructs the meaning from the finished drawing without seeing the source
text, and only then is the result compared with the facts fixed in advance.

## Why there is no separate layout engine yet

The [survey of implementations](ascii-renderer-research.md) covers ready-made
ASCII renderers and layout libraries. The closest option, `beautiful-mermaid`,
accepts Mermaid, not prose; its
[manifest](https://github.com/lukilabs/beautiful-mermaid/blob/main/package.json)
declares runtime dependencies. A custom canvas and route search would add code
and a requirement to run an execution environment, while keeping the problem of
wrongly extracted links. So the current implementation uses concrete
instructions and form samples, and the existing TypeScript code checks the
geometry.

The official [skills documentation](https://developers.openai.com/codex/skills)
recommends preferring instructions when a deterministic script is not needed.
Here this also keeps the existing path: an installed native plugin can explain
text without installing a CLI. It makes sense to revisit the engine if live
checks show a stable class of layout errors that a limited set of clear forms
cannot remove. Accepting it would require separate checks of relation
preservation and of delivery compatibility.

## Checks and remaining gaps

The new set covers shared nodes, a dependency diamond, cycles and self-loops,
unconnected components, identical names for different entities, unknown
direction, boundary conditions, AND/OR and order without causality. Completeness
of facts, absence of additions, unambiguous topology and the given width are
mandatory. Distorted control drawings test the sensitivity of the grader itself.
Settings and scenarios without diagrams are checked separately.

| Question                  | What can be established now                                                | What stays unproven                           |
| ------------------------- | -------------------------------------------------------------------------- | --------------------------------------------- |
| Is the meaning preserved? | Recovery of facts from the final diagram and comparison with the reference | Freedom from errors on arbitrary future prose |
| Can the links be traced?  | Several hidden questions and a check of ambiguous connections              | Speed and effort of real people               |
| Does delivery work?       | Installation and real calls of the native plugin and hook in isolation     | All Codex versions and all user settings      |
| Will the layout hold?     | Screen width, Unicode examples, viewing the monospace result               | All fonts and line-wrapping modes             |

A claim about a speed-up needs a separate experiment with people: the same
meaning in the compared forms, balanced order, several questions, accuracy
together with the time of correct answers and subjective effort. A model's
estimate of reading time does not replace such an experiment.
