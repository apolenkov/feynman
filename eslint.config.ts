import tsPlugin from '@typescript-eslint/eslint-plugin';
import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import security from 'eslint-plugin-security';
import sonarjs from 'eslint-plugin-sonarjs';
import { builtinRules } from 'eslint/use-at-your-own-risk';

// Size gate for implementation code. Tests and generated files stay outside.
// A reviewed exception is an eslint-disable-next-line directive above the
// function, or an eslint-disable directive at the top of the file, with its
// reason and protecting test after `--`.
export const SIZE_RULES = {
  'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
  'max-lines-per-function': [
    'error',
    { max: 50, skipBlankLines: true, skipComments: true, IIFEs: true },
  ],
};

export const SIZE_RULE_FILES = ['bin/**/*.ts', 'hooks/**/*.ts', 'lib/**/*.ts', 'scripts/**/*.ts'];

const MUTATOR_METHODS =
  '/^(copyWithin|fill|pop|push|reverse|shift|sort|splice|unshift|set|add|delete|clear|update)$/';

// Local mutation in implementation code is an exception. A retained owner is
// wrapped in an eslint-disable/eslint-enable pair for this rule, with its
// reason and protecting test after `--`. The rule is the built-in
// no-restricted-syntax under its own name, so these directives cannot switch
// off the dynamic-import restriction in lib.
export const LOCAL_MUTATION_SELECTORS = [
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
].map(({ selector, message }) => ({
  selector,
  message: `Local mutation (${message}) needs a reviewed exception; see CONTRIBUTING.md.`,
}));

export default [
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },

  // Every directive names its reason; a disable has its enable.
  comments.recommended,
  {
    rules: {
      '@eslint-community/eslint-comments/require-description': [
        'error',
        { ignore: ['eslint-enable'] },
      ],
      '@eslint-community/eslint-comments/disable-enable-pair': ['error', { allowWholeFile: false }],
    },
  },

  // Ignores
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'coverage/**',
      '.build/**',
      'feynman-rules-workspace/**',
      'eval/**',
      'evals/**',
      'commitlint.config.ts',
      'eslint.config.ts',
      '.worktrees/**',
    ],
  },

  // These opinionated presets are part of the recorded project contract.
  // Lockfile updates must review changes to the effective rule set.
  ...['flat/strict-type-checked', 'flat/stylistic-type-checked'].flatMap((name) => {
    const preset = tsPlugin.configs[name];
    const configs = Array.isArray(preset) ? preset : [preset];
    return configs.map((config) => ({
      ...config,
      files: ['**/*.ts', '.dependency-cruiser.ts'],
    }));
  }),

  // Override: restrict linting to project source globs only
  {
    files: ['**/*.ts', '.dependency-cruiser.ts'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { security, sonarjs },
    rules: {
      'no-param-reassign': ['error', { props: true }],
      // Comments are in English: Cyrillic is an error unless the comment carries an
      // allow-cyrillic: "<quoted text>" -- <reason> exception for quoted Russian text.
      'sonarjs/comment-regex': [
        'error',
        {
          regularExpression:
            '^(?![\\s\\S]*allow-cyrillic: "[^"\\n]*\\S[^"\\n]*"\\s*(?:--|—|–|:)\\s*\\S[^\\n]*\\S)[\\s\\S]*[\\u0400-\\u04FF]',
          message:
            'Comments must be in English; Cyrillic is allowed only with an allow-cyrillic: "<quote>" -- <reason> exception.',
        },
      ],
      // Reject bidi spoofing, command injection, dynamic eval and weak random bytes.
      'security/detect-bidi-characters': 'error',
      'security/detect-child-process': 'error',
      'security/detect-eval-with-expression': 'error',
      'security/detect-pseudoRandomBytes': 'error',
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
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: false },
      ],
      '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',
      '@typescript-eslint/prefer-readonly': 'error',
      '@typescript-eslint/prefer-for-of': 'error',
      '@typescript-eslint/no-confusing-void-expression': 'error',
      '@typescript-eslint/no-misused-spread': 'error',
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        {
          allowNumber: true,
          allowAny: false,
          allowBoolean: false,
          allowNullish: false,
          allowRegExp: false,
          allowNever: false,
        },
      ],
      '@typescript-eslint/no-unnecessary-boolean-literal-compare': 'error',
      // Underscore-prefixed identifiers are intentional "unused" markers;
      // unused catch bindings (`catch (e) {}`) are an accepted pattern.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none',
        },
      ],
    },
  },
  {
    files: ['bin/**/*.ts', 'hooks/**/*.ts', 'scripts/**/*.ts', 'lib/**/*.ts'],
    rules: { '@typescript-eslint/explicit-module-boundary-types': 'error' },
  },
  {
    files: SIZE_RULE_FILES,
    ignores: ['**/*.d.ts'],
    plugins: {
      feynman: { rules: { 'no-local-mutation': builtinRules.get('no-restricted-syntax') } },
    },
    rules: { ...SIZE_RULES, 'feynman/no-local-mutation': ['error', ...LOCAL_MUTATION_SELECTORS] },
  },
  {
    // Only a main function outside lib sets the exit code; lib cannot reach process.
    files: ['bin/**/*.ts', 'hooks/**/*.ts', 'scripts/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "AssignmentExpression[left.object.name='process'][left.property.name='exitCode']:not(FunctionDeclaration[id.name=/main$/i] *)",
          message: 'Set process.exitCode only in a function whose name ends in main.',
        },
      ],
    },
  },
  {
    files: ['tests/**/*.ts'],
    rules: {
      // node:test owns test registration and reports rejected test callbacks.
      // Other promises, including asynchronous test helpers, must be handled.
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          allowForKnownSafeCalls: [
            { from: 'package', package: 'node:test', name: ['describe', 'it', 'test'] },
          ],
        },
      ],
    },
  },
  {
    files: ['lib/**/*.ts'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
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
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ImportExpression',
          message: 'Core dependencies must be static so architecture checks can inspect them.',
        },
      ],
    },
  },
];
