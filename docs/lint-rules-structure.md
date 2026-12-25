# Structure Lint Rules (L01-L10)

Rules L01-L09 enforce structural correctness of ASCII diagrams. Rule L10
catches Cyrillic/Latin script mixing. Running the linter, `--fix`, `--explain`
and the token-economy rules L11-L15 are described in
[lint-rules.md](lint-rules.md).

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

**Source:** [`L02_tree_chars`](../lib/lint/checks/flow-rules.ts)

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

**Source:** [`L03_arrow_style`](../lib/lint/checks/flow-rules.ts)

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

**Source:** [`L04_column_widths`](../lib/lint/checks/flow-rules.ts)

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

**Source:** [`L05_flow_integrity`](../lib/lint/checks/flow-rules.ts)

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

**Source:** [`L06_priority_scale`](../lib/lint/checks/flow-rules.ts)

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

**Source:** [`L07_no_mermaid_mix`](../lib/lint/checks/flow-rules.ts)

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

**Source:** [`L08_frame_width`](../lib/lint/checks/frame-geometry.ts)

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

**Source:** [`L09_right_edge_alignment`](../lib/lint/checks/frame-geometry.ts)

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
`zaфикшено` or `Cyrвнутри`; the samples below quote Russian words —
`зафикшено` 'recorded', `внутри` 'inside', `повторить` 'repeat',
`проверь` 'check', `пакет` 'package', `тест` 'test', `слова` 'words' —
and each mixed token splices Latin letters into one of the first two).
Hyphenated kebab tokens (`build-cache`,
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
