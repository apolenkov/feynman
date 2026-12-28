import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const bytes = 18;

test('staged scan blocks colored findings and Git warnings', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'staged-scan-'));
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const git = (...args: string[]) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });
  const scan = (expected: number, parameters = '') => {
    const result = spawnSync(
      join(root, 'node_modules/.bin/lefthook'),
      ['run', 'pre-commit', '--job', 'secrets', '--no-auto-install'],
      { cwd, env: { ...env, GIT_CONFIG_PARAMETERS: parameters }, encoding: 'utf8' },
    );
    assert.equal(result.status, expected);
    return result.stdout + result.stderr;
  };
  try {
    installHook(cwd);
    git('init', '-q');
    const file = join(cwd, 'example.txt');
    const { text, values } = sample();
    writeFileSync(file, text);
    git('add', '.');
    verifySafe(scan(1), values);
    const marker = ['gh', 'p_', randomBytes(bytes).toString('hex')].join('');
    writeFileSync(file, `sample=${marker}\n`);
    git('add', '.');
    for (const key of ['color.ui', 'color.diff']) {
      git('config', key, 'always');
      const output = scan(1);
      assert.ok(output.includes('leaks found:') && !output.includes(marker));
      git('config', '--unset', key);
    }
    assert.ok(scan(1, "'color.diff=always'").includes('leaks found:'));
    writeFileSync(file, 'public\n');
    git('add', '.');
    scan(0);
    writeFileSync(join(cwd, '.git/info/attributes'), '!neg text\n');
    assert.ok(scan(1).includes('stderr is not empty'));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

const PASSWORD_BYTES = 6;
const BODY_BYTES = 64;
const TOKEN_BYTES = 18;
const sample = () => {
  const password = randomBytes(PASSWORD_BYTES).toString('hex');
  const token = ['gh', 'p_', randomBytes(TOKEN_BYTES).toString('hex')].join('');
  const body = randomBytes(BODY_BYTES).toString('base64');
  const label = ['PRIVATE', 'KEY'].join(' ');
  const text = [
    `curl -u "user:${password}" -H "Authorization: Bearer ${token}"`,
    `login ${password} -----BEGIN ${label}-----`,
    body,
    `-----END ${label}-----`,
  ].join('\n');
  return { text, values: [password, token, body] };
};
function verifySafe(output: string, values: readonly string[]): void {
  for (const value of values) assert.ok(!output.includes(value), 'unexpected adjacent value');
  assert.ok(!/\b(?:Finding|Match|Secret):/u.test(output), 'unexpected context');
  assert.ok(output.includes('RuleID') && output.includes('private-key'));
  assert.ok(/Line:\s*1\b/u.test(output));
}

function installHook(cwd: string): void {
  mkdirSync(join(cwd, 'scripts/checks'), { recursive: true });
  for (const file of ['lefthook.yml', 'scripts/checks/scan-secrets.ts'])
    copyFileSync(join(root, file), join(cwd, file));
}

// Exercise the actual CLI boundary, including env's exit code when PATH is empty.
const failures = [
  ['not installed', '', /Gitleaks is not installed.*CONTRIBUTING\.md/u],
  ['broken config', 'config', /Gitleaks failed.*exit [1-9]\d{0,2}.*CONTRIBUTING\.md/u],
  ['signal', 'kill -TERM $$', /SIGTERM.*CONTRIBUTING\.md/u],
  ['empty findings', "echo '[]'; exit 126", /exit 126.*CONTRIBUTING\.md/u],
  ['invalid JSON', 'echo invalid', /Invalid Gitleaks report.*exit 0.*CONTRIBUTING\.md/u],
  ['non-array', "echo '{}'", /Invalid Gitleaks report.*exit 0.*CONTRIBUTING\.md/u],
  [
    'large report',
    `printf '[{"RuleID":"sample","StartLine":7,"Match":"%1100000s"}]' x; exit 1`,
    /RuleID: "sample" Line: 7/u,
  ],
  ['buffer overflow', "printf '%67108865s' x", /Gitleaks report is too large.*64 MiB/u],
] as const;

const executableMode = 0o755;
function failureOutput(cwd: string, command: string): string {
  const config = command === 'config';
  if (config) writeFileSync(join(cwd, '.gitleaks.toml'), 'rules = [raw-diagnostic');
  else if (command !== '')
    writeFileSync(join(cwd, 'gitleaks'), `#!/bin/sh\necho raw-diagnostic >&2\n${command}\n`, {
      mode: executableMode,
    });
  const args = config
    ? ['stdin', '--config', '.gitleaks.toml']
    : ['git', '--pre-commit', '--staged'];
  const result = spawnSync(
    process.execPath,
    [join(root, 'scripts/checks/scan-secrets.ts'), 'staged', ...args],
    {
      cwd,
      encoding: 'utf8',
      input: '',
      env: config ? process.env : { ...process.env, PATH: cwd },
    },
  );
  assert.equal(result.signal, null);
  assert.ok(result.status !== null && result.status !== 0, 'scan must reject the commit');
  return result.stdout + result.stderr;
}
for (const [name, command, reason] of failures) {
  test(`scan explains ${name}`, () => {
    const cwd = mkdtempSync(join(tmpdir(), 'scan-failure-'));
    try {
      const output = failureOutput(cwd, command);
      assert.ok(!output.includes('raw-diagnostic'));
      assert.ok(
        !output.includes('.gitleaks.toml'),
        'advice must not name an absent repository file',
      );
      assert.ok(reason.test(output), 'missing safe failure reason');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
}
