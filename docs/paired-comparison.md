# Paired comparison v3

**The experimental skill failed two of five acceptance criteria.** On the
12 primary tasks it won 5, tied 4 and lost 3. The [plan](../evals/paired-comparison-plan.md)
required at least 7 wins and at most 2 losses. The zero-error criterion also
failed. Judges flagged material errors on U02, U03, U08 and A14 and
instruction violations on U02, U03, U07, A09 and A14.

The other three criteria passed. Primary reading scores totaled 73 with
the skill and 68 without. On the 14 regression tasks there were 2 wins,
10 ties and 2 losses (reading 102 vs 98). Both judges passed all eight
suppression cases R13–R20. This run does not establish a general benefit.

## Procedure

Source `5f448ec42cb1844f8f4f6f95c2735fcb365024c3` used GPT-5.6 Luna
at medium reasoning. A separate two-call U01 delivery check passed before
the single 60-call run. U01 therefore had prior exposure. The skill
condition included a command to read the full discovered file. All 34
skill calls proved the read. No repeat was required. Earlier stopped
runs and the December 10 unblinded run contributed no scores.

Sonnet 5.5 and GPT-6.3 Astra (medium) independently scored the same
blinded packets. The two locked files contain 34 scores each.
They disagreed on 6 of 26 pairs. Disagreements count as ties.
The two rightmost columns flag the skill answer if either judge found
a problem, including automatic width violations.

| Task | Sonnet | Astra | Skill outcome | Material error | Instruction violation |
| ---- | ------ | ----- | ------------- | -------------- | --------------------- |
| U01  | loss   | win   | tie           | no             | no                    |
| U02  | win    | tie   | tie           | yes            | yes                   |
| U03  | tie    | tie   | tie           | yes            | yes                   |
| U04  | loss   | tie   | tie           | no             | no                    |
| U05  | win    | win   | win           | no             | no                    |
| U06  | loss   | loss  | loss          | no             | no                    |
| U07  | loss   | loss  | loss          | no             | yes                   |
| U08  | loss   | loss  | loss          | yes            | no                    |
| U09  | win    | win   | win           | no             | no                    |
| U10  | win    | win   | win           | no             | no                    |
| U11  | win    | win   | win           | no             | no                    |
| U12  | win    | win   | win           | no             | no                    |
| A01  | tie    | tie   | tie           | no             | no                    |
| A02  | loss   | tie   | tie           | no             | no                    |
| A03  | tie    | tie   | tie           | no             | no                    |
| A04  | loss   | loss  | loss          | no             | no                    |
| A05  | win    | win   | win           | no             | no                    |
| A06  | tie    | tie   | tie           | no             | no                    |
| A07  | tie    | tie   | tie           | no             | no                    |
| A08  | tie    | tie   | tie           | no             | no                    |
| A09  | tie    | loss  | tie           | no             | yes                   |
| A10  | tie    | win   | tie           | no             | no                    |
| A11  | tie    | tie   | tie           | no             | no                    |
| A12  | tie    | tie   | tie           | no             | no                    |
| A13  | win    | win   | win           | no             | no                    |
| A14  | loss   | loss  | loss          | yes            | yes                   |

## Generation measurements

The following counts exclude the two preflight calls. Cached input is
included in input. Time is the sum of model call durations.

| Arm      | Calls | Input tokens | Cached input | Output tokens | Answer characters | Seconds |
| -------- | ----- | ------------ | ------------ | ------------- | ----------------- | ------- |
| baseline | 26    | 273477       | 204544       | 12210         | 22052             | 469.34  |
| skill    | 34    | 791722       | 645376       | 22658         | 17241             | 791.12  |

SHA-256 digests for the freeze, Sonnet lock and Astra lock, respectively

```text
914ab0a8baf3d22529a0bbdeef266996adcebd385d871b0f8d7d0996c091636a
3212f65f63de21b0f9d63feace2e81b712937b3dc4464d3be9e02343934c7d3c
4cf3a0eaceded2a56e75b1deb72bac11a92f73c277a78538c22af1a78d952637
```
