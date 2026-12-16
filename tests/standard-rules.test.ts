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
  it('rejects a Cyrillic comment without an exception and accepts English text on lib and test paths', async () => {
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

  it('rejects empty, unquoted or reasonless allow-cyrillic markers on lib and test paths', async () => {
    const badMarkers = [
      '// "← готов" allow-cyrillic:',
      '// "← готов" allow-cyrillic: x',
      '// "← готов" allow-cyrillic: "← готов"',
      '// "← готов" allow-cyrillic: "← готов" --',
      '// "← готов" allow-cyrillic: "" -- reason',
      '// "← готов" allow-cyrillic: -- reason',
    ];
    for (const filePath of COMMENT_PATHS) {
      for (const line of badMarkers) {
        const errors = await ruleErrors(
          COMMENT_RULE,
          `${line}\nexport const sample = 1;\n`,
          filePath,
        );
        assert.ok(
          errors.length > 0 && errors.every((message) => message.severity === 2),
          `${line} must fail on ${filePath}`,
        );
      }
    }
  });

  it('accepts quoted Cyrillic text with an explicit quote and reason', async () => {
    const source =
      '// A marker: "← готов" allow-cyrillic: "← готов" -- quoted Russian status text.\nexport const sample = 1;\n';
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
