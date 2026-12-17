// Behavioral probes for comment-language, security, Markdown and spelling gates.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { ESLint, type Linter } from 'eslint';

const ROOT = path.resolve(import.meta.dirname, '..');
const TEST_SAMPLE_PATH = 'tests/standard-rules.test.ts';
const LIB_SAMPLE_PATH = 'lib/lint/rules.ts';
const eslint = new ESLint();
const MARKDOWNLINT = path.join(ROOT, 'node_modules/markdownlint-cli2/markdownlint-cli2-bin.mjs');
const MARKDOWNLINT_CONFIG = path.join(ROOT, '.markdownlint-cli2.jsonc');
const CSPELL = path.join(ROOT, 'node_modules/cspell/bin.mjs');
const CSPELL_CONFIG = path.join(ROOT, 'cspell.json');
const CSPELL_WORDS = path.join(ROOT, 'cspell-words.txt');
const MAX_WORDS = 150;
const COMMENT_RULE = 'sonarjs/comment-regex';

async function lintSource(
  source: string,
  filePath = LIB_SAMPLE_PATH,
): Promise<readonly Linter.LintMessage[]> {
  const [result] = await eslint.lintText(source, { filePath });
  assert.ok(result, 'lintText returns one result');
  return result.messages;
}

async function ruleErrors(
  ruleId: string,
  source: string,
  filePath = LIB_SAMPLE_PATH,
): Promise<readonly Linter.LintMessage[]> {
  return (await lintSource(source, filePath)).filter((message) => message.ruleId === ruleId);
}

const COMMENT_PATHS = [LIB_SAMPLE_PATH, TEST_SAMPLE_PATH] as const;

describe('comment language rule', () => {
  it('rejects a Cyrillic comment and accepts English text on lib and test paths', async () => {
    for (const filePath of COMMENT_PATHS) {
      const bad = await ruleErrors(
        COMMENT_RULE,
        '// Проверка на русском языке.\nexport const sample = 1;\n',
        filePath,
      );
      assert.ok(bad.length > 0 && bad.every((message) => message.severity === 2), filePath);
      const good = await ruleErrors(
        COMMENT_RULE,
        '// English comment.\nexport const sample = 1;\n',
        filePath,
      );
      assert.deepEqual(good, [], filePath);
    }
  });

  it('rejects Cyrillic in every comment form, with or without an exception marker', async () => {
    const badComments = [
      '// extra текст',
      '/* extra текст */',
      '// extra текст allow-cyrillic: "ASCII" -- ok',
    ];
    for (const filePath of COMMENT_PATHS) {
      for (const comment of badComments) {
        const source = `${comment}\nexport const sample = 1;\n`;
        const errors = await ruleErrors(COMMENT_RULE, source, filePath);
        assert.ok(errors.length > 0, `${comment} must fail on ${filePath}`);
      }
    }
  });

  it('accepts Russian text in strings and regular expressions', async () => {
    const source = "export const label = 'готов';\nexport const pattern = /готов/u;\n";
    for (const filePath of COMMENT_PATHS) {
      assert.deepEqual(await ruleErrors(COMMENT_RULE, source, filePath), [], filePath);
    }
  });
});

describe('security rules', () => {
  const cases = [
    {
      ruleId: 'security/detect-bidi-characters',
      bad: "export const label = 'left \u202e right';\n",
      good: "export const label = 'left right';\n",
    },
    {
      ruleId: 'security/detect-eval-with-expression',
      bad: 'export function run(input: string): unknown { return eval(input); }\n',
      good: "export const parsed: unknown = JSON.parse('{}');\n",
    },
    {
      ruleId: 'security/detect-pseudoRandomBytes',
      bad: "import * as crypto from 'node:crypto';\nexport const token = crypto.pseudoRandomBytes(16);\n",
      good: "import * as crypto from 'node:crypto';\nexport const token = crypto.randomBytes(16);\n",
    },
    {
      ruleId: 'security/detect-child-process',
      bad: "import { exec } from 'node:child_process';\nexport function run(command: string): void { exec(command); }\n",
      good: "import { exec } from 'node:child_process';\nexport function run(): void { void exec('echo ok'); }\n",
    },
  ] as const;

  it('rejects every unsafe example as an error on lib and test paths', async () => {
    for (const { ruleId, bad } of cases) {
      for (const filePath of [LIB_SAMPLE_PATH, TEST_SAMPLE_PATH]) {
        const errors = await ruleErrors(ruleId, bad, filePath);
        assert.ok(errors.length > 0, `${ruleId} does not report: ${bad} on ${filePath}`);
        assert.ok(
          errors.every((message) => message.severity === 2),
          `${ruleId} must report an error: ${bad} on ${filePath}`,
        );
      }
    }
  });

  it('accepts every safe example without lint messages or target errors', async () => {
    for (const { ruleId, good } of cases) {
      assert.deepEqual(
        await lintSource(good, TEST_SAMPLE_PATH),
        [],
        `${ruleId} rejects safe code: ${good}`,
      );
      assert.deepEqual(
        await ruleErrors(ruleId, good, LIB_SAMPLE_PATH),
        [],
        `${ruleId} rejects safe code in lib: ${good}`,
      );
    }
  });
});

