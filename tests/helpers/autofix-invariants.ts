// tests/helpers/autofix-invariants.ts — shared checks that autofix leaves a sound
// document behind: every word survives, no lint rule gains an issue, and a second
// pass over the fixed text changes nothing.

import assert from 'node:assert/strict';

import { autofix, type AutofixOptions } from '../../lib/lint/autofix.ts';
import { lint } from '../../lib/lint/index.ts';

/** A word starts with a letter or a digit; padding, dots and box glyphs never count. */
export function wordTokens(text: string): readonly string[] {
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}_-]*|[\p{L}\p{N}]/gu) ?? []).toSorted();
}

/** Issue counts per rule and severity; a repair may only lower the count of a pair. */
export function issueCounts(text: string): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const entry of lint(text).issues) {
    const key = `${entry.rule}/${entry.severity}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function pairsThatGrew(before: string, after: string): string[] {
  const previous = issueCounts(before);
  const grown: string[] = [];
  for (const [key, count] of issueCounts(after)) {
    const was = previous.get(key) ?? 0;
    if (count > was) grown.push(`${key}: ${String(was)} -> ${String(count)}`);
  }
  return grown;
}

/** The damage contract every repair must satisfy: words, issues, idempotency. */
export function assertRepairsNoDamage(
  before: string,
  after: string,
  options: AutofixOptions,
): void {
  assert.deepEqual(wordTokens(after), wordTokens(before), 'autofix must keep every word');
  assert.deepEqual(pairsThatGrew(before, after), [], 'autofix must not raise new issues');
  assert.equal(autofix(after, options), after, 'a second autofix pass must be a no-op');
}
