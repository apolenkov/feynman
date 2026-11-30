import fs from 'node:fs';
import path from 'node:path';

import { productionSourceFiles } from '../../scripts/check-coverage.ts';
import { measureSource } from './size-measurement.ts';
import { permissionTestIssue } from './mutation-policy.ts';

export { measureSource };

export type SizeRule = 'max-lines' | 'max-lines-per-function';

export interface SizeCandidate {
  readonly rule: SizeRule;
  readonly file: string;
  readonly symbol: string;
  readonly identity: string;
  readonly lines: number;
  readonly line: number;
}

const MAX_LINES = 'max-lines';
const MAX_LINES_PER_FUNCTION = 'max-lines-per-function';

interface SizeException {
  readonly rule: SizeRule;
  readonly file: string;
  readonly symbol: string;
  readonly identity: string;
  readonly lines: number;
  readonly owner: string;
  readonly reason: string;
  readonly test: string;
}

const SUPPRESSION_FORM_ERROR = 'eslint-suppressions.json must map files to rule counts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSizeRule(value: unknown): value is SizeRule {
  return value === MAX_LINES || value === MAX_LINES_PER_FUNCTION;
}

function candidateKey(value: Keyed): string {
  return `${value.rule}\0${value.file}\0${value.symbol}\0${value.identity}`;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareCandidates(a: SizeCandidate, b: SizeCandidate): number {
  const byFile = compareText(a.file, b.file);
  if (byFile !== 0) return byFile;
  const byRule = compareText(a.rule, b.rule);
  if (byRule !== 0) return byRule;
  return compareText(a.symbol, b.symbol);
}

/** Measure every first-party implementation source, ordered by file, rule and symbol. */
export async function measureRepository(root: string): Promise<readonly SizeCandidate[]> {
  const candidates: SizeCandidate[] = [];
  for (const file of productionSourceFiles(root)) {
    if (file.endsWith('.d.ts')) continue;
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    candidates.push(...(await measureSource(file, text)));
  }
  return candidates.toSorted(compareCandidates);
}

function exceptionFromUnknown(value: unknown, index: number): SizeException | string {
  if (!isRecord(value)) return `exceptions[${index}] must be an object`;
  const rule = value['rule'];
  const file = value['file'];
  const symbol = value['symbol'];
  const identityValue = value['identity'];
  const lines = value['lines'];
  const owner = value['owner'];
  const reason = value['reason'];
  const test = value['test'];
  if (!isSizeRule(rule)) {
    return `exceptions[${index}].rule must be '${MAX_LINES}' or '${MAX_LINES_PER_FUNCTION}'`;
  }
  const strings = { file, symbol, identity: identityValue, owner, reason, test };
  for (const [field, fieldValue] of Object.entries(strings)) {
    if (typeof fieldValue !== 'string' || fieldValue.trim().length === 0) {
      return `exceptions[${index}].${field} must be a nonempty string`;
    }
  }
  if (typeof lines !== 'number' || !Number.isInteger(lines) || lines < 1) {
    return `exceptions[${index}].lines must be a positive integer`;
  }
  if (
    typeof file !== 'string' ||
    typeof symbol !== 'string' ||
    typeof identityValue !== 'string' ||
    typeof owner !== 'string' ||
    typeof reason !== 'string' ||
    typeof test !== 'string'
  )
    return `exceptions[${index}] contains invalid strings`;
  return { rule, file, symbol, identity: identityValue, lines, owner, reason, test };
}

interface Keyed {
  readonly symbol: string;
  readonly rule: SizeRule;
  readonly file: string;
  readonly identity: string;
}

function groupByKey<T extends Keyed>(values: readonly T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const value of values) {
    const key = candidateKey(value);
    const group = grouped.get(key);
    if (group === undefined) grouped.set(key, [value]);
    else group.push(value);
  }
  return grouped;
}

