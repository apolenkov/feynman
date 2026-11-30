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
  const issues = validateSizePolicy(moved, registry(original), root);
  assert.equal(issues.length, 2);
  assert.match(issues.join('\n'), /stale size exception/);
  assert.match(issues.join('\n'), /unexpected size violation/);
  assert.deepEqual(
    original.map((c) => [c.symbol, c.lines]),
    [[from, 52]],
  );
  assert.deepEqual(
    moved.map((c) => [c.symbol, c.lines]),
    [[to, 52]],
  );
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
  const role = 'bus.on(event) argument 2';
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
    ['items.map(<function>).filter argument 0'],
  );
  assert.deepEqual(await measure(source(2)), original);
});

it('rejects moving a reviewed callback between nonliteral event names', async () => {
  const handlers = (open: number, close: number) =>
    `bus.on(openEvent, () => ${body(open)});\nbus.on(closeEvent, () => ${body(close)});`;
  await rejectsMove(
    handlers(52, 50),
    handlers(50, 52),
    'bus.on(openEvent) argument 1',
    'bus.on(closeEvent) argument 1',
  );
});

it('rejects swapping callback bodies between literal upstream channels', async () => {
  const channels = (open: number, close: number) =>
    `channel("open").on(() => ${body(open)});\nchannel("close").on(() => ${body(close)});`;
  await rejectsMove(
    channels(52, 50),
    channels(50, 52),
    'channel("open").on argument 0',
    'channel("close").on argument 0',
  );
});

it('rejects transferring an exception after replacing the open listener with a named handler', async () => {
  await rejectsMove(
    `bus.on(openEvent, () => ${body(52)});\nbus.on(closeEvent, () => ${body(50)});`,
    `bus.on(openEvent, handleOpen);\nbus.on(closeEvent, () => ${body(52)});`,
    'bus.on(openEvent) argument 1',
    'bus.on(closeEvent) argument 1',
  );
});

it('uses the first non-function argument even after a wrapped callback', async () => {
  for (const [argument, token] of [
    ['events /* note */ .open', 'events.open'],
    ['select(openEvent, (function () {}))', 'select(openEvent,<function>)'],
    ['{ event: openEvent }', '…'],
  ] as const) {
    const measured = await measure(`register((() => ${body()}), ${argument}, "later");`);
    assert.deepEqual(
      measured.map((c) => c.symbol),
      [`register(${token}) argument 0`],
    );
  }
});

it('rejects moving a reviewed arrow from a static to an instance field', async () => {
  const fields = (a: number, b: number) =>
    `class A { static run = () => ${body(a)};\nrun = () => ${body(b)}; }`;
  await rejectsMove(fields(52, 50), fields(50, 52), 'A.run', 'A.run #2');
});

it('preserves the second callback record when the first shrinks to the limit', async () => {
  const handlers = (first: number) =>
    `bus.on(event, () => ${body(first)});\nbus.on(event, () => ${body(53)});`;
  const reviewed = await measure(handlers(52));
  assert.deepEqual(
    reviewed.map((c) => c.symbol),
    ['bus.on(event) argument 1', 'bus.on(event) argument 1 #2'],
  );
  const pruned = registry(reviewed.slice(1));
  assert.deepEqual(validateSizePolicy(await measure(handlers(50)), pruned, root), []);
});

it('requires review only for a same-named function inserted before the violator', async () => {
  const reviewed = `{ function run() ${body()} }`;
  const small = '{ function run() {} }';
  await rejectsMove(reviewed, small + reviewed, 'run', 'run #2');
  const policy = registry(await measure(reviewed));
  assert.deepEqual(validateSizePolicy(await measure(reviewed + small), policy, root), []);
  assert.deepEqual(
    validateSizePolicy(await measure('declare function run(): void;\n' + reviewed), policy, root),
    [],
  );
});

it('renders upstream arguments in order, including nested calls and function placeholders', async () => {
  const source = (other: string) =>
    `new Channel(17, ${other}, "open").select?.("next", 3).on(() => ${body()});`;
  for (const [argument, rendered] of [
    ['options', 'options'],
    ['x => x + 1', '<function>'],
    ['select(cfg /* note */ .key, {}, [], a + b, `x${v}`, `xyz`)', 'select(cfg.key,…,…,…,…,`xyz`)'],
  ] as const) {
    const reviewed = await measure(source(argument));
    assert.deepEqual(
      reviewed.map((c) => c.symbol),
      [`new Channel(17,${rendered},"open").select?.("next",3).on argument 0`],
    );
  }
});

it('omits function bodies anywhere in a downstream callee', async () => {
  for (const [expression, callee] of [
    ['(() => lists[INDEX])()', '(<function>)()'],
    ['(function () { return lists[INDEX]; })()', '(<function>)()'],
    ['({ get list() { return lists[INDEX]; } }).list', '({<function>}).list'],
  ] as const) {
    const source = (index: string) =>
      `${expression.replace('INDEX', index)}.filter(x => ${body()});`;
    const reviewed = await measure(source('0'));
    assert.deepEqual(
      reviewed.map((c) => c.symbol),
      [callee + '.filter argument 0'],
    );
    assert.deepEqual(await measure(source('1')), reviewed);
  }
});

it('ignores trivia in computed owner, binding and method names', async () => {
  const source = (name: string) => `const api = { [${name}]: {
    [${name}]() ${body()}, [${name}]: () => ${body()}
  } };`;
  const reviewed = await measure(source('names.run'));
  assert.deepEqual(
    reviewed.map((c) => c.symbol),
    ['api.[names.run].[names.run]', 'api.[names.run].[names.run] #2'],
  );
  assert.deepEqual(await measure(source('names /*note*/ . run')), reviewed);
});

it('rejects transferring an exception between constructor and factory computed owners', async () => {
  const source = (owner: string) => `const api = { [${owner}.pathname]: { run() ${body()} } };`;
  await rejectsMove(
    source('new URL(route, base)'),
    source('newURL(route, base)'),
    'api.[new URL(route,base).pathname].run',
    'api.[newURL(route,base).pathname].run',
  );
});

it('preserves adjacent identifier characters in the callee', async () => {
  await rejectsMove(
    `(typeof /* note */ 𐐀).on(() => ${body()});`,
    `(typeof𐐀).on(() => ${body()});`,
    '(typeof 𐐀).on argument 0',
    '(typeof𐐀).on argument 0',
  );
});

it('includes field, variable statement and parameter modifiers in a bound function digest', async () => {
  for (const [template, modifier, symbol] of [
    ['class A { MOD run = (() => BODY); }', 'static', 'A.run'],
    ['class A { MOD run = () => BODY; }', 'private readonly', 'A.run'],
    ['MOD const run = () => BODY;', 'export', 'run'],
    ['class A { constructor(MOD run = () => BODY) {} }', 'readonly', 'A.constructor / run'],
  ] as const) {
    const bound = async (prefix: string) =>
      (await measure(template.replace('MOD', prefix).replace('BODY', body()))).filter(
        (c) => c.symbol === symbol,
      );
    const reviewed = await bound(modifier);
    const changed = await bound('');
    assert.equal(reviewed.length, 1);
    assert.equal(changed.length, 1);
    assert.notEqual(changed[0]?.identity, reviewed[0]?.identity, template);
  }
});
