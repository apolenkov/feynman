import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { isRecord } from '../../../scripts/lib/is-record.ts';
import {
  buildPackage,
  type CommandRunner,
  declarationImports,
  packageManifest,
  runCommand,
  stageCompiled,
} from '../../../scripts/release/build-package.ts';
import { makeTempDir, spawnNode } from '../../helpers/test-utils.ts';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');

function compile(cwd: string, args: readonly string[]) {
  const result = spawnNode([tsc, ...args], { cwd });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}

// The package exports a lint API through "main". Its declarations must exist in the build
// output and a TypeScript project that imports the package must see real types.
test('published type declarations: names the .js file where a declaration imports a .ts file', () => {
  assert.equal(
    declarationImports(
      [
        "import type { Issue } from './rules.ts';",
        'export { a } from "../x/y.ts";',
        "export type T = import('./z.ts').Z;",
        "import 'pkg/file.ts';",
        "import './a.json';",
      ].join('\n'),
    ),
    [
      "import type { Issue } from './rules.js';",
      'export { a } from "../x/y.js";',
      "export type T = import('./z.js').Z;",
      "import 'pkg/file.ts';",
      "import './a.json';",
    ].join('\n'),
  );
});

function assertDeclarationsFreeOfTsImports(installed: string): void {
  assert.ok(fs.existsSync(path.join(installed, 'lib', 'lint', 'index.d.ts')));
  assert.equal(fs.existsSync(path.join(installed, 'bin', 'feynman-lint.d.ts')), false);
  for (const name of fs.readdirSync(path.join(installed, 'lib'), {
    recursive: true,
    encoding: 'utf8',
  })) {
    if (name.endsWith('.d.ts')) {
      assert.doesNotMatch(
        fs.readFileSync(path.join(installed, 'lib', name), 'utf8'),
        /(?:from\s+|import\s*\(?\s*)['"]\.[^'"]*\.ts['"]/u,
        `${name} still imports a .ts file`,
      );
    }
  }
}

function writeConsumerTsconfig(consumer: string): void {
  fs.writeFileSync(
    path.join(consumer, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
        noEmit: true,
        incremental: true,
        tsBuildInfoFile: '.consumer.tsbuildinfo',
        skipLibCheck: false,
        types: [],
      },
      files: ['ok.ts'],
    }),
  );
}

function assertConsumerTypecheck(consumer: string): void {
  writeConsumerTsconfig(consumer);
  fs.writeFileSync(
    path.join(consumer, 'ok.ts'),
    "import { lint } from 'feynman';\nexport const issues: number = lint('x').issues.length;\n",
  );
  assert.equal(compile(consumer, ['-p', 'tsconfig.json']).status, 0);
  // The second real compiler invocation reuses the unchanged package declarations.
  assert.ok(fs.existsSync(path.join(consumer, '.consumer.tsbuildinfo')));
  fs.writeFileSync(
    path.join(consumer, 'ok.ts'),
    "import { lint } from 'feynman';\nexport const issues: string = lint('x').issues.length;\n",
  );
  const rejected = compile(consumer, ['-p', 'tsconfig.json']);
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.output, /TS2322/);
}

test('published type declarations: declares the API behind main so a consumer is type-checked against it', (t) => {
  const dir = makeTempDir('feynman-types-');
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const build = path.join(dir, 'build');
  const built = compile(root, ['--project', 'tsconfig.build.json', '--outDir', build]);
  assert.equal(built.status, 0, built.output);
  const manifest = packageManifest(root);
  assert.equal(manifest.main, 'lib/lint/index.js');
  assert.equal(manifest.types, 'lib/lint/index.d.ts');
  assert.ok(fs.existsSync(path.join(build, 'lib', 'lint', 'index.d.ts')));
  const consumer = path.join(dir, 'consumer');
  const installed = path.join(consumer, 'node_modules', 'feynman');
  fs.mkdirSync(installed, { recursive: true });
  stageCompiled(build, installed);
  assertDeclarationsFreeOfTsImports(installed);
  fs.writeFileSync(
    path.join(installed, 'package.json'),
    JSON.stringify({
      name: 'feynman',
      type: 'module',
      main: manifest.main,
      types: manifest.types,
    }),
  );
  assertConsumerTypecheck(consumer);
});

const SYNTHETIC_PACKAGE_JSON = JSON.stringify({
  name: '@test/feynman',
  version: '1.0.0',
  main: 'lib/index.ts',
  bin: { feynman: 'bin/feynman.ts' },
  files: ['lib/', 'bin/'],
});

const SYNTHETIC_BUILD_FILES: readonly (readonly [string, string])[] = [
  ['lib/index.js', 'export {};'],
  ['lib/index.d.ts', "export type { Issue } from './rules.ts';"],
  ['lib/rules.d.ts', 'export interface Issue { id: string }'],
  ['bin/feynman.js', 'bin'],
  ['bin/feynman.d.ts', 'export {};'],
];

function syntheticCompileRunner(fixtureRoot: string): CommandRunner {
  return (command, args, options) => {
    if (command !== 'npx') return runCommand(command, args, options);
    for (const [file, text] of SYNTHETIC_BUILD_FILES) {
      fs.mkdirSync(path.dirname(path.join(fixtureRoot, '.build', file)), { recursive: true });
      fs.writeFileSync(path.join(fixtureRoot, '.build', file), text);
    }
    return { status: 0, signal: null, stdout: '', stderr: '', error: undefined };
  };
}

test('published type declarations: ships in a real tarball the declarations that types names, importable by every TypeScript', (t) => {
  const owned = makeTempDir('feynman-types-tarball-');
  t.after(() => {
    fs.rmSync(owned, { recursive: true, force: true });
  });
  const fixtureRoot = path.join(owned, 'repo');
  const temporaryRoot = path.join(owned, 'tmp');
  fs.mkdirSync(fixtureRoot);
  fs.mkdirSync(temporaryRoot);
  fs.writeFileSync(path.join(fixtureRoot, 'package.json'), SYNTHETIC_PACKAGE_JSON);
  const tarball = buildPackage({
    root: fixtureRoot,
    temporaryRoot,
    runCommand: syntheticCompileRunner(fixtureRoot),
  });
  const read = (entry: string) =>
    runCommand('tar', ['-xOf', tarball, `package/${entry}`], {
      cwd: fixtureRoot,
      env: { ...process.env },
    });
  const manifest: unknown = JSON.parse(read('package.json').stdout);
  assert.ok(isRecord(manifest));
  assert.deepEqual([manifest.main, manifest.types], ['lib/index.js', 'lib/index.d.ts']);
  assert.equal(read('lib/index.d.ts').stdout, "export type { Issue } from './rules.js';");
  assert.equal(read('lib/rules.d.ts').status, 0);
  assert.notEqual(read('bin/feynman.d.ts').status, 0);
});
