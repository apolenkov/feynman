import assert from 'node:assert/strict';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { measureSource, validateSizePolicy, type SizeCandidate } from './helpers/size-policy.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = 'lib/sample.ts';
const measure = (source: string) => measureSource(file, source);
const body = (lines = 52) => `{\n${'work();\n'.repeat(lines - 2)}}`;

function registry(candidates: readonly SizeCandidate[]) {
  return {
    exceptions: candidates.map((candidate) => ({
      ...candidate,
      owner: 'lint core',
      reason: 'Exercise the reviewed declaration.',
      test: 'tests/size-policy-identity.test.ts',
    })),
  };
}

async function rejectsMove(before: string, after: string, from: string, to: string) {
  const original = await measure(before);
  const moved = await measure(after);
  assert.deepEqual(
    original.map((c) => [c.symbol, c.lines]),
    [[from, 52]],
  );
  assert.deepEqual(
    moved.map((c) => [c.symbol, c.lines]),
    [[to, 52]],
  );
  const issues = validateSizePolicy(moved, registry(original), root);
  assert.equal(issues.length, 2);
  assert.match(issues.join('\n'), /stale size exception/);
  assert.match(issues.join('\n'), /unexpected size violation/);
}

it('rejects moving a reviewed method between classes', async () => {
  const classes = (a: number, b: number) =>
    `class A { run() ${body(a)} }\nclass B { run() ${body(b)} }`;
  await rejectsMove(classes(52, 50), classes(50, 52), 'A.run', 'B.run');
});

it('rejects moving a reviewed callback between literal event names', async () => {
  const handlers = (a: number, b: number) =>
    `bus.on('open', () => ${body(a)});\nbus.on('close', () => ${body(b)});`;
  await rejectsMove(
    handlers(52, 50),
    handlers(50, 52),
    "bus.on('open') argument 1",
    "bus.on('close') argument 1",
  );
});

it('records repeated callback roles separately in source order and detects ambiguous inputs', async () => {
  const role = 'bus.on(17) argument 2';
  const handlers = [52, 51, 53].map((n) => `bus.on(event, 17, () => ${body(n)});`).join('\n');
  const found = await measure(handlers);
  assert.deepEqual(
    found.map((c) => [c.symbol, c.lines]),
    [
      [role, 52],
      [role + ' #2', 51],
      [role + ' #3', 53],
    ],
  );
  assert.equal(new Set(found.map((c) => c.identity)).size, 3);
  assert.deepEqual(validateSizePolicy(found, registry(found), root), []);
  const issues = validateSizePolicy([...found, ...found], registry(found), root);
  assert.equal(issues.filter((issue) => issue.includes('ambiguous size identity')).length, 3);
});

it('maps ESLint nodes to their exact class, namespace and object declarations', async () => {
  const sources: readonly (readonly [string, string])[] = [
    ['\uFEFFclass A { static run() BODY }', 'A.run'],
    ['class A { #secret() BODY }', 'A.#secret'],
    ['class A { run = () => BODY; }', 'A.run'],
    ['const api = { run: () => BODY };', 'api.run'],
    ['const api = { run: function () BODY };', 'api.run'],
    [
      'namespace N.Inner { export const api = { inner: { run() BODY } }; }',
      'N.Inner.api.inner.run',
    ],
    ['declare module "api" { function run() BODY }', '"api".run'],
    ['\uFEFFconst api = { run: () => BODY };', 'api.run'],
  ];
  for (const [template, name] of sources) {
    const measured = await measure(template.replace('BODY', body(53)));
    assert.deepEqual(
      measured.map((c) => [c.symbol, c.lines]),
      [[name, 53]],
      template,
    );
  }
});

it('measures a default parameter function separately from its outer declaration', async () => {
  const found = await measure(
    `function outer(config = { run: () => ${body(53)} }) {\nreturn config;\n}`,
  );
  assert.deepEqual(
    found.map((c) => [c.symbol, c.lines]),
    [
      ['outer', 55],
      ['outer / config.run', 53],
    ],
  );
});

it('reads the measured count even when the method name resembles a diagnostic', async () => {
  const source = (lines: number) => `class A { 'too many lines (7)'() ${body(lines)} }`;
  const reviewed = await measure(source(53));
  assert.deepEqual(
    reviewed.map((c) => c.lines),
    [53],
  );
  const issues = validateSizePolicy(await measure(source(74)), registry(reviewed), root);
  assert.match(issues.join('\n'), /expected 53 lines, actual 74/);
});

it('matches header tokens including literal contents and ignores trivia', async () => {
  const source = (parameter: string) => `function tally(${parameter}) ${body()}`;
  const original = await measure(source('v: "a b"'));
  const trivia = await measure(source('v /* note */ :  "a b"'));
  const changed = await measure(source('v: "a  b"'));
  assert.deepEqual(validateSizePolicy(trivia, registry(original), root), []);
  const issues = validateSizePolicy(changed, registry(original), root);
  assert.match(issues.join('\n'), /unexpected size violation/);
  assert.match(issues.join('\n'), /stale size exception/);
});

it('keeps the downstream callback identity when an upstream call body changes', async () => {
  const source = (n: number) => `items.map(x => x + ${n}).filter(x => ${body()});`;
  const original = await measure(source(1));
  assert.deepEqual(
    original.map((c) => c.symbol),
    ['items.map().filter argument 0'],
  );
  assert.deepEqual(await measure(source(2)), original);
});
