import fs from 'node:fs';

import type { Rule, Scope } from 'eslint';
import { defineConfig } from 'eslint/config';
import * as eslintInternal from 'eslint/use-at-your-own-risk';
import sonarjs from 'eslint-plugin-sonarjs';

import { standardEslintConfig } from './standards/eslint.ts';
import { layoutConfig } from './standards/layout.ts';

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
export const MUTATION_OWNERS_SETTING = 'feynman/mutation-owners';
export const LOCAL_MUTATION_SELECTORS: readonly SyntaxSelector[] = Object.freeze(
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
const IMPLEMENTATION_FILES = [
  'bin/**/*.ts',
  'evals/**/*.ts',
  'hooks/**/*.ts',
  'lib/**/*.ts',
  'scripts/**/*.ts',
];
const CONFIG_FILES = [
  'eslint.config.ts',
  'knip.ts',
  '.dependency-cruiser.ts',
  'prettier.config.ts',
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

function isFunctionNode(node: Rule.Node): boolean {
  return /^(?:ArrowFunctionExpression|FunctionDeclaration|FunctionExpression)$/.test(node.type);
}

function readField(value: unknown, field: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, field) : undefined;
}

// Identifiers carry `name`; quoted and numeric keys carry `value`.
function identifierName(key: unknown): string {
  const name = readField(key, 'name') ?? readField(key, 'value');
  return typeof name === 'string' || typeof name === 'number' ? String(name) : '';
}

function isRuleNode(value: unknown): value is Rule.Node {
  return typeof value === 'object' && value !== null && 'type' in value && 'parent' in value;
}

function nodeType(node: unknown): string {
  return String(readField(node, 'type'));
}

const MEMBER = /^(?:MethodDefinition|Property|PropertyDefinition)$/;
const MEMBER_HOLDER = /^(?:ClassBody|ClassExpression|ObjectExpression|TS\w+Expression)$/;
const NAMED_HOLDER = /^(?:ClassDeclaration|VariableDeclarator)$/;

// `Other#run` for a method, property or accessor, so it never equals a plain function name.
function memberPath(node: unknown): string {
  const type = nodeType(node);
  if (NAMED_HOLDER.test(type)) return identifierName(readField(node, 'id'));
  const parent = readField(node, 'parent');
  if (MEMBER.test(type)) return `${memberPath(parent)}#${identifierName(readField(node, 'key'))}`;
  return MEMBER_HOLDER.test(type) ? memberPath(parent) : '';
}

// A plain name is reserved for the module level or a function body; other blocks add `{}`.
function declaredName(declaration: unknown, name: string): string {
  const parent = readField(declaration, 'parent');
  if (nodeType(parent) === 'ExportNamedDeclaration') return declaredName(parent, name);
  const inFunction = nodeType(readField(parent, 'parent')).includes('Function');
  return nodeType(parent) === 'Program' || inFunction ? name : `{}${name}`;
}

// The name a function is declared or stored under; anonymous callbacks have none.
function functionName(node: Rule.Node): string {
  const own = identifierName(readField(node, 'id'));
  if (node.type === 'FunctionDeclaration') return declaredName(node, own);
  const { parent } = node;
  if (nodeType(parent) === 'VariableDeclarator') {
    return declaredName(readField(parent, 'parent'), identifierName(readField(parent, 'id')));
  }
  if (MEMBER.test(nodeType(parent))) return memberPath(parent);
  return own === '' ? '' : `#${own}`;
}

// Named functions around a node from the module level inwards, for example `createSettler.settle`.
function ownerPath(node: Rule.Node): readonly string[] {
  if (node.type === 'Program') return [];
  const name = isFunctionNode(node) ? functionName(node) : '';
  return [...ownerPath(node.parent), ...(name === '' ? [] : [name])];
}

function isRuleContext(value: unknown): value is Rule.RuleContext {
  return typeof value === 'object' && value !== null && 'report' in value && 'options' in value;
}

const LOOP_REGION =
  /^(?:ForStatement|ForInStatement|ForOfStatement|WhileStatement|DoWhileStatement)$/;
const FUNCTION_BLOCK = /^(?:ArrowFunctionExpression|FunctionDeclaration|FunctionExpression)$/;

// A mutation belongs to a loop when a loop owns it: its header, its test or its body.
function insideLoop(node: Rule.Node): boolean {
  if (node.type === 'Program') return false;
  return LOOP_REGION.test(node.parent.type) || insideLoop(node.parent);
}

// The simple name a mutation acts on: `i` in `i++`, `rows` in `rows.push()`,
// `state` in `state.a = 1`. Anything without such a name stays reported.
function mutationRoot(node: unknown): string | undefined {
  const type = nodeType(node);
  if (type === 'Identifier') {
    const name = readField(node, 'name');
    return typeof name === 'string' ? name : undefined;
  }
  if (type === 'MemberExpression') return mutationRoot(readField(node, 'object'));
  if (type === 'ChainExpression' || type === 'TSNonNullExpression') {
    return mutationRoot(readField(node, 'expression'));
  }
  return undefined;
}

// The field path from each reported node kind down to what it mutates.
const MUTATION_TARGET_FIELDS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  VariableDeclarator: Object.freeze(['id']),
  AssignmentExpression: Object.freeze(['left']),
  UpdateExpression: Object.freeze(['argument']),
  UnaryExpression: Object.freeze(['argument']),
  CallExpression: Object.freeze(['callee', 'object']),
});

