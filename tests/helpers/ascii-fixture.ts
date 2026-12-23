import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createFixtureWorkspace } from './evaluation-fixture.ts';

const NARROW_TASK_MAX_COLUMNS = 60;
const DEFAULT_TASK_MAX_COLUMNS = 80;
const SUPPRESSION_START_ID = 13;
const AUTH_FILE_MODE = 0o600;

export interface TestFixture {
  readonly base: string;
  readonly root: string;
  readonly output: string;
  readonly temporaryRoot: string;
  readonly authSource: string;
  readonly dispose: () => void;
}

export function write(file: string, contents: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readJsonRecord(filePath: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  assert.ok(isRecord(parsed));
  return parsed;
}

function asciiTasks(): Readonly<{ version: 1; tasks: readonly Record<string, unknown>[] }> {
  return {
    version: 1,
    tasks: Array.from({ length: 14 }, (_, index) => {
      const id = `A${String(index + 1).padStart(2, '0')}`;
      return {
        id,
        prompt: `Transform ${id}.`,
        source:
          id === 'A02'
            ? 'Source branches to Build and Scan; both join at shared Release.'
            : `Public source ${id}.`,
        maxColumns: id === 'A13' ? NARROW_TASK_MAX_COLUMNS : DEFAULT_TASK_MAX_COLUMNS,
        facts: [{ id: 'F1', text: `SECRET_FACT_${id}` }],
        questions: [{ question: `SECRET_QUESTION_${id}`, answer: `SECRET_ANSWER_${id}` }],
      };
    }),
  };
}

function originalTasks(): Readonly<{ evals: readonly Record<string, unknown>[] }> {
  return {
    evals: Array.from({ length: 20 }, (_, index) => {
      const id = index + 1;
      return {
        id,
        category: id >= SUPPRESSION_START_ID ? 'should-not-trigger' : 'should-trigger',
        prompt: `Original prompt ${String(id)}`,
        answer_key: `ORIGINAL_SECRET_${String(id)}`,
      };
    }),
  };
}

const CONTRACT_FIXTURE = [
  '<intensity name="lite">fixture lite rules</intensity>',
  '<intensity name="full">fixture full rules</intensity>',
  '<intensity name="ultra">fixture ultra rules</intensity>',
  '',
].join('\n');

const STATIC_FIXTURE_FILES: readonly (readonly [readonly string[], string])[] = [
  [['evals', 'ascii-transformation-protocol.md'], 'frozen protocol\n'],
  [['.agents', 'plugins', 'marketplace.json'], '{"name":"fixture"}\n'],
  [
    ['plugins', 'feynman', '.codex-plugin', 'plugin.json'],
    '{"name":"feynman","version":"2.0.0","skills":"./skills/"}\n',
  ],
  [['plugins', 'feynman', 'skills', 'feynman', 'SKILL.md'], 'fixture skill\n'],
  [['plugins', 'feynman', 'skills', 'feynman', 'references', 'settings.md'], 'fixture settings\n'],
  [['rules', 'feynman-contract.md'], CONTRACT_FIXTURE],
  [['evals', 'runner', 'delivery', 'capture-evaluation-hook.ts'], 'fixture capture adapter\n'],
  [['dist', 'TARBALL.txt'], 'dist/feynman-fixture.tgz\n'],
  [['dist', 'feynman-fixture.tgz'], 'synthetic tarball bytes\n'],
];

export function fixture(): TestFixture {
  const workspace = createFixtureWorkspace('feynman-ascii-runner-test-');
  const { root, authSource } = workspace;
  write(
    path.join(root, 'evals', 'ascii-transformation', 'A01-A14.json'),
    `${JSON.stringify(asciiTasks().tasks)}\n`,
  );
  write(path.join(root, 'evals', 'evals.json'), `${JSON.stringify(originalTasks())}\n`);
  for (const [segments, contents] of STATIC_FIXTURE_FILES) {
    write(path.join(root, ...segments), contents);
  }
  write(authSource, '{"synthetic":true}\n');
  fs.chmodSync(authSource, AUTH_FILE_MODE);
  return workspace;
}
