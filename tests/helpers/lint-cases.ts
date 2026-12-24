// Golden lint cases shared by the lint, golden and autofix tests.
import lintCases from '../fixtures/lint-cases.json' with { type: 'json' };
import frameCases from '../fixtures/lint-cases-frames.json' with { type: 'json' };

export interface LintCase {
  readonly name: string;
  readonly input: string;
  readonly expected: string;
  readonly rule: string;
  readonly expected_issues?: readonly { readonly rule?: string; readonly line?: number }[];
}

function isLintCaseArray(value: unknown): value is readonly LintCase[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item: unknown) =>
        typeof item === 'object' &&
        item !== null &&
        'name' in item &&
        typeof item.name === 'string' &&
        'input' in item &&
        typeof item.input === 'string' &&
        'expected' in item &&
        typeof item.expected === 'string' &&
        'rule' in item &&
        typeof item.rule === 'string',
    )
  );
}

const rawCases: readonly unknown[] = [...lintCases, ...frameCases];
if (!isLintCaseArray(rawCases)) throw new TypeError('invalid lint-cases JSON');

export const cases: readonly LintCase[] = rawCases;
