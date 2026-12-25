import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';

import {
  LOCAL_MUTATION_EXCEPTIONS,
  LOCAL_MUTATION_SELECTORS,
  MUTATION_OWNERS_SETTING,
  NO_LOCAL_MUTATION_RULE,
} from '../../eslint.config.ts';

const MUTATION = 'feynman/no-local-mutation';
const OVER_LIMIT_LINES = 31;
const eslint = new ESLint();

const MUTATION_SAMPLES: readonly (readonly [string, string])[] = [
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
  ['map or set mutator', 'export function f(): number { new Set<number>().clear(); return 0; }'],
  [
    'builder mutator',
    "export function f(): string { return { update: (s: string): string => s }.update('x'); }",
  ],
];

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

async function reportsMutationWithoutOwner(
  file: string,
  source: string,
  remainingOwners: readonly string[],
): Promise<boolean> {
  const checker = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { feynman: { rules: { 'no-local-mutation': NO_LOCAL_MUTATION_RULE } } },
        rules: { [MUTATION]: ['error', ...LOCAL_MUTATION_SELECTORS] },
        settings: { [MUTATION_OWNERS_SETTING]: remainingOwners },
      },
    ],
  });
  const results = await checker.lintText(source, { filePath: file });
  return results.some((result) => result.messages.some((message) => message.ruleId === MUTATION));
}

test('reports every kind of local mutation in implementation code', async () => {
  for (const [kind, source] of MUTATION_SAMPLES) {
    assert.ok((await ruleIds(source)).includes(MUTATION), `${kind} must be reported`);
  }
});

// Inside a loop the rule accepts only the function's own state: a counter it
// reassigns and an accumulator whose value the function itself created. Any
// mutation that reaches an object a caller, another function or the module
// owns stays reported.
const LOOP_OWN_STATE_SAMPLES: readonly (readonly [string, string])[] = [
  [
    'loop counter',
    'export function f(limit: number): number {\n' +
      '  for (let i = 0; i < limit; i++) {\n' +
      '    if (limit > 100) i += 1;\n' +
      '  }\n' +
      '  return limit;\n' +
      '}\n',
  ],
  [
    'own array accumulator',
    'export function f(values: readonly number[]): number[] {\n' +
      '  const kept: number[] = [];\n' +
      '  for (const value of values) {\n' +
      '    if (value > 0) kept.push(value);\n' +
      '  }\n' +
      '  return kept;\n' +
      '}\n',
  ],
  [
    'own object built with new',
    'export function f(keys: readonly string[]): Set<string> {\n' +
      '  const seen = new Set<string>();\n' +
      '  for (const key of keys) {\n' +
      '    seen.add(key);\n' +
      '  }\n' +
      '  return seen;\n' +
      '}\n',
  ],
  [
    'own buffer allocated with a literal size',
    'export function f(limit: number): Uint8Array {\n' +
      '  const own = new Uint8Array(8);\n' +
      '  for (let i = 0; i < limit; i++) {\n' +
      '    own[i] = 1;\n' +
      '  }\n' +
      '  return own;\n' +
      '}\n',
  ],
  [
    'set built from caller values',
    'export function f(input: readonly string[]): Set<string> {\n' +
      '  const seen = new Set(input);\n' +
      '  for (const item of input) {\n' +
      '    seen.add(item);\n' +
      '  }\n' +
      '  return seen;\n' +
      '}\n',
  ],
  [
    'empty map accumulator',
    'export function f(keys: readonly string[]): Map<string, number> {\n' +
      '  const counts = new Map();\n' +
      '  for (const key of keys) {\n' +
      '    counts.set(key, 1);\n' +
      '  }\n' +
      '  return counts;\n' +
      '}\n',
  ],
  [
    'own ArrayBuffer of a literal size',
    'export function f(limit: number): ArrayBuffer {\n' +
      '  const own = new ArrayBuffer(8);\n' +
      '  for (let i = 0; i < limit; i++) {\n' +
      '    own[i] = 1;\n' +
      '  }\n' +
      '  return own;\n' +
      '}\n',
  ],
];

