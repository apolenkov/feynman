import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { autofix } from '../../../../lib/lint/autofix.ts';

const fixtures = new URL('../../../fixtures/golden/', import.meta.url);

const input = readFileSync(new URL('mixed-input.txt', fixtures), 'utf8');

for (const [name, options] of [
  ['default', {}],
  ['converted', { processFenced: true, convertL11: true, convertL15: true }],
] as const) {
  test(`mixed-frame autofix bytes: ${name} output is byte-exact and stable on a second pass`, () => {
    const expected = readFileSync(new URL(`${name}.txt`, fixtures));
    const frozenOptions = Object.freeze(options);
    const fixed = autofix(input, frozenOptions);
    assert.deepEqual(Buffer.from(fixed), expected);
    assert.equal(autofix(fixed, frozenOptions), fixed);
  });
}
