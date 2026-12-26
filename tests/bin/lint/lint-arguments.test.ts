import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseArguments } from '../../../bin/feynman-lint.ts';

test('feynman-lint argument parsing: does not mutate the caller argv and accepts duplicate flags', () => {
  const argv = Object.freeze(['--json', '--strict', '--json', 'diagram.md']);

  assert.deepEqual(parseArguments(argv), {
    kind: 'lint',
    useJson: true,
    useStrict: true,
    useExplain: false,
    input: { kind: 'files', paths: ['diagram.md'] },
  });
  assert.deepEqual(argv, ['--json', '--strict', '--json', 'diagram.md']);
});

test('feynman-lint argument parsing: preserves immediate help and malformed-argument ordering', () => {
  assert.deepEqual(parseArguments(['--help', '--unknown']), { kind: 'help' });

  const unknownBeforeHelp = parseArguments(['--unknown', '--help']);
  assert.equal(unknownBeforeHelp.kind, 'error');
  assert.match(unknownBeforeHelp.message, /^feynman-lint: unknown flag '--unknown'/);

  assert.deepEqual(parseArguments(['one.md', 'two.md', '--help']), { kind: 'help' });
});

test('feynman-lint argument parsing: collects several files in argument order', () => {
  assert.deepEqual(parseArguments(['one.md', '--strict', 'two.md', 'three.md']), {
    kind: 'lint',
    useJson: false,
    useStrict: true,
    useExplain: false,
    input: { kind: 'files', paths: ['one.md', 'two.md', 'three.md'] },
  });
  assert.deepEqual(parseArguments(['--fix', 'one.md', 'two.md']), {
    kind: 'fix',
    filePaths: ['one.md', 'two.md'],
  });
});

test('feynman-lint argument parsing: refuses stdin mixed with files and incompatible fix flags', () => {
  for (const argv of [
    ['diagram.md', '-', '--json'],
    ['-', 'diagram.md'],
    ['--fix', '--json', 'diagram.md'],
    ['--strict', '--fix', 'diagram.md'],
    ['--fix', 'diagram.md', '--explain'],
  ])
    assert.equal(parseArguments(argv).kind, 'error', argv.join(' '));

  assert.deepEqual(parseArguments(['--fix', '-', 'diagram.md']), {
    kind: 'error',
    message: 'feynman-lint: --fix requires a file path (not stdin)\n',
  });
});
