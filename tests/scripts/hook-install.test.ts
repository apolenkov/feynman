import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';

import { packageManifest } from '../../scripts/release/build-package.ts';
import { assertRecord, assertString } from '../helpers/assertions.ts';
import { makeTempDir, readRepoJson } from '../helpers/test-utils.ts';

function runPrepare(t: TestContext, exit: number) {
  const root = makeTempDir('feynman-prepare-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const { scripts } = readRepoJson('package.json');
  assertRecord(scripts);
  assertString(scripts.prepare);
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ scripts: { prepare: scripts.prepare } }),
  );
  const bin = path.join(root, 'node_modules', '.bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(
    path.join(bin, 'lefthook'),
    `#!/bin/sh\nprintf '%s\\n' 'hook install result' >&2\nexit ${String(exit)}\n`,
    { mode: 0o700 },
  );
  return spawnSync('npm', ['run', 'prepare'], { cwd: root, encoding: 'utf8' });
}

test('prepare exposes hook installation failure instead of silently allowing a hookless checkout', (t) => {
  const result = runPrepare(t, 7);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /hook install result/u);
});

test('prepare succeeds when Lefthook installation succeeds', (t) => {
  const result = runPrepare(t, 0);
  assert.equal(result.status, 0);
  assert.match(result.stderr, /hook install result/u);
});

test('the packed manifest omits only the checkout hook installer', () => {
  const { scripts } = readRepoJson('package.json');
  assertRecord(scripts);
  const { prepare, ...otherScripts } = scripts;
  assert.equal(prepare, 'lefthook install');
  const manifest = packageManifest(path.resolve(import.meta.dirname, '../..'));
  assert.deepEqual(manifest.scripts, otherScripts);
});
