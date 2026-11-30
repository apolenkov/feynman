import { describe, it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runDocsCheck } from '../scripts/check-docs.ts';

const readmePath = path.resolve(import.meta.dirname, '..', 'README.md');
const readme = fs.readFileSync(readmePath, 'utf8');

function runWithReadme(t: TestContext, input: string) {
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file: fs.PathOrFileDescriptor, ...args: unknown[]): unknown =>
    file === readmePath && args[0] === 'utf8' ? input : Reflect.apply(read, fs, [file, ...args]),
  );
  const stdout: string[] = [];
  const stderr: string[] = [];
  const status = runDocsCheck(undefined, {
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
  });
  return { status, stdout, stderr };
}

describe('docs native install gate', { concurrency: false }, () => {
  it('passes the current README through the docs-check boundary', (t) => {
    const current = runWithReadme(t, readme);
    assert.equal(current.status, 0);
    assert.match(current.stdout[0] ?? '', /^docs lint OK \(\d+ files\)\n$/);
    assert.deepEqual(current.stderr, []);
  });

  it('fails clearly when both native installation sections disappear', (t) => {
    const withoutNativeSections = readme
      .replace(/^## Install\n[\s\S]*?(?=^!\[feynman lint)/m, '')
      .replace(
        /^### Native Codex plugin via the in-app installer\n[\s\S]*?(?=^### skills\.sh)/m,
        '',
      );

    assert.deepEqual(runWithReadme(t, withoutNativeSections), {
      status: 1,
      stdout: [],
      stderr: [
        'docs lint failed: README is missing native Codex install instructions (marketplace command, plugin install command, new-session step)\n',
      ],
    });
  });

  it('requires the completion step alongside the native install commands', (t) => {
    const withoutCompletion = readme.replace('Start a new Codex session to use the skill. ', '');

    assert.match(withoutCompletion, /codex plugin marketplace add apolenkov\/feynman --ref main/);
    assert.match(withoutCompletion, /codex plugin add feynman@feynman/);
    assert.deepEqual(runWithReadme(t, withoutCompletion), {
      status: 1,
      stdout: [],
      stderr: [
        'docs lint failed: README is missing native Codex install instructions (new-session step)\n',
      ],
    });
  });
});
