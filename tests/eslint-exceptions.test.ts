import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ESLint } from 'eslint';

const MUTATION = 'feynman/no-local-mutation';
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

describe('reviewed exceptions in the ESLint configuration', () => {
  it('reports every kind of local mutation in implementation code', async () => {
    const samples = [
      ['let', 'export function f(): number { let x = 1; return x; }'],
      ['var', 'export function f(): number { var x = 1; return x; }'],
      ['assignment', 'export function f(): number { const o = { a: 1 }; o.a = 2; return o.a; }'],
      ['update', 'export function f(): number { const o = { a: 1 }; o.a++; return o.a; }'],
      [
        'delete',
        "export function f(): number { const o: Record<string, number> = { a: 1 }; delete o['a']; return 0; }",
      ],
      [
        'array mutator',
        'export function f(): number[] { const a: number[] = []; a.push(1); return a; }',
      ],
      [
        'computed array mutator',
        "export function f(): number[] { const a: number[] = []; a['push'](1); return a; }",
      ],
      [
        'map mutator',
        "export function f(): number { new Map<string, number>().set('a', 1); return 0; }",
      ],
      ['set mutator', 'export function f(): number { new Set<number>().add(1); return 0; }'],
      [
        'map or set mutator',
        'export function f(): number { new Set<number>().clear(); return 0; }',
      ],
      [
        'builder mutator',
        "export function f(): string { return { update: (s: string): string => s }.update('x'); }",
      ],
    ] as const;
    for (const [kind, source] of samples) {
      assert.ok((await ruleIds(source)).includes(MUTATION), `${kind} must be reported`);
    }
  });

  it('allows process.exitCode only in a main function outside lib', async () => {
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
    assert.ok(main.includes(MUTATION), 'a main function still needs its mutation exception');
  });

  it('accepts a reviewed exception with its reason and keeps the import restriction', async () => {
    const source = [
      `/* eslint-disable ${MUTATION} -- A local counter. Test: tests/sample.test.ts. */`,
      'export async function f(): Promise<number> {',
      '  let x = 1;',
      '  x++;',
      "  await import('./rules.ts');",
      '  return x;',
      '}',
      `/* eslint-enable ${MUTATION} */`,
      '',
    ].join('\n');
    const ids = await ruleIds(source);
    assert.ok(!ids.includes(MUTATION));
    assert.ok(ids.includes('no-restricted-syntax'), 'dynamic imports stay forbidden in lib');
  });

  it('rejects a long function without its directive', async () => {
    assert.ok(
      (await ruleIds(longFunction('tally', 51), 'scripts/release-smoke.ts')).includes(
        'max-lines-per-function',
      ),
    );
  });

  it('rejects an unused, undescribed or unpaired directive', async () => {
    const unused = await messages(
      [
        `/* eslint-disable ${MUTATION} -- Nothing to excuse. */`,
        'export const x = 1;',
        `/* eslint-enable ${MUTATION} */`,
        '',
      ].join('\n'),
    );
    assert.ok(
      unused.some(
        (message) =>
          message.ruleId === null &&
          message.severity === 2 &&
          message.message.includes('Unused eslint-disable'),
      ),
    );
    const undescribed = await ruleIds(
      [
        `/* eslint-disable ${MUTATION} */`,
        'export function f(): number { let x = 1; x = 2; return x; }',
        `/* eslint-enable ${MUTATION} */`,
        '',
      ].join('\n'),
    );
    assert.ok(undescribed.includes('@eslint-community/eslint-comments/require-description'));
    for (const before of [[], ['export const before = 1;']]) {
      const unpaired = await ruleIds(
        [
          ...before,
          `/* eslint-disable ${MUTATION} -- A local counter. */`,
          'export function f(): number { let x = 1; x = 2; return x; }',
          '',
        ].join('\n'),
      );
      assert.ok(
        unpaired.includes('@eslint-community/eslint-comments/disable-enable-pair'),
        `a disable without its enable must fail with ${String(before.length)} lines before it`,
      );
    }
  });
});
