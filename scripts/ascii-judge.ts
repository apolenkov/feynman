#!/usr/bin/env node
import { prepareJudgePackets } from './ascii-judge-packets.ts';
import { finishJudgeScores } from './ascii-judge-results.ts';

const PREPARE_ARG_COUNT = 5;
const FINISH_ARG_COUNT = 3;
const JUDGE_USAGE =
  'Usage: node scripts/ascii-judge.ts prepare <repo-root> <freeze.json> <results-dir> <packet-dir> <state-dir> | finish <packet-dir> <state-dir> <repo-root>';

function runPrepare(values: readonly string[]): void {
  const [root, freezePath, resultsDir, packetDir, stateDir] = values;
  if (
    values.length !== PREPARE_ARG_COUNT ||
    root === undefined ||
    freezePath === undefined ||
    resultsDir === undefined ||
    packetDir === undefined ||
    stateDir === undefined
  ) {
    throw new Error(JUDGE_USAGE);
  }
  prepareJudgePackets({ root, freezePath, resultsDir, packetDir, stateDir });
  process.stdout.write(
    `Blinded judge packets prepared in ${packetDir}; private state in ${stateDir}\n`,
  );
}

function runFinish(values: readonly string[]): void {
  const [packets, state, root] = values;
  if (
    values.length !== FINISH_ARG_COUNT ||
    packets === undefined ||
    state === undefined ||
    root === undefined
  ) {
    throw new Error(JUDGE_USAGE);
  }
  finishJudgeScores(packets, state, root);
  process.stdout.write(`Locked judge scores aggregated in ${state}/report.json\n`);
}

function dispatchCommand(args: readonly string[]): void {
  const [command, ...values] = args;
  if (command === 'prepare') {
    runPrepare(values);
    return;
  }
  if (command === 'finish') {
    runFinish(values);
    return;
  }
  throw new Error(JUDGE_USAGE);
}

function main(args: readonly string[]): void {
  try {
    dispatchCommand(args);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    // CLI failure is surfaced through Node's exit status. Test: tests/ascii-judge.test.ts.
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  main(process.argv.slice(2));
}
