# December primary-task freeze

A separate DeepSeek author context received the task-author brief and produced the fixture. A separate Codex checker, in its own clean context, reviewed each source sentence, the numbered facts and all answer keys. The author did not judge, and neither the author nor the checker held a judge packet or a scored answer. The judges are Gemini `gemini-4-neon-high` and Codex `gpt-6.2-astra`, both from other model families than the DeepSeek author. The checker ran under Codex CLI 0.175.0; its exact model identifier was not retained, and the environment default is `gpt-6.2-astra`. The frozen generating model is `gpt-5.6-luna`; it did not author the tasks.

The only model call before this freeze was one baseline-only generation on a synthetic placeholder U01, not a frozen U/A/R task and not the skill arm. Its source had SHA-256 `2bbdb475bf43cc9755b098e246fbbed5e62ed1a575fa17388b520cdc00d1f4b4`; this is the hash of the text printed below. The smoke-run prompt recorded at the time had SHA-256 `2482cd55d30036418f71d7ee4c4429394879d4b692d36fc5013d26d413e35bdc`; that is a historical hash of the unpublished prompt bytes and is not rebuilt by the current prompt template. The full placeholder source is reproduced below. It is a short practice text about moon-kiln weaving, written before the independent U01 file, and was not derived from the frozen U01, which is about moon-ink weaving.

```text
In the fictional practice of U01 moon-kiln weaving, the curator begins each cycle by recording the selected clay color in a ledger. The curator places a sample tile beside the kiln and marks its shelf with a copper tag. A blue tile is cooled in the eastern alcove, while a green tile is cooled in the western alcove. The kiln operator checks the temperature before firing, and the keeper checks the tag after cooling. If both checks succeed, the curator records the batch as ready for glazing. If either check fails, the tile remains on the inspection shelf until the next cycle. The glazer receives only batches marked ready, and the glazer writes the glaze name beside the color in the ledger. The ledger is kept in a locked cabinet near the workroom entrance. On every third cycle, the keeper compares the current tile with the sample tile. A mismatch sends the current tile back to inspection. The practice has no route from the glazing table to the kiln. It has no second ledger. Each cycle ends when the keeper signs the record, whether or not a tile reached glazing. These rules apply to all moon-kiln weaving batches at this fictional workshop.
```

Frozen fixture SHA-256: `d481a0571152b89d93b3d36de3b334015262db2776b23b2fb34ab22838a29374`. Prettier formatted the author’s JSON without changing its parsed values. The independently audited author file had SHA-256 `4c7cbda360318e8f79a565d1512b3173f15c224b686954a9a2bc0cf875ed7221`.

The fixture has 12 sources, 120 sentences, 1,826 words and 166 scored facts. There are six whole-source conversions, six question tasks, 24 hidden reading questions and six primary answer keys. U03 and U07 use 60 columns; the others use 80.

Shared prerequisites occur in U01–U06. Those same six include conjunctions, explicit absences and local setting overrides. U01–U03, U05 and U06 contain loops.

The three source files under `evals/unseen-tasks/` hold four tasks each. Readers render them into one task set; `node evals/runner/comparison/build-unseen-december.ts` checks the rendered bytes against the frozen SHA-256 in `unseen-tasks.json.sha256`, and the fixture test does the same.

## Sentence coverage

Sentence numbers follow the prose in order. A semicolon stays within its sentence. Each row links a sentence to one or more numbered facts.

```text
U01: S1=F1,F2; S2=F3,F4; S3=F5,F6; S4=F7,F8; S5=F9; S6=F10,F11; S7=F12,F13; S8=F14; S9=F15; S10=F16.
U02: S1=F1,F2,F3; S2=F1,F3; S3=F4,F5; S4=F6; S5=F7,F8; S6=F9; S7=F10,F11; S8=F12; S9=F13; S10=F14; S11=F15.
U03: S1=F1,F2,F4; S2=F3,F4; S3=F5,F6; S4=F7; S5=F8,F9; S6=F10,F11; S7=F12; S8=F13; S9=F14; S10=F15; S11=F16.
U04: S1=F2; S2=F1,F2; S3=F3,F4; S4=F5,F6; S5=F7; S6=F8,F9; S7=F10,F11; S8=F12; S9=F13; S10=F14.
U05: S1=F2; S2=F1,F2; S3=F3,F4; S4=F5,F6; S5=F7; S6=F8; S7=F9,F10; S8=F11,F12; S9=F13,F14; S10=F15; S11=F16.
U06: S1=F2; S2=F1,F2; S3=F3,F4; S4=F5,F6; S5=F7; S6=F8,F9; S7=F10,F11; S8=F12; S9=F13; S10=F14; S11=F15.
U07: S1=F1; S2=F2,F3,F4; S3=F5; S4=F6,F7,F8,F9; S5=F10,F11,F12,F13; S6=F14,F15,F16; S7=F17.
U08: S1=F1,F2,F3; S2=F4,F5,F6,F7,F8 (inventory count/names); S3=F4; S4=F5; S5=F6; S6=F7; S7=F8; S8=F9; S9=F10; S10=F11; S11=F12.
U09: S1=F1,F2,F3,F6,F8 (interval values and specificity by space/event); S2=F1; S3=F2,F3; S4=F4,F5; S5=F6,F7; S6=F8; S7=F9; S8=F10; S9=F11,F4,F5,F8.
U10: S1=F1,F2,F3; S2=F10; S3=F4; S4=F5; S5=F6; S6=F7,F8; S7=F2,F5,F9; S8=F10; S9=F8,F12; S10=F11; S11=F8,F10.
U11: S1=F11; S2=F1,F2; S3=F3; S4=F4,F7,F9; S5=F4,F5,F6; S6=F7,F8; S7=F9,F10; S8=F11; S9=F11.
U12: S1=F1; S2=F2,F3; S3=F4; S4=F5,F6; S5=F7; S6=F8,F9; S7=F10; S8=F11; S9=F8,F10.
```

## Deviation 2026-12-10

A generation on 2026-12-10, before the December 12 window, was set up with five
freeze files instead of the one freeze and one repeat the plan allows. All 26
`skill` answers to U01–U12 and A01–A14 carried an intermediate agent message
that named the Feynman skill, so no judge packet from it would have been blind.
Six earlier stopped runs also started model calls (`feynman-run-1234` attempts
1–3, and `feynman-run-1234b`, `feynman-run-1234c` and `feynman-run-1234d`); the
`skill` arm reached only U01–U04, and none of them is counted. The complete run
is not counted either, and no judge scored it. One new freeze and one 60-call generation on 2026-12-12
replace it; the runner now records only the last agent message, and the packet
builder refuses an answer that mentions the Feynman skill or `SKILL.md`. By then
`SKILL.md`, the tasks, the prompt template and the judge instructions are byte
for byte those of freeze 2026-12-10e; only the run code and the packet builder
change.
