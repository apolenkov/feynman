import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import { defineConfig } from 'eslint/config';

import { standardEslintConfig } from './standards/eslint.ts';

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

const SOURCE_FILES = ['**/*.ts', '.dependency-cruiser.ts'];
const IMPLEMENTATION_FILES = ['bin/**/*.ts', 'hooks/**/*.ts', 'lib/**/*.ts', 'scripts/**/*.ts'];
const CONFIG_FILES = [
  'eslint.config.ts',
  'knip.ts',
  '.dependency-cruiser.ts',
  'prettier.config.ts',
  'commitlint.config.ts',
];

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
    rules: {
      'max-lines': ['error', { max: MAX_FILE_LINES, skipBlankLines: true, skipComments: true }],
    },
  },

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
