# Lint Rules Reference

feynman includes a linter for ASCII diagrams in markdown files.
Fifteen rules (L01-L15) enforce structural correctness and token economy.

Rules L01-L09 enforce structural correctness (boxes close, trees end with `└──`,
arrows are consistent, etc.). Rule L10 catches Cyrillic/Latin script mixing.
Rules L11-L15 enforce token economy: don't use a frame for what a dot-leader
can express; don't pad more than you fill; don't wrap a tree that already
groups itself; don't wrap homogeneous plain content in a frame.

The research behind the structural rules is in
[visual patterns](https://github.com/apolenkov/feynman/blob/main/docs/visual-patterns.md).

Run: `npx @albinocrabs/feynman lint <file.md>` or `feynman lint <file.md>`

For multiple files, `lint` returns the highest exit code across all files.

- `0` — No errors (warnings alone pass by default), or `--fix` succeeded.
- `1` — At least one error, or any warning with `--strict`.
- `2` — Invalid usage, a file read or write failure, or an unsafe `--fix`.

In 2.2.0, run `feynman lint a.md b.md` to check several files at once.
`--fix` skips fenced blocks with a language tag such as `ts` or `bash`.

Add `--fix` to repair misaligned frame borders, convert L11-overdecorated
frames to dot-leader, or convert L15 homogeneous frames to plain text:
`feynman lint --fix <file.md>` — see [L08](lint-rules-structure.md#l08-frame-width-discipline-severity-error),
[L09](lint-rules-structure.md#l09-right-edge-alignment-severity-error),
[L11](#l11-overdecoration-severity-warn),
and [L15](#l15-homogeneous-frame-severity-warn).

`--fix` also lines up arrow heads in consecutive one-arrow rows when they lie
within three columns, changing only the gap before each arrow. It never pads
inside a flow arrow of [L03](lint-rules-structure.md#l03-arrow-style-severity-error) with a shaft of
any length and a left head against it (`←──→`), after a connector written
against it (box drawing as in `├──→`, a triangle head, `-`, `+`, `|`, `\` or a
backtick) or before an arrow that starts its row; the other rows line up with
such a row, or the group is left as it is.

`--fix` then lines up the corners of consecutive rows that end a shaft in `┐`,
`┤` or `┘` when they differ by one to three columns. It pads before each
shaft, never splitting it, and moves corners to the rightmost one,
or to the row it may not pad. It does not pad a row whose shaft continues a
connector, or, among neighbouring arrow rows, a row that it cannot move or
whose arrow it would shift. When a group cannot line up around such rows, one
whose arrow follows the junction may move right: into the spaces before the
arrow, keeping one, so the head stays put, or together with an arrow written
against the junction (`┤──→`) if another row of the fan has no arrow, no other
fan shares its arrow rows and no arrow alignment would be lost or undone. A group can still stay uneven. A `+`,
`|`, `\` or backtick is a connector only at the row start or after a space, a
box-drawing character or `-`, so the end of `C++` is not one.
Other shapes can still be split.

Add `--explain` to annotate each frame with a token-cost breakdown:
`feynman lint --explain <file.md>` — emits per-frame
`framing: ~N chars; dot-leader: ~M chars; saving: -K`.

---

## Structure rules (L01-L10)

Rules L01-L10 and the `language: text` convention are described in
[lint-rules-structure.md](lint-rules-structure.md):

- [L01: Box Closure (severity: error)](lint-rules-structure.md#l01-box-closure-severity-error)
- [L02: Tree Chars (severity: error)](lint-rules-structure.md#l02-tree-chars-severity-error)
- [L03: Arrow Style (severity: error)](lint-rules-structure.md#l03-arrow-style-severity-error)
- [L04: Column Widths (severity: error)](lint-rules-structure.md#l04-column-widths-severity-error)
- [L05: Flow Integrity (severity: error)](lint-rules-structure.md#l05-flow-integrity-severity-error)
- [L06: Priority Scale (severity: warn)](lint-rules-structure.md#l06-priority-scale-severity-warn)
- [L07: No Mermaid + ASCII Mix (severity: warn)](lint-rules-structure.md#l07-no-mermaid--ascii-mix-severity-warn)
- [L08: Frame Width Discipline (severity: error)](lint-rules-structure.md#l08-frame-width-discipline-severity-error)
- [L09: Right-Edge Alignment (severity: error)](lint-rules-structure.md#l09-right-edge-alignment-severity-error)
- [L10: Mixed-Script Words (severity: warn)](lint-rules-structure.md#l10-mixed-script-words-severity-warn)
- [`language: text` Convention](lint-rules-structure.md#language-text-convention)

---

## L11: Overdecoration (severity: warn)

**What:** A frame block (`┌─...─┐ ... └─...─┘`) used to wrap ≤5 inner content
lines. The frame's borders and padding waste tokens that a dot-leader list
would not need.

**Why:** The trigger-table prescribes dot-leader for ≤5 status items. A
5-row frame at width 50 burns ~280 chars on borders + padding; the same
data as a dot-leader list costs ~120. Compounded across many status replies
per session, this is the largest single token-economy lever feynman has.

**Whitelist:** frames containing nested trees (`├──` / `└──`) or embedded
table columns (`│ key │ value │`) — those genuinely need the frame's
grouping. L13 (double-wrap) handles the tree case separately.

**Source:** [`L11_overdecoration`](../lib/lint/checks/frame-economy.ts)

### Valid (same data as dot-leader)

```
alpha ............ ok
beta  ............ wait
gamma ............ wip
delta ............ done
epsilon .......... done
```

### Invalid (frame for ≤5 items)

```text
┌──────────────────┐
│ alpha .... ok    │
│ beta  .... wait  │
│ gamma .... wip   │
│ delta .... done  │
│ epsilon .. done  │
└──────────────────┘
```

Output:

```text
file:1:1: L11 warn frame used for 5 items; consider dot-leader list (saves ~150 chars)
```

Token-cost comparison:

| form                  | ~chars | when uses              |
| --------------------- | ------ | ---------------------- |
| inline pipe-separated | ~50    | context already set    |
| dot-leader list       | ~120   | default for ≤5 items   |
| frame block           | ~280   | ≥6 items, group needed |

**Autofix:** `feynman lint --fix <file>` converts qualifying frames to
dot-leader. Idempotent — running `--fix` twice produces zero further diff.
Unicode markers (`✓ done`, `✗ fail`, `← готов` — the last is Russian for
'done') and indentation are preserved. Non-pattern prose rows fall back to
bullets (`- <content>`).

---

## L12: Token Budget (severity: warn)

**What:** A frame whose padding chars exceed its content chars. Padding
includes outer `│` chars and trailing spaces inside each row; content is
the trimmed inner text.

**Why:** When a frame is mostly air, the cost is mostly air. Either tighten
the frame to fit content, drop to a lighter visual, or accept the
token tax explicitly.

**Source:** [`L12_token_budget`](../lib/lint/checks/frame-economy.ts)

### Valid (content-dominated frame)

```
┌──────────────────────────────────┐
│ deploy production rollout step a │
│ deploy production rollout step b │
│ deploy production rollout step c │
└──────────────────────────────────┘
```

### Invalid (padding-dominated frame)

```text
┌────────────────────────────────────────┐
│ ok                                     │
│ no                                     │
│ ok                                     │
└────────────────────────────────────────┘
```

Output:

```text
file:1:1: L12 warn frame is padding-dominated (padding=120 > content=6); consider lighter visual
```

**`--explain` flag:** `feynman lint --explain <file>` emits a per-frame
breakdown that quantifies the cost difference:

```text
file:1: explain: framing block: ~280 chars (border: 12, padding: 168, content: 100)
file:1: explain: equivalent dot-leader: ~120 chars
file:1: explain: saving: -160 chars
```

Cost data comes from `estimateFrameCost` in [`lib/lint/checks/frame-economy.ts`](../lib/lint/checks/frame-economy.ts)
— the same source L12 uses for its threshold check.

---

## L13: Double Wrap (severity: warn)

**What:** A tree (`├──` / `└──`) appearing inside a frame block. Tree
indentation already conveys hierarchy — wrapping it adds zero information
at full border cost.

**Why:** A tree IS a visual structure. Wrapping it in a frame is
double-encoding; the frame contributes nothing the indentation does not
already deliver. Drop the frame, keep the tree.

**Source:** [`L13_double_wrap`](../lib/lint/checks/frame-economy.ts)

### Valid (bare tree, no frame)

```
project
├── src
│   ├── index.js
│   └── utils.js
└── package.json
```

### Invalid (tree wrapped in frame)

```text
┌──────────────────┐
│ project          │
│ ├── src          │
│ │   ├── index.js │
│ │   └── utils.js │
│ └── package.json │
└──────────────────┘
```

Output:

```text
file:1:1: L13 warn tree inside frame block — the tree already conveys hierarchy; drop the frame
```

**Complementary to L11:** L11 (overdecoration) whitelists tree-in-frame
because nested trees can sometimes justify the wrap. L13 takes the
opposite stance: even with grouping, the cost-benefit is negative. Both
rules fire on the same tree-in-frame input, but communicate different
fixes — L11 silent (whitelisted), L13 fires. A unit test
(`L11 and L13 are complementary on tree-in-frame`) pins the contract.

---

## L14: Blank-Line Separation (severity: warn)

**What:** A diagram block that touches prose without a blank line. The rule
checks fenced blocks opened with a bare ``` or `~~~` fence (no language tag) that the
parser classifies as diagrams (`looksLikeDiagram` and the `hasFencedBoxPattern`
check in [`lib/lint/parser.ts`](../lib/lint/parser.ts): a high share of box-drawing or
arrow characters, tree branches, labeled boxes with arrows, pipe-table rows,
or two bracketed labels on one line) and that also contain a line-drawing
character (`DIAGRAM_CHAR_RE` in
[`lib/lint/checks/frame-economy.ts`](../lib/lint/checks/frame-economy.ts)) or a flow arrow
(`hasFlowArrow` in [`lib/lint/syntax/arrows.ts`](../lib/lint/syntax/arrows.ts)).
It warns when the line directly before the opening fence, or directly after
the closing fence, is prose. For borderline blocks the code is the reference.

**Why:** Markdown parsers and terminal renderers depend on blank-line
boundaries to detect block-level elements. A code fence that immediately
follows or precedes prose can be swallowed into the paragraph, losing its
monospace rendering and breaking copy-paste fidelity.

**Whitelist (no warning):**

- The neighbouring line is blank, another code fence, a list item, or a heading.
- The block starts at the top of the file or ends at the end of the file.
- The block is indented (list-adjacent blocks).
- The fence has a language tag such as `text`.
- The block is ordinary code or text that the parser does not classify as a
  diagram. `[A] → [B]` is checked.

**Source:** [`L14_blank_line_separation`](../lib/lint/rules.ts)

### Valid (blank lines around the fence)

```text
Here is the result of the build step.
<blank line>
<bare fence>
┌──────┐
│ done │
└──────┘
<bare fence>
<blank line>
The next paragraph.
```

### Invalid (fence directly after prose)

```text
Here is the result of the build step.
<bare fence>
┌──────┐
│ done │
└──────┘
<bare fence>
```

Output (line of the opening fence; the same message is reported on the closing
fence line when prose follows it directly):

```text
file:2:1: L14 warn diagram block should be separated from surrounding text by a blank line
```

---

## L15: Homogeneous Frame (severity: warn)

**What:** A frame block (`┌─...─┐ ... └─...─┘`) with at least two inner lines
that carry no structure. The rule classifies the inner lines as one of:

- bullets: every line starts with a bullet mark (`-`, `•`, `*`, `◦`, `▸`, `▹`, `·`);
- k:v: every line is `key: value` or `term — value`;
- prose: every line has at least two characters and no junction characters
  (`├ └ ┬ ┴ ┼`). Prose is the fallback, so a frame that mixes bullets, k:v
  lines and text is also reported as prose.

**Why:** A frame implies internal structure. When it only wraps plain lines,
the box borders and padding are token waste. Converting to plain text saves
~30-60% of the token cost at zero loss of meaning.

**Minimum threshold:** at least 2 inner lines. A single-item frame is too
ambiguous to auto-convert.

**Whitelist (frame is kept as-is):**

- Any inner line contains tree connectors (`├──` / `└──`).
- A table of three or more columns: an inner line has two or more `│`
  between the frame borders. A two-column table in a frame is not excluded
  and may be reported.
- Any inner line contains a flow arrow (for example `→`).
- Every inner line matches a state marker (`← готов`, `✓ done`, `done`, etc.).
  This is a status frame; L11 handles its conversion path.

**Known limitation:** a bottom border that contains `┴` is not recognised
(`BOT_RE` in [`lib/lint/frames.ts`](../lib/lint/frames.ts)), so such a frame is
not checked on its own. If another frame at the same indent follows in the same
block, L15 pairs the first top border with that frame's bottom border and
checks both as one.

**Source:** [`L15_homogeneous_frame`](../lib/lint/checks/frame-economy.ts)

### Valid for L15 — status frame stays framed

```text
┌─ Deploy status ──────────┐
│ step 1    ← готов        │
│ step 2    ← в работе     │
│ step 3    ← заморожено   │
└──────────────────────────┘
```

(The three Russian markers read, top to bottom, 'done', 'in progress' and
'frozen'.)

L15 stays silent here. L11 still reports this frame (`L11 warn frame used for 3
items`); see [L11](#l11-overdecoration-severity-warn).

### Invalid — homogeneous k:v content inside frame

```text
┌──────────────────────────┐
│ host:    api.example.com │
│ port:    8080            │
│ timeout: 30s             │
└──────────────────────────┘
```

Output (the savings figure depends on the frame):

```text
file:1:1: L15 warn frame wraps homogeneous kv content; consider plain format (saves ~91 chars)
```

The suggestion `Use feynman-lint --fix to convert to plain text — see
docs/lint-rules.md#l15` appears in the `--json` output.

### After `--fix`

```text
host:    api.example.com
port:    8080
timeout: 30s
```

**Autofix:** `feynman lint --fix <file>` converts qualifying frames to
plain text. Bullet frames normalise to `- item` style. Title lines
(`┌─ Title ─┐`) are preserved as a leading plain line above the content.
Idempotent — running `--fix` twice produces zero further diff.

**Conservative-first:** the SessionStart hook never rewrites output. Only
`feynman lint --fix` opts into L15 conversion. This preserves frames that an
author drew intentionally, even if feynman cannot detect the intent.
