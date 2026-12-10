#!/usr/bin/env node
import { finishJudgeScores } from './ascii-judge-results.ts';
import { prepareJudgePackets } from './ascii-judge-packets.ts';

function main(args: readonly string[]): void {
  try {
    const [command, ...values] = args;
    if (command === 'prepare' && values.length === 5) {
      const [root, freeze, results, packets, state] = values;
      if (
        root !== undefined &&
        freeze !== undefined &&
        results !== undefined &&
        packets !== undefined &&
        state !== undefined
      ) {
        prepareJudgePackets(root, freeze, results, packets, state);
        process.stdout.write(
          `Blinded judge packets prepared in ${packets}; private state in ${state}\n`,
        );
        return;
      }
    }
    if (command === 'finish' && values.length === 3) {
      const [packets, state, root] = values;
      if (packets !== undefined && state !== undefined && root !== undefined) {
        finishJudgeScores(packets, state, root);
        process.stdout.write(`Locked judge scores aggregated in ${state}/report.json\n`);
        return;
      }
    }
    throw new Error(
      'Usage: node scripts/ascii-judge.ts prepare <repo-root> <freeze.json> <results-dir> <packet-dir> <state-dir> | finish <packet-dir> <state-dir> <repo-root>',
    );
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    // CLI failure is surfaced through Node's exit status. Test: tests/ascii-judge.test.ts.
    // eslint-disable-next-line feynman/no-local-mutation -- The CLI must set a nonzero exit code.
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  main(process.argv.slice(2));
}
