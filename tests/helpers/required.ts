import assert from 'node:assert/strict';

export function required<T>(values: readonly T[]): T {
  const value = values[0];
  assert.ok(value !== undefined, 'expected at least one value');
  return value;
}
