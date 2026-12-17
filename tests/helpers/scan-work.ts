import assert from 'node:assert/strict';

import { analyse } from 'scslre';

const SAMPLE_REPETITIONS = 16;
const LINEAR_GROWTH_LIMIT = 2.8;
const DOUBLE_FACTOR = 2;
const QUADRUPLE_FACTOR = 4;

type InvokeTarget = (receiver: unknown, args: readonly unknown[]) => unknown;

function interceptMethod<T extends object>(
  object: T,
  key: keyof T,
  intercept: (invoke: InvokeTarget, receiver: unknown, args: readonly unknown[]) => unknown,
): () => void {
  const original = object[key];
  if (typeof original !== 'function') throw new TypeError(`${String(key)} is not a method`);
  const proxied = new Proxy(original, {
    apply(target, thisArg: unknown, argArray: unknown[]) {
      return intercept(
        (receiver, args) => Reflect.apply(target, receiver, args),
        thisArg,
        argArray,
      );
    },
  });
  Object.defineProperty(object, key, { value: proxied });
  return () => {
    Object.defineProperty(object, key, { value: original });
  };
}

const nativeIndexOf = Reflect.get(String.prototype, 'indexOf');

function callNativeIndexOf(text: string, token: string, start: number): number {
  const index: unknown = Reflect.apply(nativeIndexOf, text, [token, start]);
  return typeof index === 'number' ? index : -1;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

type Alternative = ReturnType<typeof analyse>['parsed']['pattern']['alternatives'][number];
type BranchElement = Alternative['elements'][number];

interface VisitState {
  readonly prefixes: Set<string>;
  readonly visit: (branches: readonly Alternative[], nextPrefix: string) => void;
}

function repeatAtom(raw: string, max: number): string {
  const bound = max === Infinity ? '' : String(max);
  return `(?:${raw}){0,${bound}}`;
}

function addElementPrefixes(part: BranchElement, before: string, prefixes: Set<string>): void {
  const atom = part.type === 'Quantifier' ? part.element : part;
  if (part.type === 'Quantifier') prefixes.add(before + repeatAtom(atom.raw, part.max));
  else if (atom.type !== 'Assertion') prefixes.add(before + atom.raw);
}

function visitAtomAlternatives(part: BranchElement, before: string, state: VisitState): void {
  const atom = part.type === 'Quantifier' ? part.element : part;
  if (!('alternatives' in atom)) return;
  const prior = part.type === 'Quantifier' ? repeatAtom(atom.raw, part.max - 1) : '';
  state.visit(atom.alternatives, before + prior);
}

function visitBranchElement(part: BranchElement, before: string, state: VisitState): string {
  if (part.type === 'Quantifier' && part.max === 0) return before;
  visitAtomAlternatives(part, before, state);
  addElementPrefixes(part, before, state.prefixes);
  return before + part.raw;
}

function visitBranch(branch: Alternative, prefix: string, state: VisitState): void {
  let before = prefix;
  for (const part of branch.elements) before = visitBranchElement(part, before, state);
}

// On a miss, exec hides the partial match. For a single starting position,
// replay sticky prefixes and measure the furthest character they reach.
function rejectionProbes(pattern: RegExp): RegExp[] | undefined {
  if (!pattern.sticky && (pattern.multiline || !pattern.source.startsWith('^'))) return;
  const { alternatives } = analyse(pattern, { maxReports: 0 }).parsed.pattern;
  if (!pattern.sticky && !alternatives.every((alt) => alt.elements[0]?.raw === '^')) return;
  const prefixes = new Set<string>();
  const visit = (branches: readonly Alternative[], prefix: string): void => {
    for (const branch of branches) visitBranch(branch, prefix, { prefixes, visit });
  };
  visit(alternatives, '');
  const flags = pattern.flags.replace(/[gy]/g, '') + 'y';
  return Array.from(prefixes, (source) => new RegExp(source, flags));
}

interface MissContext {
  readonly exec: InvokeTarget;
  readonly probes: readonly RegExp[] | undefined;
  readonly subject: string;
  readonly start: number;
}

function missSpan({ exec, probes, subject, start }: MissContext): number {
  if (!probes) return Math.max(0, subject.length - start);
  let end = start;
  for (const probe of probes) {
    probe.lastIndex = start;
    if (exec(probe, [subject]) !== null) end = Math.max(end, probe.lastIndex);
  }
  return end - start;
}

function unitTriggersReport(
  report: ReturnType<typeof analyse>['reports'][number],
  pattern: RegExp,
  unit: string,
): boolean {
  const hasChar = Array.from(unit).some((ch) => report.character.set.has(ch.codePointAt(0) ?? -1));
  if (!hasChar) return false;
  if (unit.length > 1 && report.type === 'Move') {
    const flags = pattern.flags.replace(/[gmy]/g, '');
    const consumesUnit = new RegExp(`^(?:${report.quant.element.raw})+(?![\\s\\S])`, flags);
    return consumesUnit.test(unit);
  }
  return true;
}

// scslre reports a character that permits another search attempt. For a
// repeated line the quantifier must also be able to consume the whole line.
function checkRepetition(pattern: RegExp, unit: string): void {
  for (const report of analyse(pattern).reports) {
    if (unitTriggersReport(report, pattern, unit)) {
      assert.fail(`super-linear repetition of ${JSON.stringify(unit)} in ${pattern.toString()}`);
    }
  }
}

interface SampleTracker {
  readonly unit: string;
  readonly sample: string;
  readonly seen: Set<string>;
}

function recordPatternMatch(
  pattern: RegExp,
  subject: string,
  state: Readonly<{
    patterns: Map<string, RegExp>;
    lastSubjects: Map<string, string>;
    samples: readonly SampleTracker[];
  }>,
): void {
  const key = pattern.toString();
  state.patterns.set(key, pattern);
  // split calls the same sticky expression at successive offsets of one subject.
  if (state.samples.length === 0 || state.lastSubjects.get(key) === subject) return;
  state.lastSubjects.set(key, subject);
  for (const { sample, seen } of state.samples) {
    if (!seen.has(key) && subject.includes(sample)) seen.add(key);
  }
}

function verifySamples(key: string, pattern: RegExp, samples: readonly SampleTracker[]): void {
  for (const { unit, seen } of samples) {
    if (seen.has(key)) checkRepetition(pattern, unit);
  }
}

function preparePatterns(run: () => unknown, repeated: readonly string[]) {
  const patterns = new Map<string, RegExp>();
  const lastSubjects = new Map<string, string>();
  const samples = repeated.map((unit) => ({
    unit,
    sample: unit.repeat(SAMPLE_REPETITIONS),
    seen: new Set<string>(),
  }));
  const restore = interceptMethod(RegExp.prototype, 'exec', (exec, receiver, args) => {
    if (receiver instanceof RegExp) {
      recordPatternMatch(receiver, asString(args[0]), { patterns, lastSubjects, samples });
    }
    return exec(receiver, args);
  });
  try {
    run();
  } finally {
    restore();
  }
  const probes = new Map<string, RegExp[] | undefined>();
  for (const [key, pattern] of patterns) {
    verifySamples(key, pattern, samples);
    probes.set(key, rejectionProbes(pattern));
  }
  return probes;
}

function offset(value: number, length: number): number {
  return Math.min(length, Math.max(0, Math.trunc(value) || 0));
}

const COUNTER_KEYS = [
  'regexUnits',
  'searchUnits',
  'substringChecks',
  'prefixChecks',
  'copiedRows',
] as const;

type CounterKey = (typeof COUNTER_KEYS)[number];
type WorkCounters = Record<CounterKey, number>;
type AddWork = (key: CounterKey, delta: number) => void;

function receiverLength(receiver: unknown): number {
  return Array.isArray(receiver) ? receiver.length : 0;
}

function stringInterceptors(add: AddWork): (() => void)[] {
  return [
    interceptMethod(String.prototype, 'indexOf', (indexOf, receiver, args) => {
      const text = asString(receiver);
      const token = asString(args[0]);
      const index = asNumber(indexOf(receiver, args));
      const start = offset(asNumber(args[1]), text.length);
      add('searchUnits', 1 + (index < 0 ? text.length : index + token.length) - start);
      return index;
    }),
    interceptMethod(String.prototype, 'includes', (includes, receiver, args) => {
      const text = asString(receiver);
      const token = asString(args[0]);
      const found = includes(receiver, args) === true;
      const start = offset(asNumber(args[1]), text.length);
      const end = found ? callNativeIndexOf(text, token, start) + token.length : text.length;
      add('substringChecks', 1 + end - start);
      return found;
    }),
    interceptMethod(String.prototype, 'startsWith', (startsWith, receiver, args) => {
      add('prefixChecks', 1);
      return startsWith(receiver, args);
    }),
  ];
}

function arrayCopyInterceptors(add: AddWork): (() => void)[] {
  return [
    interceptMethod(Array.prototype, 'slice', (slice, receiver, args) => {
      const result: unknown = slice(receiver, args);
      if (Array.isArray(result)) add('copiedRows', result.length);
      return result;
    }),
    interceptMethod(Array.prototype, 'push', (push, receiver, args) => {
      add('copiedRows', args.length);
      return push(receiver, args);
    }),
    interceptMethod(Array.prototype, 'reverse', (reverse, receiver, args) => {
      add('copiedRows', receiverLength(receiver));
      return reverse(receiver, args);
    }),
    interceptMethod(Array.prototype, 'toReversed', (toReversed, receiver, args) => {
      add('copiedRows', receiverLength(receiver));
      return toReversed(receiver, args);
    }),
  ];
}

function arrayShiftInterceptors(add: AddWork): (() => void)[] {
  return [
    interceptMethod(Array.prototype, 'shift', (shift, receiver, args) => {
      add('copiedRows', Math.max(0, receiverLength(receiver) - 1));
      return shift(receiver, args);
    }),
    interceptMethod(Array.prototype, 'unshift', (unshift, receiver, args) => {
      if (args.length > 0) add('copiedRows', receiverLength(receiver) + args.length);
      return unshift(receiver, args);
    }),
    interceptMethod(Array.prototype, 'splice', (splice, receiver, args) => {
      const length = receiverLength(receiver);
      const from = Math.trunc(asNumber(args[0]));
      const start = offset(from < 0 ? length + from : from, length);
      const removed: unknown = splice(receiver, args);
      const removedLength = Array.isArray(removed) ? removed.length : 0;
      const inserted = Math.max(0, args.length - DOUBLE_FACTOR);
      const shifted = inserted === removedLength ? 0 : length - start - removedLength;
      add('copiedRows', removedLength + inserted + shifted);
      return removed;
    }),
  ];
}

function execMatchSpan(match: unknown, start: number): number | undefined {
  if (!Array.isArray(match) || typeof match[0] !== 'string') return undefined;
  const index: unknown = Reflect.get(match, 'index');
  if (typeof index !== 'number') return undefined;
  return Math.max(0, index + match[0].length - start);
}

function regexExecInterceptor(
  probes: ReadonlyMap<string, RegExp[] | undefined>,
  add: AddWork,
): () => void {
  return interceptMethod(RegExp.prototype, 'exec', (exec, receiver, args) => {
    if (!(receiver instanceof RegExp)) return exec(receiver, args);
    const subject = asString(args[0]);
    const start =
      receiver.global || receiver.sticky ? offset(receiver.lastIndex, subject.length) : 0;
    const match: unknown = exec(receiver, args);
    const matched = execMatchSpan(match, start);
    const span =
      matched ?? missSpan({ exec, probes: probes.get(receiver.toString()), subject, start });
    add('regexUnits', 1 + span);
    return match;
  });
}

function measure(run: () => unknown, repeated: readonly string[]): WorkCounters {
  const probes = preparePatterns(run, repeated);
  const work: WorkCounters = {
    regexUnits: 0,
    searchUnits: 0,
    substringChecks: 0,
    prefixChecks: 0,
    copiedRows: 0,
  };
  const add: AddWork = (key, delta) => {
    work[key] += delta;
  };
  const restore = [
    regexExecInterceptor(probes, add),
    ...stringInterceptors(add),
    ...arrayCopyInterceptors(add),
    ...arrayShiftInterceptors(add),
  ];
  try {
    run();
  } finally {
    for (const undo of restore) undo();
  }
  return work;
}

function assertLinearGrowth(previous: WorkCounters, current: WorkCounters, size: number): void {
  for (const key of COUNTER_KEYS) {
    assert.ok(
      current[key] <= LINEAR_GROWTH_LIMIT * previous[key],
      `${key} at sizes ${String(size / DOUBLE_FACTOR)}/${String(size)}: ${String(previous[key])} -> ${String(current[key])}`,
    );
  }
}

export interface BoundedWorkTarget {
  readonly run: (input: string) => unknown;
  readonly repeated?: readonly string[];
}

function normalizeTarget(
  target: ((input: string) => unknown) | BoundedWorkTarget,
): Readonly<{ run: (input: string) => unknown; repeated: readonly string[] }> {
  return typeof target === 'function'
    ? { run: target, repeated: [] }
    : { run: target.run, repeated: target.repeated ?? [] };
}

export function assertBoundedWork(
  smallest: number,
  makeInput: (size: number) => string,
  target: ((input: string) => unknown) | BoundedWorkTarget,
): void {
  const { run, repeated } = normalizeTarget(target);
  let previous: WorkCounters | undefined;
  for (const size of [smallest, smallest * DOUBLE_FACTOR, smallest * QUADRUPLE_FACTOR]) {
    const input = makeInput(size);
    const work = measure(() => run(input), size === smallest ? repeated : []);
    assert.ok(
      Object.values(work).some((units) => units > 0),
      'expected to observe scan work',
    );
    if (previous !== undefined) assertLinearGrowth(previous, work, size);
    previous = work;
  }
}
