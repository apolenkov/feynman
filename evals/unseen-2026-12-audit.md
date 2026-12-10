# December primary-task freeze

A fresh Codex author received only the task-author brief, the fixture schema and the A01 conversion prompt. A separate Codex checker reviewed each source sentence, the numbered facts and all answer keys. Neither context generates or judges the formal run. Both ran under Codex CLI 0.175.0; the environment's default Codex model is `gpt-6.2-astra`, not the frozen generating model `gpt-5.6-luna`, and no per-context model override was recorded.

The only model call before this freeze was one baseline-only generation on a synthetic placeholder U01 (`moon-kiln weaving`), not the frozen U01 (`moon-ink weaving`), not any frozen U/A/R task and not the skill arm. Its evidence stays outside this repository.

Frozen fixture SHA-256: `d481a0571152b89d93b3d36de3b334015262db2776b23b2fb34ab22838a29374`. Prettier formatted the author’s JSON without changing its parsed values. The independently audited author file had SHA-256 `4c7cbda360318e8f79a565d1512b3173f15c224b686954a9a2bc0cf875ed7221`.

The fixture has 12 sources, 120 sentences, 1,826 words and 166 scored facts. There are six whole-source conversions, six question tasks, 24 hidden reading questions and six primary answer keys. U03 and U07 use 60 columns; the others use 80.

Shared prerequisites occur in U01–U06. Those same six include conjunctions, explicit absences and local setting overrides. U01–U03, U05 and U06 contain loops.

The three source files under `evals/unseen-2026-12/` hold four tasks each. Run `node scripts/build-unseen-december.ts` to reproduce the full fixture. The fixture test compares the entire generated file and its SHA-256.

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
