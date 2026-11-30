import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import tsParser from '@typescript-eslint/parser';
import { ESLint, Linter, type Rule } from 'eslint';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import ts from 'typescript';
import type { SizeCandidate, SizeRule } from './size-policy.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const settings = new ESLint({ cwd: root });
const sizeRules: readonly SizeRule[] = ['max-lines', 'max-lines-per-function'];

function digest(...parts: string[]): string {
  return crypto.createHash('sha256').update(parts.join('\0')).digest('hex');
}

// Walk the parser's scanner tokens so that context-sensitive literals (including
// template tails and regexes) keep their exact spelling. Skip trivia and JSDoc.
function tokens(node: ts.Node, end = node.end): string[] {
  if (node.getStart() >= end || ts.isJSDoc(node)) return [];
  if (ts.isToken(node)) return [node.getText()];
  return node.getChildren().flatMap((child) => tokens(child, end));
}

function joinTokens(parts: readonly string[]): string {
  let text = '';
  for (const part of parts) {
    if (/[\p{L}\p{N}_$#]$/u.test(text) && /^[\p{L}\p{N}_$#]/u.test(part)) text += ' ';
    text += part;
  }
  return text;
}

function isExpressionWrapper(node: ts.Node) {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
  );
}

function isFunctionArgument(node: ts.Expression): boolean {
  return isExpressionWrapper(node) ? isFunctionArgument(node.expression) : ts.isFunctionLike(node);
}

function argumentText(node: ts.Expression): string {
  if (isFunctionArgument(node)) return '<function>';
  if (ts.isPropertyAccessExpression(node) || ts.isCallExpression(node)) return calleeText(node);
  if (
    ts.isIdentifier(node) ||
    ts.isStringLiteral(node) ||
    ts.isNumericLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node)
  )
    return node.getText();
  return '…';
}

function callTarget(call: ts.CallExpression | ts.NewExpression): string {
  const target = calleeText(call.expression);
  return ts.isNewExpression(call) ? joinTokens(['new', target]) : target;
}

function calleeText(node: ts.Node): string {
  if (ts.isFunctionLike(node)) return '<function>';
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
    const args = node.arguments?.map(argumentText) ?? [];
    const optional = ts.isCallExpression(node) && node.questionDotToken !== undefined ? '?.' : '';
    return `${callTarget(node)}${optional}(${args.join(',')})`;
  }
  if (ts.isToken(node)) return node.getText();
  return joinTokens(
    node
      .getChildren()
      .filter((child) => !ts.isJSDoc(child))
      .map(calleeText),
  );
}

function callRole(node: ts.Node): string | undefined {
  const call = node.parent;
  if (!ts.isCallExpression(call) && !ts.isNewExpression(call)) return undefined;
  const args = call.arguments;
  if (args === undefined) return undefined;
  const index = args.findIndex((arg) => arg === node);
  if (index < 0) return undefined;
  const first = args.find((arg) => !isFunctionArgument(arg));
  const token = first === undefined ? '' : `(${argumentText(first)})`;
  return `${callTarget(call)}${token} argument ${index}`;
}

function isFunction(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return ts.isFunctionLike(node) && 'body' in node;
}

function isBinding(
  node: ts.Node,
): node is
  | ts.VariableDeclaration
  | ts.ParameterDeclaration
  | ts.PropertyAssignment
  | ts.PropertyDeclaration {
  return (
    ts.isVariableDeclaration(node) ||
    ts.isParameter(node) ||
    ts.isPropertyAssignment(node) ||
    ts.isPropertyDeclaration(node)
  );
}

function unwrapped(node: ts.Node): ts.Node {
  let current = node;
  while (isExpressionWrapper(current.parent)) current = current.parent;
  return current;
}

function initializerBinding(expression: ts.Node) {
  const binding = expression.parent;
  return isBinding(binding) && binding.initializer === expression ? binding : undefined;
}

function nameText(name: ts.DeclarationName | undefined): string | undefined {
  return name === undefined ? undefined : joinTokens(tokens(name));
}

function bindingModifiers(node: ts.FunctionLikeDeclaration): string[] {
  if (node.name !== undefined) return [];
  const binding = initializerBinding(unwrapped(node));
  if (binding === undefined) return [];
  // Variable modifiers such as export and declare belong to the enclosing statement.
  const owner =
    ts.isVariableDeclaration(binding) && ts.isVariableDeclarationList(binding.parent)
      ? binding.parent.parent
      : binding;
  return ts.canHaveModifiers(owner) ? (ts.getModifiers(owner) ?? []).map((m) => m.getText()) : [];
}

// Dots qualify namespace, class, binding and object members. A slash starts a
// declaration or callback inside a function. A bound anonymous function uses
// its binding's name once, so e.g. a class-field arrow is A.run.
function qualifiedSymbol(node: ts.Node): string {
  const parts: { name: string; function: boolean }[] = [];
  let current = node;
  while (!ts.isSourceFile(current)) {
    let name: string | undefined;
    const declaration = current;
    const fn = isFunction(declaration);
    if (fn) {
      name =
        nameText(declaration.name) ??
        (ts.isConstructorDeclaration(declaration) ? 'constructor' : undefined);
      if (name === undefined) {
        const expression = unwrapped(current);
        const binding = initializerBinding(expression);
        if (binding !== undefined) {
          name = nameText(binding.name);
          current = binding;
        } else {
          name = callRole(expression) ?? ts.SyntaxKind[current.kind];
        }
      }
    } else if (ts.isClassLike(current) || ts.isModuleDeclaration(current) || isBinding(current)) {
      name = nameText(current.name);
    }
    if (name !== undefined) parts.unshift({ name, function: fn });
    current = current.parent;
  }
  return parts
    .map((part, i) => (i === 0 ? '' : parts[i - 1]?.function === true ? ' / ' : '.') + part.name)
    .join('');
}

