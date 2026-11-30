import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tsParser from '@typescript-eslint/parser';
import { ESLint } from 'eslint';
import ts from 'typescript';

import { productionSourceFiles } from '../../scripts/check-coverage.ts';
import { declaredFunctionName, permissionTestIssue } from './mutation-policy.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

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
/** The symbol of a whole-file max-lines record. */
const FILE_SYMBOL = '<file>';

interface SizeException {
  readonly rule: SizeRule;
  readonly file: string;
  readonly symbol: string;
  readonly identity: string;
  readonly lines: number;
  readonly reason: string;
  readonly test: string;
}

interface SizeRuleSettings {
  readonly maxLines: RuleEntry;
  readonly maxLinesPerFunction: RuleEntry;
}

type RuleSeverity = 'off' | 'warn' | 'error' | 0 | 1 | 2;
type RuleEntry = [RuleSeverity, ...unknown[]];

/** A measured function together with the declaration header used for its identity. */
interface MeasuredFunction {
  readonly node: ts.Node;
  readonly body: ts.Node;
}

const SUPPRESSION_FORM_ERROR = 'eslint-suppressions.json must map files to rule counts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function isRuleSeverity(value: unknown): value is RuleSeverity {
  return (
    value === 'off' ||
    value === 'warn' ||
    value === 'error' ||
    value === 0 ||
    value === 1 ||
    value === 2
  );
}

function isSizeRule(value: unknown): value is SizeRule {
  return value === MAX_LINES || value === MAX_LINES_PER_FUNCTION;
}

function identity(parts: readonly string[]): string {
  return crypto.createHash('sha256').update(parts.join('\0')).digest('hex');
}

function candidateKey(value: Keyed): string {
  return `${value.rule}\0${value.file}\0${value.identity}`;
}

function ruleEntryFrom(value: unknown, rule: SizeRule): RuleEntry {
  if (!isUnknownArray(value) || value.length === 0) {
    throw new Error(`the eslint config has no rule entry for ${rule}`);
  }
  const severity = value[0];
  if (!isRuleSeverity(severity)) {
    throw new Error(`the eslint config for ${rule} must start with a severity level`);
  }
  const options: unknown[] = value.slice(1);
  return [severity, ...options];
}

/** Read the reviewed size rule settings from the real eslint config, once per process. */
let ruleSettings: Promise<SizeRuleSettings> | undefined;

async function loadRuleSettings(): Promise<SizeRuleSettings> {
  const config: unknown = await new ESLint({ cwd: ROOT }).calculateConfigForFile(
    'lib/lint/rules.ts',
  );
  const rules = isRecord(config) ? config['rules'] : undefined;
  if (!isRecord(rules)) {
    throw new Error('the eslint config for lib/lint/rules.ts has no rules object');
  }
  return {
    maxLines: ruleEntryFrom(rules[MAX_LINES], MAX_LINES),
    maxLinesPerFunction: ruleEntryFrom(rules[MAX_LINES_PER_FUNCTION], MAX_LINES_PER_FUNCTION),
  };
}

function sizeRuleSettings(): Promise<SizeRuleSettings> {
  const started = ruleSettings;
  if (started !== undefined) return started;
  const loading = loadRuleSettings();
  ruleSettings = loading;
  return loading;
}

/** A linting-only eslint instance: inline disable directives cannot hide a violation. */
let measurement: Promise<ESLint> | undefined;

async function loadMeasurement(): Promise<ESLint> {
  const settings = await sizeRuleSettings();
  return new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    allowInlineConfig: false,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tsParser },
        rules: {
          [MAX_LINES]: settings.maxLines,
          [MAX_LINES_PER_FUNCTION]: settings.maxLinesPerFunction,
        },
      },
    ],
  });
}

function measuringEslint(): Promise<ESLint> {
  const started = measurement;
  if (started !== undefined) return started;
  const loading = loadMeasurement();
  measurement = loading;
  return loading;
}

function functionBodyOf(node: ts.Node): ts.Node | undefined {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  ) {
    return node.body;
  }
  return undefined;
}

/** Name an argument position, e.g. `new Promise argument 0`, so anonymous callbacks are addressable. */
function callSiteRole(node: ts.Node, source: ts.SourceFile): string | undefined {
  const parent = node.parent;
  if (!ts.isCallExpression(parent) && !ts.isNewExpression(parent)) return undefined;
  const args = parent.arguments;
  if (args === undefined) return undefined;
  const index = args.findIndex((argument) => argument === node);
  if (index < 0) return undefined;
  const callee = parent.expression.getText(source).replace(/\s+/g, ' ').trim();
  return `${ts.isNewExpression(parent) ? 'new ' : ''}${callee} argument ${index}`;
}

function functionLabel(node: ts.Node, source: ts.SourceFile): string {
  return declaredFunctionName(node) ?? callSiteRole(node, source) ?? ts.SyntaxKind[node.kind];
}