describe('additional strict lint rules', () => {
  const sample = 'tests/standard-rules.test.ts';
  const cases = [
    ['eqeqeq', 'export function same(a: number, b: number): boolean { return a == b; }'],
    [
      'no-labels',
      'export function labeled(): void { outer: for (const value of [1]) { if (value > 0) break outer; } }',
    ],
    ['no-warning-comments', '// prettier-ignore\nexport const value = 1;'],
    [
      'sonarjs/no-ignored-return',
      "export function ignored(text: string): void { text.split(','); }",
    ],
    ['sonarjs/anchor-precedence', 'export const pattern = /(a)|(b)|c$/;'],
    ['sonarjs/duplicates-in-character-class', 'export const pattern = /[aa]/;'],
    [
      'sonarjs/stateful-regex',
      'export function loop(input: string): boolean { while (/a/g.exec(input)) return true; return false; }',
    ],
    [
      'sonarjs/no-inverted-boolean-check',
      'export function negate(value: boolean): boolean { return !(value === true); }',
    ],
    ['@typescript-eslint/ban-ts-comment', '// @ts-ignore\nexport const value = 1;'],
    [
      '@typescript-eslint/consistent-type-imports',
      "import { Issue } from './lint-diagnostics.ts';\nexport const found: Issue | null = null;",
    ],
    ['@typescript-eslint/explicit-module-boundary-types', 'export function value() { return 1; }'],
    ['@typescript-eslint/naming-convention', 'export type bad_name = string;'],
    ['id-match', 'export const привет = 1;'],
    [
      'simple-import-sort/imports',
      "import path from 'node:path';\nimport fs from 'node:fs';\nexport const entries = [fs, path];",
    ],
    [
      'simple-import-sort/exports',
      "export { b } from './width.ts';\nexport { gap } from './arrows.ts';",
    ],
    [
      'no-empty',
      "export function empty(): void { try { throw new Error('x'); } catch (error) {} }",
    ],
    [
      'preserve-caught-error',
      "export function cause(): never { try { throw new Error('inner'); } catch (error) { throw new Error('outer'); } }",
    ],
    ['no-control-regex', 'export const pattern = /\\x1b/;'],
    ['no-misleading-character-class', 'export const pattern = /[a\\u0301]/u;'],
    [
      'no-unsafe-finally',
      "export function fin(): never { try { throw new Error('x'); } finally { throw new Error('y'); } }",
    ],
    ['no-useless-escape', 'export const pattern = /a\\-/;'],
    ['no-regex-spaces', 'export const pattern = /a  b/;'],
    [
      'sonarjs/assertions-in-tests',
      "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('no assertions', () => { (void 0); });",
    ],
    [
      'sonarjs/no-exclusive-tests',
      "import assert from 'node:assert/strict';\nimport { it } from 'node:test';\nit.only('focused', () => { assert.ok(true); });",
    ],
    [
      'sonarjs/no-skipped-tests',
      "import assert from 'node:assert/strict';\nimport test from 'node:test';\ntest('skipped', { skip: true }, () => { assert.strictEqual(1, 1); });",
    ],
    [
      'sonarjs/no-duplicate-test-title',
      "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('same', () => { assert.ok(true); });\ntest('same', () => { assert.ok(true); });",
    ],
    [
      'sonarjs/no-empty-test-title',
      "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('', () => { assert.ok(true); });",
    ],
    [
      'sonarjs/no-trivial-assertions',
      "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('trivial', () => { assert.ok(true, 'message'); });",
    ],
    [
      'sonarjs/inverted-assertion-arguments',
      "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('inverted', () => { const expected = 'a'; assert.strictEqual('a', expected); });",
    ],
    [
      'sonarjs/no-incomplete-assertions',
      "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('incomplete', () => { assert.equal; });",
    ],
    [
      'sonarjs/assertions-in-test-cases',
      "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nassert.ok(true);\ntest('outside', () => { assert.ok(true); });",
    ],
    [
      'sonarjs/async-test-assertions',
      "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('async', () => { assert.rejects(Promise.reject(new Error('x'))); });",
    ],
    [
      'sonarjs/no-incompatible-assertion-types',
      "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('types', () => { assert.strictEqual(1, '1'); });",
    ],
    [
      'sonarjs/hooks-before-test-cases',
      "import assert from 'node:assert/strict';\nimport { before, describe, test } from 'node:test';\ndescribe('suite', () => { test('case', () => { assert.ok(true); }); before(() => { assert.ok(true); }); });",
    ],
  ] as const;

  it('rejects a bad example for every added lint rule', async () => {
    for (const [ruleId, source] of cases) {
      const errors = await ruleErrors(ruleId, source, sample);
      assert.ok(errors.length > 0, `${ruleId} does not report its bad example`);
      assert.ok(
        errors.every((message) => message.severity === 2),
        `${ruleId} must be an error`,
      );
    }
  });
});

