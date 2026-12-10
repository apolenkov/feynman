#!/usr/bin/env node
import { finishJudgeScores } from './ascii-judge-results.ts';
import { prepareJudgePackets } from './ascii-judge-packets.ts';

function main(args: readonly string[]): void {
  try {
    const [command, ...values] = args;
    if (command === 'prepare' && values.length === 4) {
      const [root, freeze, results, packets] = values;
      if (
        root !== undefined &&
        freeze !== undefined &&
        results !== undefined &&
        packets !== undefined
      ) {
        prepareJudgePackets(root, freeze, results, packets);
        process.stdout.write(`Blinded judge packets prepared in ${packets}\n`);
        return;
      }
    }
    if (command === 'finish' && values.length === 2) {
      const [packets, root] = values;
      if (packets !== undefined && root !== undefined) {
        finishJudgeScores(packets, root);
        process.stdout.write(`Locked judge scores aggregated in ${packets}/report.json\n`);
        return;
      }
    }
    throw new Error(
      'Usage: node scripts/ascii-judge.ts prepare <repo-root> <freeze.json> <results-dir> <new-packet-dir> | finish <packet-dir> <repo-root>',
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