function mutationName(node: Rule.Node): string | undefined {
  const fields = MUTATION_TARGET_FIELDS[node.type];
  if (fields === undefined) return undefined;
  if (node.type === 'UnaryExpression' && node.operator !== 'delete') return undefined;
  return mutationRoot(fields.reduce<unknown>((value, field) => readField(value, field), node));
}

function lookupVariable(scope: Scope.Scope, name: string): Scope.Variable | undefined {
  const found = scope.set.get(name);
  if (found !== undefined) return found;
  return scope.upper === null ? undefined : lookupVariable(scope.upper, name);
}

// A binding is function-local when its scope chain reaches a function before
// the module; module-level, imported, parameter and global bindings never do.
function declaredInFunction(scope: Scope.Scope): boolean {
  const block = nodeType(scope.block);
  if (FUNCTION_BLOCK.test(block)) return true;
  if (block === 'Program') return false;
  return scope.upper !== null && declaredInFunction(scope.upper);
}

// The value shapes through which a function obtains a mutable object of its own.
const OWN_VALUE = /^(?:ArrayExpression|ObjectExpression|NewExpression)$/;
const VALUE_WRAPPER = /^(?:ChainExpression|ParenthesizedExpression|TS\w+Expression)$/;

function createdOwnValue(init: unknown): boolean {
  let value = init;
  while (VALUE_WRAPPER.test(nodeType(value))) value = readField(value, 'expression');
  return OWN_VALUE.test(nodeType(value));
}

// Whether the node rebinds the named variable itself: a `let` or `var`
// declaration, `total += x` or `i++`. Property writes and mutator calls reach
// through the binding to the object it points at, so that object must have
// been created by the function rather than received from a caller.
function rebindsOwnName(node: Rule.Node, definition: Scope.Definition): boolean {
  const kind = readField(readField(definition, 'parent'), 'kind');
  if (kind !== 'let' && kind !== 'var') return false;
  if (node.type === 'AssignmentExpression') return node.left.type === 'Identifier';
  if (node.type === 'UpdateExpression') return node.argument.type === 'Identifier';
  return node.type === 'VariableDeclarator';
}

// Inside a loop the rule accepts only state the function itself created:
// reassigning its own `let` or `var` binding (a cursor or counter) and mutating
// an object or array whose literal or `new` value the function declared (an
// accumulator, also from its anonymous callbacks). The object a mutation
// reaches must not belong to anyone else: a parameter, a loop element of a
// caller's collection, an alias of a caller's value or a module-level binding
// stays reported until a reviewed entry names the owning function.
function isLoopLocalMutation(context: Rule.RuleContext, node: Rule.Node): boolean {
  if (!insideLoop(node)) return false;
  const name = mutationName(node);
  const scope = context.sourceCode.getScope(node);
  const variable = name === undefined ? undefined : lookupVariable(scope, name);
  const definition = variable?.defs[0];
  if (definition?.type !== 'Variable') return false;
  if (!declaredInFunction(variable?.scope ?? scope)) return false;
  return (
    rebindsOwnName(node, definition) ||
    createdOwnValue(readField(readField(definition, 'node'), 'init'))
  );
}

