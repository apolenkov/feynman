import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import ts from 'typescript';

import {
  COMPARISON_FREEZE_INPUTS,
  COMPARISON_GENERATING_MODEL,
  COMPARISON_JUDGE_MODELS,
  createComparisonFreeze,
  readComparisonFreeze,
  verifyComparisonFreeze,
  writeComparisonFreeze,
} from '../scripts/ascii-comparison-freeze.ts';

const roots: string[] = [];

function fixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-freeze-test-'));
  roots.push(root);
  for (const input of COMPARISON_FREEZE_INPUTS) {
    const file = path.join(root, input);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `fixture: ${input}\n`);
  }
  return root;
}

function commandFor(root: string, dirty = '', codex = 'codex-cli 0.175.0') {
  return (_command: string, args: readonly string[]): string => {
    if (args[0] === 'status') return dirty;
    if (args[0] === 'rev-parse' && args[1] === 'HEAD') return 'head-sha';
    if (args[0] === 'rev-parse') return 'tree-sha';
    if (args[0] === '--version') return codex;
    throw new Error(`Unexpected command in ${root}: ${args.join(' ')}`);
  };
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('paired comparison freeze', () => {
  it('records all fixed identities, hashes, and the seed before a call', () => {
    const root = fixture();
    const freeze = createComparisonFreeze(root, {
      generatingModel: COMPARISON_GENERATING_MODEL,
      judgeModels: COMPARISON_JUDGE_MODELS,
      answerOrderSeed: 'answer-order-2026-12-10-01',
      command: commandFor(root),
      now: () => new Date('2026-12-10T12:00:00.000Z'),
    });

    assert.equal(freeze.source.head, 'head-sha');
    assert.equal(freeze.source.tree, 'tree-sha');
    assert.equal(freeze.source.clean, true);
    assert.equal(Object.keys(freeze.hashes).length, COMPARISON_FREEZE_INPUTS.length);
    assert.equal(freeze.answerOrderSeed, 'answer-order-2026-12-10-01');
    assert.equal(freeze.reasoning, 'medium');
    assert.deepEqual(freeze.judgeModels, COMPARISON_JUDGE_MODELS);
    verifyComparisonFreeze(root, freeze, commandFor(root));
    assert.doesNotThrow(() => {
      verifyComparisonFreeze(root, freeze, commandFor(root, '', 'codex-cli 9.9.9'), {
        checkCodexCli: false,
      });
    });
    assert.throws(() => {
      verifyComparisonFreeze(root, freeze, commandFor(root, '', 'codex-cli 9.9.9'));
    }, /Codex CLI version changed/u);
  });

  it('rejects a dirty checkout, changed input, incomplete hashes, and model drift', () => {
    const root = fixture();
    assert.throws(
      () =>
        createComparisonFreeze(root, {
          generatingModel: COMPARISON_GENERATING_MODEL,
          judgeModels: COMPARISON_JUDGE_MODELS,
          answerOrderSeed: 'seed',
          command: commandFor(root, ' M file'),
        }),
      /clean source checkout/u,
    );
    const freeze = createComparisonFreeze(root, {
      generatingModel: COMPARISON_GENERATING_MODEL,
      judgeModels: COMPARISON_JUDGE_MODELS,
      answerOrderSeed: 'seed',
      command: commandFor(root),
    });
    fs.appendFileSync(path.join(root, COMPARISON_FREEZE_INPUTS[0]), 'changed\n');
    assert.throws(() => {
      verifyComparisonFreeze(root, freeze, commandFor(root));
    }, /changed/u);
    assert.throws(
      () =>
        createComparisonFreeze(root, {
          generatingModel: 'different-model',
          judgeModels: COMPARISON_JUDGE_MODELS,
          answerOrderSeed: 'seed',
          command: commandFor(root),
        }),
      /must match the frozen plan/u,
    );
  });

  it('writes a read-only freeze and rejects incomplete copies', () => {
    const root = fixture();
    const freeze = createComparisonFreeze(root, {
      generatingModel: COMPARISON_GENERATING_MODEL,
      judgeModels: COMPARISON_JUDGE_MODELS,
      answerOrderSeed: 'seed',
      command: commandFor(root),
    });
    const file = path.join(root, 'freeze.json');
    writeComparisonFreeze(file, freeze);
    assert.equal(fs.statSync(file).mode & 0o777, 0o444);
    assert.deepEqual(readComparisonFreeze(file), freeze);
    const incomplete = path.join(root, 'freeze-incomplete.json');
    fs.writeFileSync(incomplete, JSON.stringify({ ...freeze, hashes: {} }));
    assert.throws(() => readComparisonFreeze(incomplete), /incomplete/u);
  });
});

describe('comparison freeze coverage', () => {
  it('hashes every local module the comparison commands import', () => {
    const root = path.join(import.meta.dirname, '..');
    const entries = [
      'scripts/evaluate-ascii.ts',
      'scripts/ascii-judge.ts',
      'scripts/ascii-judge-packets.ts',
      'scripts/ascii-judge-results.ts',
      'scripts/ascii-comparison-freeze.ts',
    ];
    const modules = new Set(entries.map((entry) => path.join(root, entry)));
    for (const file of modules) {
      const { importedFiles } = ts.preProcessFile(fs.readFileSync(file, 'utf8'));
      for (const { fileName } of importedFiles) {
        if (fileName.startsWith('.')) modules.add(path.resolve(path.dirname(file), fileName));
      }
    }
    const frozen = new Set<string>(COMPARISON_FREEZE_INPUTS);
    const missing = [...modules]
      .map((file) => path.relative(root, file).split(path.sep).join('/'))
      .filter((file) => !frozen.has(file));
    assert.deepEqual(missing, []);
  });
});
