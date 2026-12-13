import fs from 'node:fs';
import path from 'node:path';

/**
 * Evaluation task sets are stored as ordered parts: each `*.json` file under
 * the directory holds a JSON array of tasks, and file names sort in task order.
 * Readers receive the whole set rendered as `{ "version": 1, "tasks": [...] }`.
 */
export const ASCII_FIXTURE_DIR = 'evals/ascii-transformation';
export const UNSEEN_FIXTURE_DIR = 'evals/unseen-tasks';

export function fixtureParts(root: string, dir: string): readonly string[] {
  const absolute = path.join(root, dir);
  if (!fs.existsSync(absolute)) throw new Error(`Missing evaluation task parts: ${dir}`);
  const names = fs
    .readdirSync(absolute)
    .filter((name) => name.endsWith('.json'))
    .toSorted();
  if (names.length === 0) throw new Error(`No evaluation task parts in ${dir}`);
  return names.map((name) => `${dir}/${name}`);
}

export function renderFixture(root: string, dir: string): string {
  const tasks = fixtureParts(root, dir).flatMap((part) => {
    const rows: unknown = JSON.parse(fs.readFileSync(path.join(root, part), 'utf8'));
    if (!Array.isArray(rows)) throw new Error(`Expected an array of tasks in ${part}`);
    return rows as unknown[];
  });
  return JSON.stringify({ version: 1, tasks }, null, 2) + '\n';
}

export function readAsciiFixture(root: string): string {
  return renderFixture(root, ASCII_FIXTURE_DIR);
}

export function readUnseenFixture(root: string): string {
  return renderFixture(root, UNSEEN_FIXTURE_DIR);
}