/** Compare the current size violations with the reviewed exception registry. */
export function validateSizePolicy(
  candidates: readonly SizeCandidate[],
  policy: unknown,
  root: string,
): readonly string[] {
  if (!isRecord(policy) || !Array.isArray(policy['exceptions'])) {
    return ['policy.exceptions must be an array'];
  }
  const parsed = policy['exceptions'].map(exceptionFromUnknown);
  const schemaErrors = parsed.filter((entry): entry is string => typeof entry === 'string');
  if (schemaErrors.length > 0) return schemaErrors;
  const exceptions = parsed.filter((entry): entry is SizeException => typeof entry !== 'string');
  const exceptionsByKey = groupByKey(exceptions);
  const duplicates = [...exceptionsByKey.values()]
    .filter((group) => group.length > 1)
    .flatMap((group) => {
      const first = group[0];
      if (first === undefined) return [];
      return [`duplicate size exception: ${first.rule} ${first.file} ${first.symbol}`];
    });
  const candidatesByKey = groupByKey(candidates);
  const unexpected: string[] = [];
  for (const [key, group] of candidatesByKey) {
    const first = group[0];
    if (group.length > 1 && first !== undefined) {
      unexpected.push(
        `ambiguous size identity: ${first.rule} ${first.file} ${first.symbol} (${first.identity})`,
      );
    }
    const reviewed = exceptionsByKey.get(key) ?? [];
    group.forEach((candidate, index) => {
      if (reviewed[index] === undefined) {
        unexpected.push(
          `unexpected size violation: ${candidate.rule} ${candidate.file} ${candidate.symbol} (${candidate.lines} lines) at line ${candidate.line}; identity ${candidate.identity}`,
        );
      }
    });
  }
  const reviewedErrors: string[] = [];
  for (const [key, group] of exceptionsByKey) {
    const current = candidatesByKey.get(key) ?? [];
    group.forEach((exception, index) => {
      const candidate = current[index];
      if (candidate === undefined) {
        reviewedErrors.push(
          `stale size exception: ${exception.rule} ${exception.file} ${exception.symbol}; no current violation with identity ${exception.identity}`,
        );
      } else if (candidate.lines !== exception.lines) {
        reviewedErrors.push(
          `changed size exception: ${exception.rule} ${exception.file} ${exception.symbol}; expected ${exception.lines} lines, actual ${candidate.lines}`,
        );
      }
      const testIssue = /^tests\/[^./\\][^/\\]*\.test\.ts$/u.test(exception.test)
        ? permissionTestIssue(root, exception.test)
        : `permission test must match tests/<name>.test.ts: ${exception.test}`;
      if (testIssue !== undefined)
        reviewedErrors.push(`${exception.file} ${exception.symbol}: ${testIssue}`);
    });
  }
  return [...schemaErrors, ...duplicates, ...unexpected, ...reviewedErrors];
}

interface PairCount {
  readonly file: string;
  readonly rule: string;
  readonly count: number;
}

function pairKey(pair: PairCount): string {
  return `${pair.file}\0${pair.rule}`;
}

function comparePairs(a: PairCount, b: PairCount): number {
  const byFile = compareText(a.file, b.file);
  if (byFile !== 0) return byFile;
  return compareText(a.rule, b.rule);
}

function policyPairCounts(exceptions: readonly SizeException[]): Map<string, PairCount> {
  const counts = new Map<string, PairCount>();
  for (const exception of exceptions) {
    const pair = { file: exception.file, rule: exception.rule, count: 0 };
    const key = pairKey(pair);
    const existing = counts.get(key);
    if (existing === undefined) counts.set(key, { file: pair.file, rule: pair.rule, count: 1 });
    else counts.set(key, { file: existing.file, rule: existing.rule, count: existing.count + 1 });
  }
  return counts;
}

function suppressionPairCounts(
  suppressions: Record<string, unknown>,
): Map<string, PairCount> | undefined {
  const counts = new Map<string, PairCount>();
  for (const [file, rulesValue] of Object.entries(suppressions)) {
    if (!isRecord(rulesValue)) return undefined;
    for (const [rule, entryValue] of Object.entries(rulesValue)) {
      if (!isRecord(entryValue)) return undefined;
      const count = entryValue['count'];
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return undefined;
      const pair = { file, rule, count };
      counts.set(pairKey(pair), pair);
    }
  }
  return counts;
}

/** Every (file, rule) pair must carry the same count in the registry and in eslint-suppressions.json. */
export function validateSuppressions(policy: unknown, suppressions: unknown): readonly string[] {
  if (!isRecord(policy) || !Array.isArray(policy['exceptions'])) {
    return ['policy.exceptions must be an array'];
  }
  const parsed = policy['exceptions'].map(exceptionFromUnknown);
  const schemaErrors = parsed.filter((entry): entry is string => typeof entry === 'string');
  if (schemaErrors.length > 0) return schemaErrors;
  const exceptions = parsed.filter((entry): entry is SizeException => typeof entry !== 'string');
  if (!isRecord(suppressions)) return [SUPPRESSION_FORM_ERROR];
  const suppressionCounts = suppressionPairCounts(suppressions);
  if (suppressionCounts === undefined) return [SUPPRESSION_FORM_ERROR];
  const policyCounts = policyPairCounts(exceptions);
  const pairs = new Map<string, PairCount>();
  for (const [key, pair] of [...policyCounts, ...suppressionCounts]) {
    const known = pairs.get(key);
    pairs.set(
      key,
      known === undefined
        ? { file: pair.file, rule: pair.rule, count: 0 }
        : { file: known.file, rule: known.rule, count: known.count },
    );
  }
  return [...pairs.values()].toSorted(comparePairs).flatMap(({ file, rule }) => {
    const policyCount = policyCounts.get(`${file}\0${rule}`)?.count ?? 0;
    const suppressedCount = suppressionCounts.get(`${file}\0${rule}`)?.count ?? 0;
    if (policyCount === suppressedCount) return [];
    return [
      `suppression count mismatch: ${file} ${rule}; policy ${policyCount}, eslint-suppressions.json ${suppressedCount}`,
    ];
  });
}