// Runs no-restricted-syntax and drops a report only when its exact owner path is listed for the file.
function loadLocalMutationRule(): Rule.RuleModule {
  const rule = loadNoRestrictedSyntaxRule();
  return {
    ...rule,
    create(context): Rule.RuleListener {
      const owners: unknown = context.settings[MUTATION_OWNERS_SETTING];
      const allowed = new Set<unknown>(Array.isArray(owners) ? owners : []);
      const report = (descriptor: Rule.ReportDescriptor): void => {
        const node: unknown = 'node' in descriptor ? descriptor.node : undefined;
        if (
          isRuleNode(node) &&
          (allowed.has(ownerPath(node).join('.')) || isLoopLocalMutation(context, node))
        )
          return;
        context.report(descriptor);
      };
      const filtered: unknown = Object.create(context, { report: { value: report } });
      if (!isRuleContext(filtered)) throw new Error('ESLint rule context is unavailable.');
      return rule.create(filtered);
    },
  };
}

export const LOCAL_MUTATION_EXCEPTIONS: readonly LocalMutationException[] =
  loadLocalMutationExceptions();

export const NO_LOCAL_MUTATION_RULE = loadLocalMutationRule();

// Runs beside the shared sonarjs/comment-regex under its own name, so the shared rule stays as it is.
function loadCommentRule(): Rule.RuleModule {
  const rule: unknown = sonarjs.rules['comment-regex'];
  if (!isRuleModule(rule)) throw new Error('eslint-plugin-sonarjs comment-regex rule is absent.');
  return rule;
}

const FEYNMAN_PLUGIN = {
  rules: { 'no-local-mutation': NO_LOCAL_MUTATION_RULE, 'english-comments': loadCommentRule() },
};

const LOCAL_MUTATION_FILE_OVERRIDES = Array.from(
  new Set(LOCAL_MUTATION_EXCEPTIONS.map((entry) => entry.file)),
).map((file) => {
  const owners = LOCAL_MUTATION_EXCEPTIONS.filter((entry) => entry.file === file).map(
    (entry) => entry.owner,
  );
  return {
    files: [file],
    settings: { [MUTATION_OWNERS_SETTING]: owners },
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
      '.worktrees/**',
    ],
  },

  ...layoutConfig({ rootDir: import.meta.dirname }),
  ...standardEslintConfig({
    rootDir: import.meta.dirname,
    configFiles: CONFIG_FILES,
  }),

  {
    files: SOURCE_FILES,
    // The copy of the shared standard follows its own rules and is pinned by its hash.
    ignores: ['standards/**'],
    plugins: { feynman: FEYNMAN_PLUGIN },
    rules: {
      // Stricter than the shared standard: no allow-cyrillic marker permits Cyrillic in comments.
      'feynman/english-comments': [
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
      '@typescript-eslint/prefer-readonly': 'error',
    },
  },

  {
    files: IMPLEMENTATION_FILES,
    ignores: ['**/*.d.ts'],
    plugins: { feynman: FEYNMAN_PLUGIN },
    rules: {
      'max-lines': ['error', { max: MAX_FILE_LINES, skipBlankLines: true, skipComments: true }],
      'feynman/no-local-mutation': ['error', ...LOCAL_MUTATION_SELECTORS],
    },
  },

  ...LOCAL_MUTATION_FILE_OVERRIDES,

  {
    // Only a main function outside lib sets the exit code; lib cannot reach process.
    files: ['bin/**/*.ts', 'evals/**/*.ts', 'hooks/**/*.ts', 'scripts/**/*.ts'],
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
              // Sibling modules, the lint subfolders, their parent and the state core.
              regex:
                '^(?!\\./(?:(?:checks|fix|syntax)/)?[\\w-]+\\.ts$|\\.\\./(?:(?:checks|fix|syntax|lint|state)/)?[\\w-]+\\.ts$)',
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
