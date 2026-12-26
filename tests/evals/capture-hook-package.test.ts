import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import type { HookTrustRunner } from '../../evals/runner/delivery/app-server.ts';
import { setupHook } from '../../evals/runner/delivery/hook.ts';
import type { IsolatedHome } from '../../evals/runner/delivery/setup.ts';
import { type EvaluationCommandRunner, runEvaluationCommand } from '../../evals/runner/evaluate.ts';
import { packageManifest, stageCompiled } from '../../scripts/release/build-package.ts';
import { parseJsonObject } from '../helpers/assertions.ts';
import { wrappedHookCommand, writeHookInstall } from '../helpers/evals/ascii-hook-install.ts';
import { makeTempDir, spawnNode, spawnNodeHook } from '../helpers/test-utils.ts';

const root = path.resolve(import.meta.dirname, '..', '..');

interface HookPaths {
  readonly packageRoot: string;
  readonly output: string;
  readonly home: IsolatedHome;
}

/** The layout of a real run: the package lies in artifact/package, compiled to .js files. */
function stagePackage(scratch: string, packageRoot: string): void {
  const build = path.join(scratch, 'build');
  const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  const args = [tsc, '--project', path.join(root, 'tsconfig.build.json'), '--outDir', build];
  const compiled = spawnNode(args, { cwd: root });
  assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
  stageCompiled(build, packageRoot);
  fs.cpSync(path.join(root, 'rules'), path.join(packageRoot, 'rules'), { recursive: true });
  fs.writeFileSync(
    path.join(packageRoot, 'package.json'),
    JSON.stringify(packageManifest(root), null, 2),
  );
}

function hookPaths(scratch: string): HookPaths {
  const home = path.join(scratch, 'home');
  const codexHome = path.join(home, '.codex');
  const output = path.join(scratch, 'output');
  const packageRoot = path.join(home, 'artifact', 'package');
  for (const directory of [codexHome, output, packageRoot]) {
    fs.mkdirSync(directory, { recursive: true });
  }
  const environment = { PATH: process.env.PATH, HOME: home, CODEX_HOME: codexHome };
  return { packageRoot, output, home: { arm: 'hook', home, codexHome, environment } };
}

const trustEveryHook: HookTrustRunner = (environment) => {
  const command = wrappedHookCommand(String(environment.CODEX_HOME));
  const hooks = [{ eventName: 'sessionStart', command, trustStatus: 'trusted' }];
  const verified = { data: [{ hooks }] };
  return Promise.resolve({ status: 0, stdout: '', stderr: '', initial: verified, verified });
};

async function installWrapper(paths: HookPaths, runner: EvaluationCommandRunner) {
  const { home, ...rest } = paths;
  return await setupHook({ root, ...rest }, home, { runner, trustHooks: trustEveryHook });
}

function runInstalledHook(command: string, environment: Readonly<NodeJS.ProcessEnv>) {
  const input = JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' });
  return spawnNodeHook(command, {
    env: { ...environment },
    input,
  });
}

test('packaged hook capture: the adapter copy in the isolated home runs the installed hook', async () => {
  const scratch = makeTempDir('feynman capture package-');
  try {
    const paths = hookPaths(scratch);
    stagePackage(scratch, paths.packageRoot);
    const wrapper = await installWrapper(paths, runEvaluationCommand);
    const { environment } = paths.home;
    const direct = runInstalledHook(wrapper.originalCommand, environment);
    assert.equal(direct.status, 0, direct.stderr);
    assert.notEqual(direct.stdout, '');

    const capturePath = path.join(paths.output, 'capture.json');
    const captured = runInstalledHook(wrapper.wrappedCommand, {
      ...environment,
      FEYNMAN_EVAL_CAPTURE: capturePath,
    });
    assert.equal(captured.status, 0, captured.stderr);
    assert.equal(captured.stdout, direct.stdout);
    const record = parseJsonObject(fs.readFileSync(capturePath, 'utf8'));
    assert.equal(record.originalCommand, wrapper.originalCommand);
    assert.equal(record.stdout, direct.stdout);
    assert.equal(record.relayError, null);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test('packaged hook capture: a compound hook command is refused during setup', async () => {
  const scratch = makeTempDir('feynman-capture-compound-');
  try {
    const paths = hookPaths(scratch);
    const { codexHome } = paths.home;
    const installCompound: EvaluationCommandRunner = () => {
      writeHookInstall(codexHome, "feynman-session-start.js' && echo 'second");
      return { status: 0, signal: null, stdout: '', stderr: '' };
    };
    await assert.rejects(installWrapper(paths, installCompound), /Unsupported shell syntax/);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test('the capture fixture rejects compound commands before launching a hook', () => {
  assert.throws(() => runInstalledHook('node --version && echo extra', {}), /literal Node hook/u);
});
