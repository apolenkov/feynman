import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseAsciiFixture } from '../../evals/runner/comparison/call-plan.ts';
import {
  checkUnseenChecksum,
  renderUnseenFixture,
} from '../../evals/runner/comparison/check-unseen-checksum.ts';
import { readAsciiFixture } from '../../evals/runner/comparison/fixtures.ts';
import { parseUnseenFixture } from '../../evals/runner/comparison/plan.ts';

test('primary unseen tasks reproduce their checksum and author brief', () => {
  const read = (name: string) =>
    readFileSync(new URL(`../../evals/${name}`, import.meta.url), 'utf8');
  const filename = 'unseen-tasks.json';
  const fixture = renderUnseenFixture();
  const digest = createHash('sha256').update(fixture).digest('hex');
  assert.equal(read(`${filename}.sha256`), `${digest}  ${filename}\n`);
  assert.equal(checkUnseenChecksum(), true);
  const tasks = parseUnseenFixture(fixture);
  const fullSourcePrompt = parseAsciiFixture(
    readAsciiFixture(fileURLToPath(new URL('../..', import.meta.url))),
  )[0]?.prompt;
  assert.equal(tasks.filter((task) => task.prompt === fullSourcePrompt).length, 6);
  assert.equal(tasks.filter((task) => task.maxColumns === 60).length, 2);
  for (const task of tasks) {
    const words = task.source.trim().split(/\s+/u).length;
    assert.ok(words >= 120 && words <= 300, task.id);
    assert.ok(task.facts.length >= 8 && task.facts.length <= 20, task.id);
    assert.ok([60, 80].includes(task.maxColumns), task.id);
    const isQuestion = task.prompt !== fullSourcePrompt;
    if (isQuestion) assert.equal(task.questions[0]?.question, task.prompt, task.id);
    const hiddenCount = task.questions.length - Number(isQuestion);
    assert.ok(hiddenCount === 2 || hiddenCount === 3, task.id);
  }
});