function indexFunctionSymbols(source: ts.SourceFile, symbols: Map<ts.Node, string>): void {
  const occurrences = new Map<string, number>();
  function visit(node: ts.Node): void {
    if (isFunction(node) && node.body !== undefined) {
      const base = qualifiedSymbol(node);
      const occurrence = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, occurrence);
      symbols.set(node, occurrence === 1 ? base : `${base} #${occurrence}`);
    }
    // TypeScript visits children in source order, including default parameter initializers.
    ts.forEachChild(node, visit);
  }
  visit(source);
}

function hasNodeMap(
  services: unknown,
): services is { esTreeNodeToTSNodeMap: WeakMap<object, ts.Node> } {
  return (
    typeof services === 'object' &&
    services !== null &&
    'esTreeNodeToTSNodeMap' in services &&
    services.esTreeNodeToTSNodeMap instanceof WeakMap
  );
}

interface Overflow {
  rule: SizeRule;
  node: ts.Node;
  line: number;
  lines: number;
}

function wrapRule(
  rule: SizeRule,
  reports: Overflow[],
  symbols: Map<ts.Node, string>,
): Rule.RuleModule {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- This ESLint entry point exposes the actual built-in rules.
  const builtin = builtinRules.get(rule);
  if (builtin?.meta === undefined) throw new Error(`missing ESLint rule ${rule}`);
  return {
    meta: builtin.meta,
    create(context) {
      const services: unknown = context.sourceCode.parserServices;
      if (!hasNodeMap(services))
        throw new Error('size measurement requires the TypeScript node map');
      const servicesMap = services.esTreeNodeToTSNodeMap;
      if (rule === 'max-lines-per-function') {
        const source = servicesMap.get(context.sourceCode.ast);
        if (source === undefined || !ts.isSourceFile(source))
          throw new Error('missing parser source file');
        indexFunctionSymbols(source, symbols);
      }
      function report(descriptor: Rule.ReportDescriptor): void {
        // max-lines reports a location on the program without a node.
        const estree = 'node' in descriptor ? descriptor.node : context.sourceCode.ast;
        const node = servicesMap.get(estree);
        const lines = descriptor.data?.[rule === 'max-lines' ? 'actual' : 'lineCount'];
        const loc = 'loc' in descriptor ? descriptor.loc : undefined;
        if (node === undefined || typeof lines !== 'number' || loc === undefined)
          throw new Error(`invalid ${rule} descriptor`);
        const line = 'start' in loc ? loc.start.line : loc.line;
        reports.push({ rule, node, lines, line });
      }
      const forwarded = { ...context, report };
      Object.setPrototypeOf(forwarded, context);
      return builtin.create(forwarded);
    },
  };
}

function toCandidates(
  file: string,
  reports: Overflow[],
  symbols: ReadonlyMap<ts.Node, string>,
): SizeCandidate[] {
  return reports
    .sort((a, b) => a.node.getStart() - b.node.getStart())
    .map(({ rule, node, lines, line }) => {
      if (rule === 'max-lines') {
        return {
          rule,
          file,
          symbol: '<file>',
          identity: digest(rule, file, '<file>'),
          lines,
          line,
        };
      }
      const symbol = symbols.get(node);
      if (symbol === undefined || !isFunction(node) || node.body === undefined)
        throw new Error(`expected function in ${file} at ${line}`);
      const header = [...bindingModifiers(node), ...tokens(node, node.body.getStart())].join(' ');
      return { rule, file, symbol, identity: digest(rule, file, symbol, header), lines, line };
    });
}

// ESLint normalizes configured rules to [numeric severity, ...options].
function configuredEntry(config: unknown, rule: SizeRule): Linter.RuleEntry | undefined {
  if (config === undefined) return undefined;
  if (
    typeof config !== 'object' ||
    config === null ||
    !('rules' in config) ||
    typeof config.rules !== 'object' ||
    config.rules === null
  ) {
    throw new Error('ESLint returned a config without rules');
  }
  const entry: unknown = Reflect.get(config.rules, rule);
  if (entry === undefined) return undefined;
  const values: readonly unknown[] = Array.isArray(entry) ? entry : [];
  const [severity, ...options] = values;
  if (severity !== 0 && severity !== 1 && severity !== 2)
    throw new Error(`invalid config for ${rule}`);
  return [severity, ...options];
}

/** Measure source in memory using only the two rules configured for its path. */
export async function measureSource(file: string, text: string): Promise<readonly SizeCandidate[]> {
  const config: unknown = await settings.calculateConfigForFile(file);
  const reports: Overflow[] = [];
  const symbols = new Map<ts.Node, string>();
  const rules: Linter.RulesRecord = {};
  const wrappers: Record<string, Rule.RuleModule> = {};
  for (const rule of sizeRules) {
    const entry = configuredEntry(config, rule);
    if (entry === undefined) continue;
    wrappers[rule] = wrapRule(rule, reports, symbols);
    rules[`size/${rule}`] = entry;
  }
  if (Object.keys(rules).length === 0) return [];
  const messages = new Linter({ cwd: root }).verify(
    text,
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tsParser },
      plugins: { size: { rules: wrappers } },
      rules,
    },
    { filename: file, allowInlineConfig: false },
  );
  if (messages.length > 0) throw new Error(`${file}: ${messages.map((m) => m.message).join('\n')}`);
  return toCandidates(file, reports, symbols);
}
