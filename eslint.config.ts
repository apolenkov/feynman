import fs from 'node:fs';

import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import type { Rule } from 'eslint';
import { defineConfig } from 'eslint/config';
import * as eslintInternal from 'eslint/use-at-your-own-risk';

import { standardEslintConfig } from './standards/eslint.ts';

interface LocalMutationException {
  readonly file: string;
  readonly owner: string;
  readonly reason: string;
  readonly test: string;
}

interface SyntaxSelector {
  readonly selector: string;
  readonly message: string;
}

const MAX_FILE_LINES = 300;
const NAMED_EXPORT = { selector: 'ExportDefaultDeclaration', message: 'Use a named export.' };
const NAMED_COLOR = {
  selector:
    ':matches(FunctionDeclaration, ArrowFunctionExpression) Literal[value=/^#[0-9a-fA-F]{3,8}$/]',
  message: 'Use a named constant for colors.',
};
const EXIT_CODE_ONLY_IN_MAIN = {
  selector:
    "AssignmentExpression[left.object.name='process'][left.property.name='exitCode']:not(FunctionDeclaration[id.name=/main$/i] *)",
  message: 'Set process.exitCode only in a function whose name ends in main.',
};
const NO_DYNAMIC_IMPORT = {
  selector: 'ImportExpression',
  message: 'Core dependencies must be static so architecture checks can inspect them.',
};
const MUTATOR_METHODS =
  '/^(copyWithin|fill|pop|push|reverse|shift|sort|splice|unshift|set|add|delete|clear|update)$/';

// Local mutation in implementation code is an exception reviewed in local-mutation-exceptions.json.
// The rule is built-in no-restricted-syntax under its own name so exceptions cannot weaken lib rules.
const LOCAL_MUTATION_SELECTORS: readonly SyntaxSelector[] = Object.freeze(
  [
    { selector: "VariableDeclaration[kind='let'] > VariableDeclarator", message: 'let' },
    { selector: "VariableDeclaration[kind='var'] > VariableDeclarator", message: 'var' },
    { selector: 'AssignmentExpression', message: 'assignment' },
    { selector: 'UpdateExpression', message: 'increment or decrement' },
    { selector: "UnaryExpression[operator='delete']", message: 'delete' },
    {
      selector: `CallExpression[callee.type='MemberExpression'][callee.computed=false][callee.property.name=${MUTATOR_METHODS}]`,
      message: 'mutator call',
    },
    {
      selector: `CallExpression[callee.type='MemberExpression'][callee.computed=true][callee.property.value=${MUTATOR_METHODS}]`,
      message: 'mutator call',
    },
  ].map(({ selector, message }) =>
    Object.freeze({
      selector,
      message: `Local mutation (${message}) needs a reviewed exception; see CONTRIBUTING.md.`,
    }),
  ),
);

const SOURCE_FILES = ['**/*.ts', '.dependency-cruiser.ts'];
const IMPLEMENTATION_FILES = ['bin/**/*.ts', 'hooks/**/*.ts', 'lib/**/*.ts', 'scripts/**/*.ts'];
const CONFIG_FILES = [
  'eslint.config.ts',
  'knip.ts',
  '.dependency-cruiser.ts',
  'prettier.config.ts',
  'commitlint.config.ts',
];

function isRuleModule(value: unknown): value is Rule.RuleModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    'create' in value &&
    typeof value.create === 'function'
  );
}

function loadNoRestrictedSyntaxRule(): Rule.RuleModule {
  // Reflect avoids the deprecated named export while keeping the exact built-in rule.
  const rules: unknown = Reflect.get(eslintInternal, 'builtinRules');
  const rule: unknown = rules instanceof Map ? rules.get('no-restricted-syntax') : undefined;
  if (!isRuleModule(rule)) throw new Error('ESLint built-in no-restricted-syntax rule is absent.');
  return rule;
}

function readStringField(record: Readonly<Record<string, unknown>>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`local-mutation-exceptions.json entry has invalid "${key}" field.`);
  }
  return value;
}

function parseExceptionEntry(value: unknown): LocalMutationException {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('local-mutation-exceptions.json entry must be an object.');
  }
  const record: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(value));
  return Object.freeze({
    file: readStringField(record, 'file'),
    owner: readStringField(record, 'owner'),
    reason: readStringField(record, 'reason'),
    test: readStringField(record, 'test'),
  });
}

function loadLocalMutationExceptions(): readonly LocalMutationException[] {
  const raw = fs.readFileSync(new URL('./local-mutation-exceptions.json', import.meta.url), 'utf8');
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('local-mutation-exceptions.json must be an array.');
  return Object.freeze(parsed.map(parseExceptionEntry));
}