describe('markdownlint gate', () => {
  it('rejects a skipped heading level and accepts valid Markdown', (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-markdownlint-'));
    t.after(() => {
      fs.rmSync(directory, { recursive: true, force: true });
    });
    const badPath = path.join(directory, 'bad.md');
    const goodPath = path.join(directory, 'good.md');
    fs.writeFileSync(badPath, '# Title\n\n### Skipped level\n');
    fs.writeFileSync(goodPath, '# Title\n\n## Next level\n');
    const run = (file: string): SpawnSyncReturns<string> =>
      spawnSync(process.execPath, [MARKDOWNLINT, '--config', MARKDOWNLINT_CONFIG, file], {
        cwd: directory,
        encoding: 'utf8',
      });
    const bad = run(badPath);
    assert.notEqual(bad.status, 0, bad.stdout + bad.stderr);
    assert.match(bad.stdout + bad.stderr, /MD001/);
    const good = run(goodPath);
    assert.equal(good.status, 0, good.stdout + good.stderr);
  });
});

describe('spelling gate', () => {
  function spell(directory: string, file: string): SpawnSyncReturns<string> {
    return spawnSync(
      process.execPath,
      [CSPELL, '--config', CSPELL_CONFIG, '--no-progress', '--no-summary', file],
      { cwd: directory, encoding: 'utf8' },
    );
  }

  it('rejects a misspelled comment and identifier but accepts a Russian string', (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-spell-'));
    t.after(() => {
      fs.rmSync(directory, { recursive: true, force: true });
    });
    fs.writeFileSync(
      path.join(directory, 'bad.ts'),
      [
        '// The value is teh one.',
        'export const recieveMessage = "Русская строка интерфейса";',
      ].join('\n'),
    );
    const bad = spell(directory, 'bad.ts');
    assert.notEqual(bad.status, 0, bad.stdout + bad.stderr);
    assert.ok(bad.stdout.includes('recieve'), bad.stdout);
    assert.ok(bad.stdout.includes('teh'), bad.stdout);
    fs.writeFileSync(
      path.join(directory, 'good.ts'),
      [
        '// The message goes to the user.',
        'export const receiveMessage = "Русская строка интерфейса";',
      ].join('\n'),
    );
    const good = spell(directory, 'good.ts');
    assert.equal(good.status, 0, good.stdout + good.stderr);
  });

  it('keeps the project dictionary sorted, unique, sized and used by code', () => {
    const words = fs.readFileSync(CSPELL_WORDS, 'utf8').trimEnd().split('\n');
    assert.deepEqual(words, words.toSorted());
    assert.equal(new Set(words).size, words.length);
    assert.ok(words.length > 0 && words.length <= MAX_WORDS);
    const files = execFileSync('git', ['ls-files', '*.ts'], {
      cwd: ROOT,
      encoding: 'utf8',
    })
      .trim()
      .split('\n');
    const code = files
      .map((file) => fs.readFileSync(path.join(ROOT, file), 'utf8'))
      .join('\n')
      .toLowerCase();
    assert.deepEqual(
      words.filter((word) => !code.includes(word)),
      [],
      'every dictionary word must occur in code',
    );
  });
});