/** Qualified name: every enclosing function from the outermost one to this function. */
function functionSymbol(node: ts.Node, source: ts.SourceFile): string {
  const parts: string[] = [];
  let current: ts.Node = node;
  while (!ts.isSourceFile(current)) {
    if (functionBodyOf(current) !== undefined) parts.unshift(functionLabel(current, source));
    current = current.parent;
  }
  return parts.join(' / ');
}

/** The innermost function whose declaration header contains the reported position. */
function functionAt(
  source: ts.SourceFile,
  file: string,
  line: number,
  column: number,
): MeasuredFunction {
  const position = source.getPositionOfLineAndCharacter(line - 1, column - 1);
  let found: MeasuredFunction | undefined;
  let foundStart = -1;

  function visit(node: ts.Node): void {
    const body = functionBodyOf(node);
    if (body !== undefined) {
      const start = node.getStart(source);
      if (start > foundStart && start <= position && position < body.getStart(source)) {
        found = { node, body };
        foundStart = start;
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  const innermost = found;
  if (innermost === undefined) throw new Error(`no function at ${file}:${line}:${column}`);
  return innermost;
}

function measureFunctions(
  file: string,
  text: string,
  messages: readonly { readonly line: number; readonly column: number; readonly lines: number }[],
): SizeCandidate[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  return messages.map((message) => {
    const innermost = functionAt(source, file, message.line, message.column);
    const header = text
      .slice(innermost.node.getStart(source), innermost.body.getStart(source))
      .replace(/\s+/g, ' ')
      .trim();
    const symbol = functionSymbol(innermost.node, source);
    return {
      rule: MAX_LINES_PER_FUNCTION,
      file,
      symbol,
      identity: identity([MAX_LINES_PER_FUNCTION, file, symbol, header]),
      lines: message.lines,
      line: message.line,
    };
  });
}

/** Measure one source text with the reviewed size rules; no file needs to exist on disk. */
export async function measureSource(file: string, text: string): Promise<readonly SizeCandidate[]> {
  const eslint = await measuringEslint();
  const [result] = await eslint.lintText(text, { filePath: path.join(ROOT, file) });
  if (result === undefined) throw new Error(`eslint returned no result for ${file}`);
  const overflow: { line: number; column: number; lines: number }[] = [];
  const candidates: SizeCandidate[] = [];
  for (const message of result.messages) {
    if (message.fatal === true) throw new Error(`${file}: ${message.message}`);
    const rule = message.ruleId;
    if (!isSizeRule(rule)) continue;
    const counted = /too many lines \((\d+)\)/.exec(message.message)?.[1];
    if (counted === undefined) {
      throw new Error(`no line count in the ${rule} report for ${file}: ${message.message}`);
    }
    const lines = Number(counted);
    if (rule === MAX_LINES) {
      candidates.push({
        rule,
        file,
        symbol: FILE_SYMBOL,
        identity: identity([MAX_LINES, file, FILE_SYMBOL]),
        lines,
        line: message.line,
      });
      continue;
    }
    overflow.push({ line: message.line, column: message.column, lines });
  }
  if (overflow.length === 0) return candidates;
  return [...candidates, ...measureFunctions(file, text, overflow)];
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
  const reason = value['reason'];
  const test = value['test'];
  if (!isSizeRule(rule)) {
    return `exceptions[${index}].rule must be '${MAX_LINES}' or '${MAX_LINES_PER_FUNCTION}'`;
  }
  const strings = { file, symbol, identity: identityValue, reason, test };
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
    typeof reason !== 'string' ||
    typeof test !== 'string'
  )
    return `exceptions[${index}] contains invalid strings`;
  return { rule, file, symbol, identity: identityValue, lines, reason, test };
}

interface Keyed {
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
  const duplicates = [...groupByKey(exceptions).values()]
    .filter((group) => group.length > 1)
    .flatMap((group) => {
      const first = group[0];
      if (first === undefined) return [];
      return [`duplicate size exception: ${first.rule} ${first.file} ${first.symbol}`];
    });
  const exceptionsByKey = groupByKey(exceptions);
  const candidatesByKey = groupByKey(candidates);
  const unexpected: string[] = [];
  for (const [key, group] of candidatesByKey) {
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
      } else {
        if (candidate.lines !== exception.lines) {
          reviewedErrors.push(
            `changed size exception: ${exception.rule} ${exception.file} ${exception.symbol}; expected ${exception.lines} lines, actual ${candidate.lines}`,
          );
        }
        if (candidate.symbol !== exception.symbol) {
          reviewedErrors.push(
            `changed size exception: ${exception.rule} ${exception.file}; expected symbol ${exception.symbol}, actual ${candidate.symbol}`,
          );
        }
      }
      const testIssue = permissionTestIssue(root, exception.test);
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
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return undefined;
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