function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function ownerDescendantFilter(owners: readonly string[]): string {
  const pattern = `^(${owners.map(escapeRegExp).join('|')})$`;
  return [
    `Program > FunctionDeclaration[id.name=/${pattern}/] *`,
    `Program > ExportNamedDeclaration > FunctionDeclaration[id.name=/${pattern}/] *`,
    `Program > VariableDeclaration > VariableDeclarator[id.name=/${pattern}/][init.type=/^(ArrowFunctionExpression|FunctionExpression)$/] *`,
    `Program > ExportNamedDeclaration > VariableDeclaration > VariableDeclarator[id.name=/${pattern}/][init.type=/^(ArrowFunctionExpression|FunctionExpression)$/] *`,
  ].join(', ');
}

function localMutationSelectorsForOwners(owners: readonly string[]): readonly SyntaxSelector[] {
  if (owners.length === 0) return LOCAL_MUTATION_SELECTORS;
  const filter = ownerDescendantFilter(owners);
  return LOCAL_MUTATION_SELECTORS.map(({ selector, message }) => ({
    selector: `${selector}:not(${filter})`,
    message,
  }));
}

export function localMutationRuleForOwners(
  owners: readonly string[],
): ['error', ...SyntaxSelector[]] {
  return ['error', ...localMutationSelectorsForOwners(owners)];
}

export const LOCAL_MUTATION_EXCEPTIONS: readonly LocalMutationException[] =
  loadLocalMutationExceptions();

export const NO_LOCAL_MUTATION_RULE = loadNoRestrictedSyntaxRule();

const LOCAL_MUTATION_FILE_OVERRIDES = Array.from(
  new Set(LOCAL_MUTATION_EXCEPTIONS.map((entry) => entry.file)),
).map((file) => {
  const owners = LOCAL_MUTATION_EXCEPTIONS.filter((entry) => entry.file === file).map(
    (entry) => entry.owner,
  );
  return {
    files: [file],
    ignores: ['**/*.d.ts'],
    rules: {
      'feynman/no-local-mutation': localMutationRuleForOwners(owners),
    },
  };
});

export default defineConfig([
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'coverage/**',
      '.build/**',
      'feynman-rules-workspace/**',
      'eval/**',
      'evals/**',
      '.worktrees/**',
      'standards/**',
    ],
  },

  ...standardEslintConfig({
    rootDir: import.meta.dirname,
    configFiles: CONFIG_FILES,
  }),

  // Reject any eslint-comment directives if inline config is ever evaluated.
  comments.recommended,

  {
    files: SOURCE_FILES,
    rules: {
      // Stricter than the shared standard: forbid all Cyrillic in comments.
      'sonarjs/comment-regex': [
        'error',
        {
          regularExpression: '[\\u0400-\\u04FF]',
          message: 'Comments must be in English: move Russian text out of the comment.',
        },
      ],
      '@typescript-eslint/no-unsafe-type-assertion': 'error',
      '@typescript-eslint/strict-boolean-expressions': [
        'error',
        {
          allowAny: false,
          allowString: true,
          allowNumber: true,
          allowNullableObject: true,
          allowNullableBoolean: false,
          allowNullableString: false,
          allowNullableNumber: false,
        },
      ],
      '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',
      '@typescript-eslint/prefer-readonly': 'error',
      '@typescript-eslint/prefer-for-of': 'error',
      '@typescript-eslint/no-confusing-void-expression': 'error',
      '@typescript-eslint/no-misused-spread': 'error',
      '@typescript-eslint/no-unnecessary-boolean-literal-compare': 'error',
    },
  },

  {
    files: IMPLEMENTATION_FILES,
    ignores: ['**/*.d.ts'],
    plugins: {
      feynman: {
        rules: {
          'no-local-mutation': NO_LOCAL_MUTATION_RULE,
        },
      },
    },
    rules: {
      'max-lines': ['error', { max: MAX_FILE_LINES, skipBlankLines: true, skipComments: true }],
      'feynman/no-local-mutation': ['error', ...LOCAL_MUTATION_SELECTORS],
    },
  },

  ...LOCAL_MUTATION_FILE_OVERRIDES,

  {
    // Only a main function outside lib sets the exit code; lib cannot reach process.
    files: ['bin/**/*.ts', 'hooks/**/*.ts', 'scripts/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', NAMED_EXPORT, NAMED_COLOR, EXIT_CODE_ONLY_IN_MAIN],
    },
  },

  {
    files: ['lib/**/*.ts'],
    rules: {
      '@typescript-eslint/prefer-readonly-parameter-types': [
        'error',
        { ignoreInferredTypes: true },
      ],
      // Core modules can depend only on statically visible sibling core modules.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!\\./[\\w-]+\\.ts$|\\.\\./(?:lint|state)/[\\w-]+\\.ts$)',
              message: 'Core imports must stay within lib; put I/O in an adapter.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        'process',
        'console',
        'fetch',
        'require',
        'globalThis',
        'global',
      ],
      'no-restricted-syntax': ['error', NAMED_EXPORT, NAMED_COLOR, NO_DYNAMIC_IMPORT],
    },
  },
]);
