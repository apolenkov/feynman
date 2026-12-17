import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint } from 'eslint';

const eslint = new ESLint();

async function messages(
  source: string,
  filePath = 'lib/lint/rules.ts',
): Promise<readonly Readonly<{ ruleId: string | null; message: string; severity: number }>[]> {
  const results = await eslint.lintText(source, { filePath });
  return results.flatMap((result) => result.messages);
}

async function ruleIds(source: string, filePath?: string): Promise<readonly (string | null)[]> {
  return (await messages(source, filePath)).map((message) => message.ruleId);
}

function longFunction(name: string, lines: number): string {
  const body = Array.from(
    { length: lines },
    (_, index) => `  const v${String(index)} = ${String(index)};`,
  );
  return [`export function ${name}(): number {`, ...body, '  return 0;', '}', ''].join('\n');
}

test('forbids inline eslint-disable comments and keeps underlying rules active', async () => {
  const source = [
    '/* eslint-disable no-restricted-syntax -- Attempted inline override. */',
    "export async function load(): Promise<unknown> { return import('./rules.ts'); }",
    '/* eslint-enable no-restricted-syntax */',
    '',
  ].join('\n');
  const found = await messages(source);
  assert.ok(
    found.some(
      (message) =>
        message.ruleId === null &&
        message.severity >= 1 &&
        message.message.includes('noInlineConfig'),
    ),
  );
  assert.ok(found.some((message) => message.ruleId === 'no-restricted-syntax'));
});

test('allows process.exitCode only in a main function outside lib', async () => {
  const helper = await ruleIds(
    'export function helper(): void { process.exitCode = 1; }',
    'scripts/release-smoke.ts',
  );
  assert.ok(helper.includes('no-restricted-syntax'));
  const main = await ruleIds(
    'export function releaseMain(): void { process.exitCode = 1; }',
    'scripts/release-smoke.ts',
  );
  assert.ok(!main.includes('no-restricted-syntax'));
});

test('rejects module-level let and functions longer than the standard limit', async () => {
  const moduleLet = await ruleIds('export let count = 1;\n', 'scripts/release-smoke.ts');
  assert.ok(moduleLet.includes('functional/no-let'));
  const longFn = await ruleIds(longFunction('tally', 31), 'scripts/release-smoke.ts');
  assert.ok(longFn.includes('max-lines-per-function'));
});
