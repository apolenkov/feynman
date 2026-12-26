import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';

import { assertTestSummary, runTestGate } from '../../scripts/checks/test-results.ts';
import { assertRecord, assertString } from '../helpers/assertions.ts';
import { makeTempDir, readRepoJson, REPO_ROOT } from '../helpers/test-utils.ts';

const CHECKER = 'scripts/checks/test-results.ts';
const PASS = 'test("%s", () => assert.ok(true));';

function runNativeFixture(t: TestContext, rows: readonly string[]) {
  const root = makeTempDir('feynman-test-result-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const { scripts } = readRepoJson('package.json');
  assertRecord(scripts);
  assertString(scripts['test:native']);
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ type: 'module', scripts: { 'test:native': scripts['test:native'] } }),
  );
  fs.mkdirSync(path.join(root, 'tests'));
  fs.writeFileSync(
    path.join(root, 'tests', 'probe.check.ts'),
    ['import { test } from "node:test";', 'import assert from "node:assert/strict";', ...rows].join(
      '\n',
    ),
  );
  if (fs.existsSync(path.join(REPO_ROOT, CHECKER))) {
    fs.mkdirSync(path.dirname(path.join(root, CHECKER)), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, CHECKER), path.join(root, CHECKER));
  }
  return spawnSync('npm', ['run', 'test:native'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NODE_TEST_CONTEXT: undefined },
  });
}

test('the package test lane fails on a skipped or todo result instead of silently passing', (t) => {
  for (const option of ['skip', 'todo']) {
    const result = runNativeFixture(t, [
      PASS.replace('%s', 'one'),
      PASS.replace('%s', 'two'),
      `test("three", { ${option}: true }, () => assert.ok(true));`,
    ]);
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, /test gate/u);
  }
});

test('a runtime skip fails even when three other native checks pass', (t) => {
  const result = runNativeFixture(t, [
    ...['one', 'two', 'three'].map((name) => PASS.replace('%s', name)),
    'test("offline", (t) => { const online = () => false; if (!online()) t.skip("offline"); });',
  ]);
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /observed 4\/3\/0\/0\/1\/0/u);
});

test('the package test lane refuses a smaller count and accepts its complete count', (t) => {
  const passing = ['one', 'two', 'three'].map((name) => PASS.replace('%s', name));
  assert.notEqual(runNativeFixture(t, passing.slice(0, 2)).status, 0);
  const result = runNativeFixture(t, passing);
  assert.equal(result.status, 0, result.stderr);
});

test('machine-readable totals refuse cancellation, a missing summary or inconsistent pass count', () => {
  const valid =
    '# tests 3\n# suites 0\n# pass 3\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 1.25\n';
  assert.doesNotThrow(() => {
    assertTestSummary(valid, 3);
    assertTestSummary(
      valid + '# start of coverage report\n# sample coverage\n# end of coverage report\n',
      3,
    );
  });
  for (const invalid of [
    valid.replace('# cancelled 0', '# cancelled 1'),
    valid.replace('# pass 3', '# pass 2'),
    valid.replace('# fail 0', '# fail 1'),
    '',
  ]) {
    assert.throws(() => {
      assertTestSummary(invalid, 3);
    });
  }
});

test('the wrapper observes the actual Node test runner and preserves its coverage reporter', (t) => {
  const root = makeTempDir('feynman-test-coverage-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const probe = path.join(root, 'probe.test.ts');
  const lcov = path.join(root, 'lcov.info');
  fs.writeFileSync(probe, 'import { test } from "node:test";\ntest("probe", () => {});');
  assert.equal(
    runTestGate(
      [
        '--experimental-test-coverage',
        '--test-reporter=lcov',
        `--test-reporter-destination=${lcov}`,
        '--test',
        probe,
      ],
      1,
      root,
    ),
    0,
  );
  assert.ok(fs.existsSync(lcov));
});