const LOOP_FOREIGN_STATE_SAMPLES: readonly (readonly [string, string])[] = [
  [
    'parameter',
    'export function f(values: number[]): void {\n' +
      '  while (values.length > 0) {\n' +
      '    values.pop();\n' +
      '  }\n' +
      '}\n',
  ],
  [
    'element of a caller array',
    'export function f(rows: { done: boolean }[]): void {\n' +
      '  for (const row of rows) {\n' +
      '    row.done = true;\n' +
      '  }\n' +
      '}\n',
  ],
  [
    'alias of a parameter',
    'export function f(input: number[]): number[] {\n' +
      '  const rows = input;\n' +
      '  for (const value of input) {\n' +
      '    rows.push(value);\n' +
      '  }\n' +
      '  return rows;\n' +
      '}\n',
  ],
  [
    'module-level binding',
    'const cache: number[] = [];\n' +
      'export function f(values: readonly number[]): number[] {\n' +
      '  for (const value of values) {\n' +
      '    cache.push(value);\n' +
      '  }\n' +
      '  return cache;\n' +
      '}\n',
  ],
  [
    'field of a box around a parameter',
    'export function f(input: number[]): number[] {\n' +
      '  const box = { input };\n' +
      '  for (const value of input) {\n' +
      '    box.input.push(value);\n' +
      '  }\n' +
      '  return box.input;\n' +
      '}\n',
  ],
  [
    'element copied out of a caller array',
    'export function f(rows: { done: boolean }[]): { done: boolean }[] {\n' +
      '  const own = [...rows];\n' +
      '  for (let i = 0; i < own.length; i++) {\n' +
      '    own[i]!.done = true;\n' +
      '  }\n' +
      '  return own;\n' +
      '}\n',
  ],
  [
    'field spread out of a caller object',
    'export function f(o: { rows: number[] }): number[] {\n' +
      '  const own = { ...o };\n' +
      '  for (const value of [1, 2]) {\n' +
      '    own.rows.push(value);\n' +
      '  }\n' +
      '  return own.rows;\n' +
      '}\n',
  ],
  [
    'element destructured out of a caller array',
    'export function f(input: number[]): number[] {\n' +
      '  const [rows] = [input];\n' +
      '  for (const value of input) {\n' +
      '    rows.push(value);\n' +
      '  }\n' +
      '  return rows;\n' +
      '}\n',
  ],
  [
    'view over a caller buffer',
    'export function f(buffer: ArrayBuffer, limit: number): Uint8Array {\n' +
      '  const own = new Uint8Array(buffer);\n' +
      '  for (let i = 0; i < limit; i++) {\n' +
      '    own[i] = 1;\n' +
      '  }\n' +
      '  return own;\n' +
      '}\n',
  ],
  [
    'view through a globalThis constructor',
    'export function f(buffer: ArrayBuffer, limit: number): Uint8Array {\n' +
      '  const own = new globalThis.Uint8Array(buffer);\n' +
      '  for (let i = 0; i < limit; i++) {\n' +
      '    own[i] = 1;\n' +
      '  }\n' +
      '  return own;\n' +
      '}\n',
  ],
  [
    'view through an aliased constructor',
    'export function f(buffer: ArrayBuffer, limit: number): Uint8Array {\n' +
      '  const View = Uint8Array;\n' +
      '  const own = new View(buffer);\n' +
      '  for (let i = 0; i < limit; i++) {\n' +
      '    own[i] = 1;\n' +
      '  }\n' +
      '  return own;\n' +
      '}\n',
  ],
  [
    'view through the Node Buffer constructor',
    'export function f(buffer: ArrayBuffer, limit: number): Uint8Array {\n' +
      '  const own = new Buffer(buffer);\n' +
      '  for (let i = 0; i < limit; i++) {\n' +
      '    own[i] = 1;\n' +
      '  }\n' +
      '  return own;\n' +
      '}\n',
  ],
  [
    'buffer with a computed size',
    'export function f(limit: number): Uint8Array {\n' +
      '  const own = new Uint8Array(limit);\n' +
      '  for (let i = 0; i < limit; i++) {\n' +
      '    own[i] = 1;\n' +
      '  }\n' +
      '  return own;\n' +
      '}\n',
  ],
  [
    'binding of the enclosing function from a nested one',
    'export function f(values: readonly number[]): number[] {\n' +
      '  const cache: number[] = [];\n' +
      '  function add(value: number): void {\n' +
      '    for (const item of [value]) {\n' +
      '      cache.push(item);\n' +
      '    }\n' +
      '  }\n' +
      '  if (values.length > 0) add(values[0] ?? 0);\n' +
      '  return cache;\n' +
      '}\n',
  ],
  [
    'field of a box around a module binding',
    'const shared: number[] = [];\n' +
      'export function f(values: readonly number[]): number[] {\n' +
      '  const holder = { items: shared };\n' +
      '  for (const value of values) {\n' +
      '    holder.items.push(value);\n' +
      '  }\n' +
      '  return holder.items;\n' +
      '}\n',
  ],
  [
    'let accumulator rebound to a caller value',
    'export function f(input: number[]): number[] {\n' +
      '  for (const value of input) {\n' +
      '    let rows: number[] = [];\n' +
      '    rows = input;\n' +
      '    rows.push(value);\n' +
      '  }\n' +
      '  return input;\n' +
      '}\n',
  ],
  [
    'accumulator rebound by an inner for-of header',
    'export function f(input: number[]): number[] {\n' +
      '  for (const turn of [1, 2]) {\n' +
      '    let rows: number[] = [];\n' +
      '    for (rows of [input]) {\n' +
      '      rows.push(turn);\n' +
      '    }\n' +
      '  }\n' +
      '  return input;\n' +
      '}\n',
  ],
  [
    'constructor name redefined in the file',
    'const Set = class {\n' +
      '  add(): void {}\n' +
      '};\n' +
      'export function f(input: readonly string[]): unknown {\n' +
      '  const seen = new Set();\n' +
      '  for (const item of input) {\n' +
      '    seen.add(item);\n' +
      '  }\n' +
      '  return seen;\n' +
      '}\n',
  ],
  [
    'ArrayBuffer of a computed size',
    'export function f(limit: number): ArrayBuffer {\n' +
      '  const own = new ArrayBuffer(limit);\n' +
      '  for (let i = 0; i < limit; i++) {\n' +
      '    own[i] = 1;\n' +
      '  }\n' +
      '  return own;\n' +
      '}\n',
  ],
  [
    'constructor name redefined in a nested block',
    'export function f(input: Set<number>, limit: number): Set<number> {\n' +
      '  for (let i = 0; i < limit; i++) {\n' +
      '    let own = new Set<number>();\n' +
      '    {\n' +
      '      const Set = class { constructor() { return input; } };\n' +
      '      own = new Set();\n' +
      '    }\n' +
      '    own.add(i);\n' +
      '  }\n' +
      '  return input;\n' +
      '}\n',
  ],
  [
    'loop element of a literal around a parameter',
    'export function f(input: number[]): number[] {\n' +
      '  for (const row of [input]) {\n' +
      '    row.push(1);\n' +
      '  }\n' +
      '  return input;\n' +
      '}\n',
  ],
];

