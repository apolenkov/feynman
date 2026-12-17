import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import { fixtureParts, renderFixture } from '../scripts/eval-fixtures.ts';

const roots: string[] = [];
after(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

function root(files: Readonly<Record<string, string>>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-eval-parts-'));
  roots.push(dir);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

describe('evaluation task parts', () => {
  it('renders the parts in file-name order as one versioned task set', () => {
    const dir = root({
      'evals/set/T03-T04.json': '[{"id":"T03"},{"id":"T04"}]',
      'evals/set/T01-T02.json': '[{"id":"T01"},{"id":"T02"}]',
      'evals/set/notes.md': 'ignored',
    });
    assert.deepEqual(fixtureParts(dir, 'evals/set'), [
      'evals/set/T01-T02.json',
      'evals/set/T03-T04.json',
    ]);
    const text = renderFixture(dir, 'evals/set');
    assert.equal(
      text,
      JSON.stringify(
        { version: 1, tasks: [{ id: 'T01' }, { id: 'T02' }, { id: 'T03' }, { id: 'T04' }] },
        null,
        2,
      ) + '\n',
    );
  });

  it('rejects a missing directory, an empty one and a part that is not an array', () => {
    const dir = root({ 'evals/empty/notes.md': 'none', 'evals/bad/T01.json': '{"id":"T01"}' });
    assert.throws(() => renderFixture(dir, 'evals/missing'), /Missing evaluation task parts/);
    assert.throws(() => renderFixture(dir, 'evals/empty'), /No evaluation task parts/);
    assert.throws(() => renderFixture(dir, 'evals/bad'), /Expected an array of tasks/);
  });
});
