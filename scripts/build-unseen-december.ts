import { hash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { readUnseenFixture } from './eval-fixtures.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHECKSUM = new URL('../evals/unseen-tasks.json.sha256', import.meta.url);

export function renderUnseenFixture(): string {
  return readUnseenFixture(ROOT);
}

/** Compares the rendered December task set with the frozen checksum line. */
export function checkUnseenChecksum(): boolean {
  const digest = hash('sha256', renderUnseenFixture());
  return readFileSync(CHECKSUM, 'utf8') === `${digest}  unseen-tasks.json\n`;
}

function main(): void {
  if (!checkUnseenChecksum()) {
    throw new Error('unseen-tasks.json: FAILED, rendered bytes differ from the frozen checksum');
  }
  console.log('unseen-tasks.json: OK');
}

if (import.meta.main) main();
