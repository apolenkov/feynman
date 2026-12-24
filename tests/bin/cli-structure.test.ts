// tests/bin/cli-structure.test.ts — structural guard for bin/feynman.ts.
// Asserts that the entrypoint stays a slim dispatcher:
//   • line count at or below 120
//   • no inline `function cmd…` declaration (command bodies must be imported)
// Uses node:test + node:assert/strict.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import ts from 'typescript';

const REPO_DIR = path.resolve(import.meta.dirname, '..', '..');
const ENTRYPOINT = path.join(REPO_DIR, 'bin', 'feynman.ts');
const COMMANDS_DIR = path.join(REPO_DIR, 'bin', 'commands');
const ADAPTERS_DIR = path.join(REPO_DIR, 'bin', 'adapters');
const STATE_CORE_DIR = path.join(REPO_DIR, 'lib', 'state');
const LINE_CAP = 120;

const content = fs.readFileSync(ENTRYPOINT, 'utf8');
const lines = content.split('\n');

function nodeSpecifier(node: ts.Node): ts.Expression | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    return node.arguments[0];
  }
  return undefined;
}

function collectRelativeDependencies(file: string, known: ReadonlySet<string>): string[] {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const dependencies: string[] = [];
  function visit(node: ts.Node): void {
    const specifier = nodeSpecifier(node);
    if (specifier && ts.isStringLiteral(specifier) && specifier.text.startsWith('.')) {
      const target = path.resolve(path.dirname(file), specifier.text);
      if (known.has(target)) dependencies.push(target);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return dependencies;
}

function assertAcyclic(
  file: string,
  graph: ReadonlyMap<string, readonly string[]>,
  state: Readonly<{ done: Set<string>; ancestors: readonly string[] }>,
): void {
  assert.ok(
    !state.ancestors.includes(file),
    `Circular dependency: ${[...state.ancestors, file].map((entry) => path.relative(REPO_DIR, entry)).join(' -> ')}`,
  );
  if (state.done.has(file)) return;
  const nextAncestors = [...state.ancestors, file];
  for (const dependency of graph.get(file) ?? []) {
    assertAcyclic(dependency, graph, { done: state.done, ancestors: nextAncestors });
  }
  state.done.add(file);
}

test('cli-structure guard: bin/feynman.ts: has no circular relative module dependencies in first-party code', () => {
  const files = ['bin', 'hooks', 'lib', 'scripts', 'evals/runner'].flatMap((directory) =>
    fs
      .readdirSync(path.join(REPO_DIR, directory), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.ts'))
      .map((name) => path.join(REPO_DIR, directory, name)),
  );
  const known = new Set(files);
  const graph = new Map(files.map((file) => [file, collectRelativeDependencies(file, known)]));
  const done = new Set<string>();
  for (const file of files) assertAcyclic(file, graph, { done, ancestors: [] });
  assert.equal(done.size, files.length);
});

test(`cli-structure guard: bin/feynman.ts: is at or below ${String(LINE_CAP)} lines`, () => {
  assert.ok(
    lines.length <= LINE_CAP,
    `bin/feynman.ts has ${String(lines.length)} lines — exceeds the ${String(LINE_CAP)}-line cap. Move command bodies to bin/commands/*.`,
  );
});

test('cli-structure guard: bin/feynman.ts: contains no inline `function cmd` declaration', () => {
  const hasInline = content.includes('function cmd');
  assert.ok(
    !hasInline,
    'bin/feynman.ts contains an inline `function cmd…` declaration. Command bodies must be imported from bin/commands/*, not defined in the entrypoint.',
  );
});

test('cli-structure guard: bin/feynman.ts: keeps command modules independent of one another', () => {
  const commandFiles = fs.readdirSync(COMMANDS_DIR).filter((name) => name.endsWith('.ts'));
  for (const file of commandFiles) {
    const source = fs.readFileSync(path.join(COMMANDS_DIR, file), 'utf8');
    assert.doesNotMatch(
      source,
      /from\s+['"]\.\/[^'"]+['"]/,
      `${file} imports a sibling command. Extract shared code to bin/cli or an adapter instead.`,
    );
  }
});

test('cli-structure guard: bin/feynman.ts: keeps adapters outside command orchestration', () => {
  for (const file of fs.readdirSync(ADAPTERS_DIR).filter((name) => name.endsWith('.ts'))) {
    const source = fs.readFileSync(path.join(ADAPTERS_DIR, file), 'utf8');
    assert.doesNotMatch(
      source,
      /from\s+['"]\.\.\/commands\//,
      `${file} imports a command. Adapters must not depend on application orchestration.`,
    );
  }
});

test('cli-structure guard: bin/feynman.ts: keeps the state core free of filesystem dependencies', () => {
  for (const file of fs.readdirSync(STATE_CORE_DIR).filter((name) => name.endsWith('.ts'))) {
    const source = fs.readFileSync(path.join(STATE_CORE_DIR, file), 'utf8');
    assert.doesNotMatch(
      source,
      /from\s+['"]node:\s*(?:fs|path|os)['"]/,
      `${file} is state core and must not access Codex or the filesystem directly.`,
    );
  }
});
