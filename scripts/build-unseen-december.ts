import { readFileSync, writeFileSync } from 'node:fs';

export function renderUnseenFixture(): string {
  const tasks = ['U01-U04', 'U05-U08', 'U09-U12'].flatMap((part) => {
    const rows: unknown = JSON.parse(
      readFileSync(new URL(`../evals/unseen-2026-12/${part}.json`, import.meta.url), 'utf8'),
    );
    if (!Array.isArray(rows)) throw new Error(`Expected an array in ${part}.json`);
    return rows as unknown[];
  });
  return JSON.stringify({ version: 1, tasks }, null, 2) + '\n';
}

if (import.meta.main) {
  writeFileSync(new URL('../evals/unseen-2026-12.json', import.meta.url), renderUnseenFixture());
}
