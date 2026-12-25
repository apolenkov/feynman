# Run the December paired comparison

Use the clean source revision recorded in the run freeze. It must include the runner, comparison activation manifest fix, unseen fixture and scoring tools. Use a private directory outside the checkout for the freeze, generation evidence and judging. Give each judge only its packet and scoring instructions. The seed and condition map identify the arms.

## Before generation

From the repository root, check the exact dataset bytes, install the locked dependencies and check Codex connectivity in the same environment the runner will inherit.

```sh
node evals/runner/comparison/check-unseen-checksum.ts
npm ci
codex doctor --network-only
```

Where the working network route needs an HTTP(S) proxy, export the corresponding proxy variables before starting the runner. An isolated Codex home inherits these variables. A proxy set only in a user profile will be missing there.

Use the already recorded freeze for this run and for any permitted repeat. To create the initial freeze once, supply the private output directory in `RUN_DIR`. The following command writes an exclusive file. Retain it before starting generation.

```sh
node evals/runner/comparison/freeze.ts create . "${RUN_DIR}/freeze.json" \
  --generating-model gpt-5.6-luna --sonnet-judge claude-sonnet-5-5 \
  --codex-judge gpt-6.3-astra --seed "$(node -p "require('node:crypto').randomBytes(32).toString('hex')")"
node evals/runner/comparison/freeze.ts verify . "${RUN_DIR}/freeze.json"
```

## V3 preflight

Verify proxy connectivity in the runner environment before generation.
After freeze verification, run the excluded check once.

```sh
node evals/runner/generation/evaluate-ascii.ts gpt-5.6-luna "${RUN_DIR}/preflight" \
  --development --comparison --tasks U01
```

Require both U01 records to succeed and the skill record to prove a full
native read. Keep answers sealed. Use medium reasoning for the Astra judge.

## Generation and scoring

Start only after the authorized December 12 window. The unfiltered runner rotates the two conditions across 12 primary and 14 regression tasks, then runs eight suppression tasks with the skill. It records all 60 calls under `attempt-1`.

```sh
node evals/runner/generation/evaluate-ascii.ts gpt-5.6-luna "${RUN_DIR}/attempt-1" \
  --comparison --freeze "${RUN_DIR}/freeze.json"
```

If generation stops, preserve the first directory unopened. Repeat the full command once with `attempt-2` under the same freeze. Only the repeat counts. A second stop fails the comparison. Keep both attempts for the report.

Use the successful complete generation directory for blind scoring. The [fixed protocol](paired-comparison-plan.md) defines the five pass conditions and the [judge instructions](comparison-judge-instructions.md) define the score records.

```sh
node evals/runner/judge/cli.ts prepare . "${RUN_DIR}/freeze.json" \
  "${RUN_DIR}/attempt-1" "${RUN_DIR}/handout" "${RUN_DIR}/private"
```

When a repeat counts, use `attempt-2` in the preparation command. Only the `handout/judge-1` and `handout/judge-2` directories may leave the operator. Copy each one to a fresh empty parent outside `RUN_DIR`, keeping the directory name `judge-1` or `judge-2`; choose new parent names if these already exist. The condition map, freeze copy and the final report stay in `private/`.

```sh
mkdir -p /tmp/feynman-judge-1 /tmp/feynman-judge-2
cp -R "${RUN_DIR}/handout/judge-1" /tmp/feynman-judge-1/
cp -R "${RUN_DIR}/handout/judge-2" /tmp/feynman-judge-2/
```

Give only `/tmp/feynman-judge-1/judge-1` and the judge instructions to a fresh `claude-sonnet-5-5` context through the Sonnet CLI. Give only `/tmp/feynman-judge-2/judge-2` and the same instructions to a fresh Codex context using `gpt-6.3-astra`. Keep the repository, run freeze, generation directories and mapping outside both contexts. Each judge returns a complete `scores.locked.json` beside its packet copy. Copy both score files back into the handout before scoring:

```sh
cp /tmp/feynman-judge-1/judge-1/scores.locked.json "${RUN_DIR}/handout/judge-1/scores.locked.json"
cp /tmp/feynman-judge-2/judge-2/scores.locked.json "${RUN_DIR}/handout/judge-2/scores.locked.json"
node evals/runner/judge/cli.ts finish "${RUN_DIR}/handout" "${RUN_DIR}/private" .
```

Keep the two score files and the generated report together with the original generation evidence. Each invocation record contains the answer length, usage (or `unavailable`) and elapsed time. Report any stopped generation attempt alongside the attempt used for scoring. Publish a result only under the reporting conditions in the fixed plan.

## Deviation 2026-12-10

A complete 60-call generation ran on 2026-12-10 in `feynman-run-1234e`, before
the December 12 window, and its setup wrote five freeze files where this runbook
uses one freeze plus at most one repeat. All 26 `skill` answers to U01–U12 and
A01–A14 carried an intermediate agent message that named the Feynman skill, so
the handout would not have been blind. That run is not scored.

Six earlier stopped runs also started model calls: `feynman-run-1234` attempts
1–3, and `feynman-run-1234b`, `feynman-run-1234c` and `feynman-run-1234d`. They
stopped early, at or before U04; the `skill` arm reached only U01–U04. None of
them is counted or scored.

On 2026-12-12 create one new freeze as described above, run `attempt-1` once,
and use `attempt-2` only if generation stops. The runner now keeps only the
last agent message, and `prepare` refuses an answer that mentions the Feynman
skill or `SKILL.md`. On that day `SKILL.md`, the tasks, the prompt template and
the judge instructions are byte for byte those of freeze 2026-12-10e; only the
run code and the packet builder change.