test('inside a loop the rule accepts only state the function itself owns', async () => {
  for (const [kind, source] of LOOP_OWN_STATE_SAMPLES) {
    const found = await ruleIds(source);
    assert.ok(!found.includes(MUTATION), `${kind} must pass without an entry`);
  }
  for (const [kind, source] of LOOP_FOREIGN_STATE_SAMPLES) {
    const found = await ruleIds(source);
    assert.ok(found.includes(MUTATION), `${kind} must be reported without an entry`);
  }
});

test('allows process.exitCode only in a main function outside lib and still requires a mutation exception', async () => {
  const helper = await ruleIds(
    'export function helper(): void { process.exitCode = 1; }',
    'scripts/release/smoke.ts',
  );
  assert.ok(helper.includes('no-restricted-syntax'));
  const main = await ruleIds(
    'export function releaseMain(): void { process.exitCode = 1; }',
    'scripts/release/smoke.ts',
  );
  assert.ok(!main.includes('no-restricted-syntax'));
  assert.ok(main.includes(MUTATION), 'a main function still needs its mutation exception');
});

test('scopes local mutation exceptions to the named function and keeps lib import restrictions', async () => {
  const excepted = [
    'export async function arrowStart(): Promise<number> {',
    '  let x = 1;',
    '  x++;',
    "  await import('./rules.ts');",
    '  return x;',
    '}',
    '',
  ].join('\n');
  const exceptedIds = await ruleIds(excepted, 'lib/lint/syntax/arrows.ts');
  assert.ok(!exceptedIds.includes(MUTATION));
  assert.ok(exceptedIds.includes('no-restricted-syntax'), 'dynamic imports stay forbidden in lib');

  const sibling = 'export function sibling(): number { let x = 1; x++; return x; }\n';
  assert.ok((await ruleIds(sibling, 'lib/lint/syntax/arrows.ts')).includes(MUTATION));

  const nestedSameName =
    'export function outer(): number { function arrowStart(): number { let x = 1; return x; } return arrowStart(); }\n';
  assert.ok((await ruleIds(nestedSameName, 'lib/lint/syntax/arrows.ts')).includes(MUTATION));
});

