import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { packageManifest } from '../scripts/build-package.ts';

const root = path.resolve(import.meta.dirname, '..');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');

function compile(cwd: string, args: readonly string[]) {
  const result = spawnSync(process.execPath, [tsc, ...args], { cwd, encoding: 'utf8' });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}

// The package exports a lint API through "main". Its declarations must exist in the build
// output and a TypeScript project that imports the package must see real types.
describe('published type declarations', () => {
  it('declares the API behind main so a consumer is type-checked against it', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-types-'));
    t.after(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const build = path.join(dir, 'build');
    const built = compile(root, ['--project', 'tsconfig.build.json', '--outDir', build]);
    assert.equal(built.status, 0, built.output);

    const manifest = packageManifest(root);
    assert.equal(manifest['main'], 'lib/lint/index.js');
    assert.equal(manifest['types'], 'lib/lint/index.d.ts');
    assert.ok(fs.existsSync(path.join(build, 'lib', 'lint', 'index.d.ts')));

    const installed = path.join(dir, 'consumer', 'node_modules', 'feynman');
    fs.mkdirSync(installed, { recursive: true });
    fs.cpSync(path.join(build, 'lib'), path.join(installed, 'lib'), { recursive: true });
    fs.writeFileSync(
      path.join(installed, 'package.json'),
      JSON.stringify({
        name: 'feynman',
        type: 'module',
        main: manifest['main'],
        types: manifest['types'],
      }),
    );
    const consumer = path.join(dir, 'consumer');
    fs.writeFileSync(
      path.join(consumer, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          noEmit: true,
          skipLibCheck: false,
          types: [],
        },
        files: ['ok.ts'],
      }),
    );
    fs.writeFileSync(
      path.join(consumer, 'ok.ts'),
      "import { lint } from 'feynman';\nexport const issues: number = lint('x').issues.length;\n",
    );
    assert.equal(compile(consumer, ['-p', 'tsconfig.json']).status, 0);

    fs.writeFileSync(
      path.join(consumer, 'ok.ts'),
      "import { lint } from 'feynman';\nexport const issues: string = lint('x').issues.length;\n",
    );
    const rejected = compile(consumer, ['-p', 'tsconfig.json']);
    assert.equal(rejected.status, 2);
    assert.match(rejected.output, /TS2322/);
  });
});
