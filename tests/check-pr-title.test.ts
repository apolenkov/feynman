import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { titleProblems } from '../scripts/pr-title-rules.ts';

const script = path.resolve(import.meta.dirname, '../scripts/check-pr-title.ts');

function run(title: string): number | null {
  return spawnSync(process.execPath, [script], { env: { ...process.env, PR_TITLE: title } }).status;
}

test('ordinary titles pass, including brackets inside the subject', () => {
  for (const title of [
    'fix(lint): line up fan corners next to output arrows',
    'fix(release-smoke): verify tarball contains all package.json files[] entries',
    'chore(compat): tsconfig types=[node] + coverage threshold',
    'chore(changelog): add [Unreleased] section',
    'docs(review): name the CODEOWNERS owner of the review rules',
    'build(deps): bump actions/checkout from 6 to 7',
  ]) {
    assert.deepEqual(titleProblems(title), [], title);
  }
});

test('a leading tag and a tracker number are rejected', () => {
  assert.equal(titleProblems('[draft-note] docs(readme): describe the build').length, 1);
  assert.equal(titleProblems('chore: apply TASK-1 repository hygiene').length, 1);
});

test('the command reports the result through its exit code', () => {
  assert.equal(run('fix(lint): keep arrows whole'), 0);
  assert.equal(run('fix: close TASK-12'), 1);
  assert.equal(run(''), 2);
});
