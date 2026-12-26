// Release fixtures for the feynman-bump tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  type BumpEnvironment,
  type BumpOptions,
  type CommandResult,
} from '../../scripts/release/version-bump.ts';

function noOpLog(): void {
  return undefined;
}

export function commandResult(stdout = ''): CommandResult {
  return { status: 0, stdout, stderr: '', error: undefined, signal: null };
}

export function writeBumpFixtures(root: string): void {
  fs.mkdirSync(path.join(root, 'plugins', 'feynman', '.codex-plugin'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"feynman","version":"1.2.3"}\n');
  fs.writeFileSync(
    path.join(root, 'plugins', 'feynman', '.codex-plugin', 'plugin.json'),
    '{"name":"feynman","version":"1.2.3","foreign":true}\n',
  );
  fs.writeFileSync(
    path.join(root, 'package-lock.json'),
    '{"name":"feynman","version":"1.2.3","packages":{"":{"version":"1.2.3","x":1}},"foreign":true}\n',
  );
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), '# Changelog\n\noriginal\n');
}

export function bumpEnvironment(root: string, commands: string[]): BumpEnvironment {
  return {
    readFile: (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8'),
    writeFile: (relativePath, contents) => {
      fs.writeFileSync(path.join(root, relativePath), contents);
    },
    run: (command, args) => {
      const invocation = [command, ...args].join(' ');
      commands.push(invocation);
      if (invocation === 'git rev-parse --abbrev-ref HEAD') return commandResult('main\n');
      if (invocation === 'git rev-parse --short HEAD') return commandResult('abc123\n');
      if (invocation === 'npm run --silent changelog') return commandResult('generated\n');
      return commandResult();
    },
    log: noOpLog,
    writeError: noOpLog,
  };
}

export const RELEASE_OPTIONS: BumpOptions = {
  kind: 'run',
  versionRequest: 'minor',
  dryRun: false,
  commit: true,
  tag: true,
  push: true,
};

export const RELEASE_PATHS = [
  'package.json',
  'plugins/feynman/.codex-plugin/plugin.json',
  'package-lock.json',
  'CHANGELOG.md',
] as const;

export function releaseBytes(root: string): Map<string, Buffer> {
  return new Map(
    RELEASE_PATHS.map((relativePath) => [
      relativePath,
      fs.readFileSync(path.join(root, relativePath)),
    ]),
  );
}

export function assertReleaseBytes(root: string, expected: ReadonlyMap<string, Buffer>): void {
  RELEASE_PATHS.forEach((relativePath) => {
    assert.deepEqual(fs.readFileSync(path.join(root, relativePath)), expected.get(relativePath));
  });
}

export function writeReleaseText(root: string, files: Readonly<Record<string, string>>): void {
  for (const [file, bytes] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), bytes);
  }
}

export function readReleaseText(root: string, files: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    files.map((file) => [file, fs.readFileSync(path.join(root, file), 'utf8')]),
  );
}
