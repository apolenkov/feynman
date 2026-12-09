# Lint Rules Reference

feynman includes a linter for ASCII diagrams in markdown files.
Fifteen rules (L01-L15) enforce structural correctness and token economy.

Rules L01-L09 enforce structural correctness (boxes close, trees end with `└──`,
arrows are consistent, etc.). Rule L10 catches Cyrillic/Latin script mixing.
Rules L11-L15 enforce token economy: don't use a frame for what a dot-leader
can express; don't pad more than you fill; don't wrap a tree that already
groups itself; don't wrap homogeneous plain content in a frame.

Run: `npx @albinocrabs/feynman lint <file.md>` or `feynman lint <file.md>`

Add `--fix` to repair misaligned frame borders, convert L11-overdecorated
frames to dot-leader, or convert L15 homogeneous frames to plain text:
`feynman lint --fix <file.md>` — see [L08](#l08-frame-width-discipline-severity-error),
[L09](#l09-right-edge-alignment-severity-error),
[L11](#l11-overdecoration-severity-warn),
and [L15](#l15-homogeneous-frame-severity-warn).

`--fix` also lines up arrow heads in consecutive one-arrow rows when they lie
within three columns, changing only the gap before each arrow. It never pads
inside a flow arrow of [L03](#l03-arrow-style-severity-error) with a shaft of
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

## L01: Box Closure (severity: error)

**What:** Every `┌` corner must have a matching `└` at the same column position;
every `┐` must have a matching `┘` at the same display column. A closing corner
with no opening corner above it is reported as an orphan even when the frame's
top row is missing entirely, so a frame that lost its top border still fails.
Tree branches are not borders and are never reported. Matching uses the shared
Unicode/ANSI width model. Reported L01 diagnostic columns remain one-based
UTF-16 source offsets so editor integrations keep their existing coordinates.

**Why:** An unclosed frame box is visually deceptive — it implies containment
it doesn't deliver, and the unclosed edge is often invisible at a glance.

**Source:** [`L01_box_closure`](../lib/lint/rules.ts)

### Valid

```
┌─ Status ──────┐
│  item-a  done │
│  item-b  wait │
└───────────────┘
```

### Invalid

```text
┌─ Status ─────────────┐
│  item-a    done       │
│  item-b    in progress│
```

Output:
```text
file:2:1: L01 Unclosed box: '┌' at line 2, col 1 has no matching '└' at same column
```

---

## L02: Tree Chars (severity: error)

**What:** The last child in each group of siblings must use `└──`, not `├──`.

**Why:** `├──` means "more siblings follow"; `└──` means "last child." Using
`├──` for the last item misleads the reader about the list's structure.

**Source:** [`L02_tree_chars`](../lib/lint/flow-rules.ts)

### Valid

```
project
├── src
│   ├── components
│   └── utils
└── package.json
```

### Invalid

```text
project
├── src
│   ├── components
│   ├── utils
├── tests
├── package.json
```

Output:
```text
file:6:1: L02 Last tree child uses '├──' but should use '└──'
```

---

## L03: Arrow Style (severity: error)

**What:** Only one arrow style is allowed per diagram.

Recognized styles:

```text
→
-->
─→
──>
```

**Why:** Mixed arrow styles force the reader to verify that the styles are
equivalent rather than distinct, adding cognitive overhead without information.

**Source:** [`L03_arrow_style`](../lib/lint/flow-rules.ts)

### Valid

```
[Step A] --> [Step B] --> [Step C]
```

### Invalid

```text
[Step A] --> [Step B] → [Step C] --> [Step D]
```

Output:
```text
file:1:1: L03 Mixed arrow styles: diagram uses '-->' and '→' — pick one style
```

---

## L04: Column Widths (severity: error)

**What:** All rows in a markdown table must have the same column count.
The separator row (`|---|---|`) must match the header column count.

**Why:** Mismatched column counts break the visual grid — the reader must
count pipes instead of reading structure.

**Source:** [`L04_column_widths`](../lib/lint/flow-rules.ts)

### Valid

```
Option A    | Option B    | Option C
------------|-------------|----------
fast        | slow        | medium
stateless   | persistent  | persistent
```

### Invalid

```text
Option A    | Option B
------------|-------------|----------
fast        | slow        | medium
```

Output:
```text
file:2:1: L04 Table separator has 3 columns but header has 2 columns
```

---

## L05: Flow Integrity (severity: error)

**What:** When two or more `[Box]` tokens appear on the same line, one complete
directed or undirected connection must occupy the region between each
consecutive pair.

**Why:** Adjacent boxes without a connection are ambiguous. Finding an arrow
symbol somewhere in prose between them does not identify a relationship; the
whole region must use a recognized connector.

**Source:** [`L05_flow_integrity`](../lib/lint/flow-rules.ts)

Recognized forms include bare arrows (`->`, `<-`, `-->`, `<--`, `<->`, `<-->`,
`→`, `←`, `↔`, `─→`, `──>`, `->>`, `-->>`), bare undirected dash runs (`--` or
longer), labeled directed edges (`-- sends -->`, `<-- sends --`,
`<-- syncs -->`), and labeled undirected edges (`-- shares bus --`). Labels may
contain conditions, such as `-- load > 8 -->`, and bounding dash runs may be
longer. L05 validates the connector's syntax; it does not infer its direction
from the label.

Boxes separated only by three or more spaces are treated as parallel layout
(e.g. side-by-side comparison columns) and do not require a connection. After
such a gap, a separate `+-->` branch connector may start the next parallel
column; it is not an edge from the preceding box.

### Valid

```text
[Auth] -- authenticates --> [Handler] --> [Response]
[Worker] <-- dispatches -- [Queue]
[Autoscaler] -- load > 8 --> [Scale out]
[Reader] -- shares bus -- [Writer]
```

### Invalid

```text
[Auth] label mentions -> symbol [Handler]
[Handler] -> <- [Response]
```

Output:
```text
file:1:1: L05 2 boxes on same line with no connection between them: [Auth], [Handler]
```

---

## L06: Priority Scale (severity: warn)

**What:** When `▲` appears in a diagram, `▼` must also appear, and vice versa.

**Why:** A priority scale with only one end is not a scale — the reader
cannot determine whether the listed items are near the top or bottom of
the full range.

**Source:** [`L06_priority_scale`](../lib/lint/flow-rules.ts)

### Valid

```
▲ high
  critical-bug
  security-patch
▼ low
  cosmetic-fix
```

### Invalid

```text
▲ high
  critical-bug
  security-patch
  performance-fix
```

Output:
```text
file:1:1: L06 Priority scale has '▲' but missing '▼' — scales require both ends
```

---

## L07: No Mermaid + ASCII Mix (severity: warn)

**What:** A document must not contain both a Mermaid fenced block and ASCII
diagram characters such as box corners, arrows, or tree branches.

**Why:** Mixing two diagram encoding systems forces the reader to context-switch
between visual vocabularies. It also signals that the response lacks a coherent
visual strategy.

**Source:** [`L07_no_mermaid_mix`](../lib/lint/flow-rules.ts)

### Valid

A file with only ASCII diagrams:

```
[A] --> [B] --> [C]
```

### Invalid

A file with both a Mermaid block and ASCII art (shown as `text` fences to
avoid triggering the rule):

```text
[A] --> [B]

` ``mermaid
graph TD
  A --> B
` ``
```

Output:
```text
file:4:1: L07 Response mixes Mermaid (line 4) and ASCII diagrams — use one format only
```

---

## L08: Frame Width Discipline (severity: error)

**What:** All rows inside a `┌─ … ─┐` frame block must have the same
display width (measured in terminal columns).

**Why:** Ragged right edges in a frame add visual noise without information.
Consistent width makes the frame a clean visual container.

**Source:** [`L08_frame_width`](../lib/lint/frame-geometry.ts)

Display width counts each Unicode character as 1 column (box-drawing
characters, arrows, Latin, and Cyrillic are single-width); characters with
East Asian Width W or F in Unicode 17, such as CJK and emoji like `⌛`, are
double-width. L08 checks the closed frames that L09 checks.

### Valid

```
┌─ Status ──────┐
│  item-a  done │
│  item-b  wait │
│  item-c  ok   │
└───────────────┘
```

### Invalid

```text
┌─ Status ─────┐
│  item-a done │
│  item-b in progress - this line is much wider than the frame header
└─────────────────────────────┘
```

Output:
```text
file:3:1: L08 Frame row width 68 differs from frame header width 16 (line 1)
```

---

## L09: Right-Edge Alignment (severity: error)

**What:** For every frame block, the closing `│` on each inner row and the
bottom-right `┘` corner must land at the exact same character-column as the
top-right `┐` corner (the **anchor column**).

**Why:** L08 catches overall row-width drift but uses `trimEnd()` and a single
display-width metric — it does not catch the specific defect where a row's
closing `│` lands at column W+1 (or W−1) while the top `┐` sits at column W.
A common real-world example is `│  long row PASS │` whose right `│` extends
past the top `┐`: L08 may flag the width difference, but L09 reports the
column-precise drift on every offending row, including the bottom `┘`.

**Source:** [`L09_right_edge_alignment`](../lib/lint/frame-geometry.ts)

L09 uses visual-column indexing via the shared `lib/lint/width.ts` helper:
ANSI escapes (`\x1b[...m`), combining marks (U+0300..U+036F and U+20D0..U+20FF),
zero-width joiners (U+200B..U+200F), variation selectors (U+FE00..U+FE0F), and BOM strip
to width 0; East Asian Width W and F characters (CJK, emoji) count as 2 cols,
and so does any narrow character followed by U+FE0F, such as `⚠️`. Lines with no
`│` (decorative gap lines) are skipped. Frames that never close are not
flagged here — L01 reports unclosed frames separately.

Frames in bare prose and in plain ` ``` ` fences, the blocks the linter checks,
can be **autofixed** in-place via `feynman lint --fix <file>`. The autofix
engine rebuilds the top/bottom borders and pads inner rows so every `│`/`┘`
lands at the same visual column. Fences with a language tag (` ```ts `,
` ```bash `, ` ```mermaid `, ` ```text `) hold code or samples and are never
rewritten.

The linter and autofix find block boundaries the same way, like CommonMark
does for backtick fences. A line that starts with three or more backticks
opens a block, and a non-empty rest of that line (the info string) makes it a
tagged block. An info string cannot contain a backtick, so ` ```npm ci``` ` in
prose is inline code and opens nothing. Only a line made of backticks alone,
at least as many as the opening run, closes the block. Every other line inside
is content: a ` ```ts ` line inside a ` ````markdown ` block neither closes it nor
starts a new one. `~~~` fences are not recognised. Any non-empty tag, such as
` ```c++ `, ` ``` ts ` or ` ```ts title="a.ts" `, makes a tagged block, which the
linter skips and `--fix` does not rewrite. A prose line that only starts with
inline code, such as ` ```npm ci``` installs it. `, neither opens a block nor
ends a diagram written without a fence.

### Valid

```
┌─ Status ─┐
│  done    │
│  wait    │
└──────────┘
```

### Invalid

```text
┌─ Status ─┐
│  done    │
│  long row PASS │
└──────────┘
```

Output:
```text
file:3:11: L09 Frame inner row '│' at col 17 does not align with top '┐' at col 11 (line 1)
```

---

## L10: Mixed-Script Words (severity: warn)

**What:** A single word must not mix Cyrillic and Latin letters (e.g.
`zaфикшено` or `Cyrвнутри`). Hyphenated kebab tokens (`build-cache`,
`feynman-lint`, `worktree-agent-abc123`) and numeric-suffixed alphas (`foo123`)
are whitelisted. Published package identifiers also pass this rule: they use
Latin script. A regression test checks all package names, keywords and binary
names; the core does not read package metadata to exempt mixed-script words.

**Why:** Mixed Cyrillic+Latin tokens are a classic Runglish defect under
fast typing or autocorrect. The token usually renders identically to
its Latin counterpart but breaks search, grep, and IDE rename. Severity
is `warn` not `error` — single-language teams may legitimately use
Russian-spelled English-like terms, so the linter surfaces these without
failing CI exit codes.

**Source:** [`L10_mixed_script`](../lib/lint/rules.ts)

L10 operates on full text (not per-diagram AST), so it catches mixed
tokens in prose, list items, and headings — anywhere words appear. Words
inside fenced code blocks are still checked (the linter treats them as
documentation content, not user-authored samples).

### Valid

```text
повторить зафикшено
проверь build-cache пакет
worktree-agent-abc123
```

### Invalid

```text
повторить zaфикшено
тест Cyrвнутри слова
```

Output:
```text
file:1:11: L10 warn mixed-script token: zaфикшено
```

`--strict` flag promotes L10 warnings to failures; the default exit code
is unaffected by L10 hits.

---

## `language: text` Convention

To include intentionally-invalid diagram examples in documentation (as this
file does), wrap them in fences with the `text` language tag:

````markdown
```text
[A] [B]    ← no arrow — intentionally invalid for L05
```
````

The parser recognizes fenced code blocks but only lints blocks with no
language tag or with diagram-relevant languages. Blocks tagged `text` are
skipped.

This is the recommended way to document "bad" examples without causing
lint failures in your documentation files.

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

**Source:** [`L11_overdecoration`](../lib/lint/frame-economy.ts)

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
|-----------------------|--------|------------------------|
| inline pipe-separated | ~50    | context already set    |
| dot-leader list       | ~120   | default for ≤5 items   |
| frame block           | ~280   | ≥6 items, group needed |

**Autofix:** `feynman lint --fix <file>` converts qualifying frames to
dot-leader. Idempotent — running `--fix` twice produces zero further diff.
Unicode markers (`✓ done`, `✗ fail`, `← готов`) and indentation are
preserved. Non-pattern prose rows fall back to bullets (`- <content>`).

---

## L12: Token Budget (severity: warn)

**What:** A frame whose padding chars exceed its content chars. Padding
includes outer `│` chars and trailing spaces inside each row; content is
the trimmed inner text.

**Why:** When a frame is mostly air, the cost is mostly air. Either tighten
the frame to fit content, drop to a lighter visual, or accept the
token tax explicitly.

**Source:** [`L12_token_budget`](../lib/lint/frame-economy.ts)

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

Cost data comes from `estimateFrameCost` in [`lib/lint/frame-economy.ts`](../lib/lint/frame-economy.ts)
— the same source L12 uses for its threshold check.

---

## L13: Double Wrap (severity: warn)

**What:** A tree (`├──` / `└──`) appearing inside a frame block. Tree
indentation already conveys hierarchy — wrapping it adds zero information
at full border cost.

**Why:** A tree IS a visual structure. Wrapping it in a frame is
double-encoding; the frame contributes nothing the indentation does not
already deliver. Drop the frame, keep the tree.

**Source:** [`L13_double_wrap`](../lib/lint/frame-economy.ts)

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
checks fenced blocks opened with a bare ``` fence (no language tag) that the
parser classifies as diagrams (`looksLikeDiagram` and the `hasFencedBoxPattern`
check in [`lib/lint/parser.ts`](../lib/lint/parser.ts): a high share of box-drawing or
arrow characters, tree branches, labeled boxes with arrows, pipe-table rows,
or two bracketed labels on one line) and that also contain a line-drawing
character (`DIAGRAM_CHAR_RE` in
[`lib/lint/frame-economy.ts`](../lib/lint/frame-economy.ts)) or a flow arrow
(`hasFlowArrow` in [`lib/lint/arrows.ts`](../lib/lint/arrows.ts)).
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

**Source:** [`L15_homogeneous_frame`](../lib/lint/frame-economy.ts)

### Valid for L15 — status frame stays framed

```text
┌─ Deploy status ──────────┐
│ step 1    ← готов        │
│ step 2    ← в работе     │
│ step 3    ← заморожено   │
└──────────────────────────┘
```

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