test('a named function inside an excepted one needs its own entry; an anonymous callback does not', async () => {
  const inside = (body: string): string => `export function arrowStart(): unknown { ${body} }\n`;
  const named = [
    'function child(): number { let i = 0; return i++; } return child();',
    'const child = (): number => { let i = 0; return i++; }; return child();',
    'return { child: (): number => { let i = 0; return i++; } };',
    'return { child(): number { let i = 0; return i++; } };',
  ];
  for (const body of named) {
    const found = (await ruleIds(inside(body), 'lib/lint/syntax/arrows.ts')).filter(
      (id) => id === MUTATION,
    );
    assert.equal(found.length, 2, body);
  }
  const callback = 'return [1].map((n) => { let i = n; i++; return i; });';
  assert.ok(!(await ruleIds(inside(callback), 'lib/lint/syntax/arrows.ts')).includes(MUTATION));
});

test('a method, accessor, expression or block function does not inherit an exception by name', async () => {
  const body = '{ let i = 0; return i++; }';
  const namesakes = [
    `export class Other { arrowStart(): number ${body} }`,
    `export class Other { static arrowStart = (): number => ${body}; }`,
    `export class Other { get arrowStart(): number ${body} }`,
    `export const other = { arrowStart(): number ${body} };`,
    `export const other = { arrowStart: (): number => ${body} };`,
    `export const other = { get arrowStart(): number ${body} };`,
    `export const other = { deep: { arrowStart: (): number => ${body} } };`,
    `export const other = [1].map(function arrowStart(): number ${body});`,
    `if (Date.now() > 0) { const arrowStart = (): number => ${body}; arrowStart(); }`,
  ];
  for (const source of namesakes) {
    const ids = await ruleIds(`${source}\n`, 'lib/lint/syntax/arrows.ts');
    assert.equal(ids.filter((id) => id === MUTATION).length, 2, source);
  }
});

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

test('rejects module-level let and functions longer than the standard limit', async () => {
  const moduleLet = await ruleIds('export let count = 1;\n', 'scripts/release/smoke.ts');
  assert.ok(moduleLet.includes('functional/no-let'));
  const longFn = await ruleIds(longFunction('tally', OVER_LIMIT_LINES), 'scripts/release/smoke.ts');
  assert.ok(longFn.includes('max-lines-per-function'));
});

test('validates local-mutation-exceptions.json entries have valid metadata and no duplicates', () => {
  assert.ok(LOCAL_MUTATION_EXCEPTIONS.length > 0);
  const keys = LOCAL_MUTATION_EXCEPTIONS.map((entry) => `${entry.file}#${entry.owner}`);
  assert.equal(new Set(keys).size, keys.length, 'exception table must not contain duplicates');
  for (const entry of LOCAL_MUTATION_EXCEPTIONS) {
    assert.ok(entry.reason.trim().length > 0, `${entry.file}#${entry.owner} must state a reason`);
    assert.ok(fs.existsSync(entry.file), `excepted file must exist: ${entry.file}`);
    assert.ok(fs.existsSync(entry.test), `protecting test must exist: ${entry.test}`);
  }
});

test('verifies every local-mutation-exceptions.json entry is necessary', async () => {
  const fileCache = new Map<string, string>();
  for (const entry of LOCAL_MUTATION_EXCEPTIONS) {
    const source = fileCache.get(entry.file) ?? fs.readFileSync(entry.file, 'utf8');
    fileCache.set(entry.file, source);
    const remainingOwners = LOCAL_MUTATION_EXCEPTIONS.filter(
      (candidate) => candidate.file === entry.file && candidate.owner !== entry.owner,
    ).map((candidate) => candidate.owner);
    const triggered = await reportsMutationWithoutOwner(entry.file, source, remainingOwners);
    assert.ok(triggered, `stale exception entry: ${entry.file}#${entry.owner}`);
  }
});
