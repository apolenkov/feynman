import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { makeTempDir, REPO_ROOT } from '../helpers/test-utils.ts';

const HOOK = path.join(REPO_ROOT, 'hooks', 'feynman-session-start.ts');
const LIMIT = 16_777_216;

test('oversized valid hook input is rejected before state can be created', (t) => {
  const home = makeTempDir('feynman-stdin-limit-');
  t.after(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });
  const result = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ session_id: 'a'.repeat(LIMIT) }),
    encoding: 'utf8',
    env: { ...process.env, HOME: home, FEYNMAN_HOME: home },
  });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /stdin.*limit/iu);
  assert.equal(result.stdout, '');
  assert.equal(fs.existsSync(path.join(home, '.feynman')), false);
});
