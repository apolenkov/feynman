// tests/install/install.test.ts — install.sh idempotency + settings.json merge
// Stubs HOME to os.tmpdir() — never touches real ~/.codex/
// Uses node:test + node:assert/strict.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import {
  assertDefined,
  assertRecord,
  assertString,
  assertUnknownArray,
  parseJsonObject,
} from '../helpers/assertions.ts';
import { rmrf } from '../helpers/test-utils.ts';

const INSTALL_SH = path.resolve(import.meta.dirname, '..', '..', 'install.sh');
const REPO_DIR = path.resolve(import.meta.dirname, '..', '..');

const tempHomes: string[] = [];

/**
 * Create isolated temp HOME dir.
 */
function makeTempHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-install-test-'));
  tempHomes.push(dir);
  return dir;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function extractExecFailure(e: unknown): { stdout: string; stderr: string; status: number } {
  assertRecord(e);
  const status = e.status;
  return {
    stdout: asString(e.stdout),
    stderr: asString(e.stderr),
    status: typeof status === 'number' ? status : 1,
  };
}

/**
 * Run install.sh with HOME stubbed to tmpDir.
 * Returns { stdout, stderr, status }.
 */
function runInstall(
  tmpHome: string,
  env: Record<string, string> = {},
  args: string[] = [],
): { stdout: string; stderr: string; status: number } {
  try {
    const stdout = execFileSync('bash', [INSTALL_SH, ...args], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        HOME: tmpHome,
        ...env,
      },
      cwd: REPO_DIR,
    });
    return { stdout, stderr: '', status: 0 };
  } catch (e: unknown) {
    return extractExecFailure(e);
  }
}

/**
 * Read and parse settings.json from the temp HOME.
 */
function readSettings(tmpHome: string): Record<string, unknown> {
  const settingsPath = path.join(tmpHome, '.codex', 'hooks.json');
  return parseJsonObject(fs.readFileSync(settingsPath, 'utf8'));
}

interface SessionEntry {
  commands: string[];
  matcher?: string;
}

function sessionEntries(tmpHome: string, allowMissing = false): SessionEntry[] {
  const hooks = readSettings(tmpHome).hooks;
  if (hooks === undefined && allowMissing) return [];
  assertRecord(hooks, 'hooks key must exist');
  const sessionStart = hooks.SessionStart;
  assertUnknownArray(sessionStart, 'SessionStart must be array');
  return sessionStart.map((entry) => {
    assertRecord(entry);
    const rawHooks = entry.hooks;
    assertUnknownArray(rawHooks);
    const commands = rawHooks.map((hook) => {
      assertRecord(hook);
      const command = hook.command;
      assertString(command);
      return command;
    });
    const matcher = entry.matcher;
    assert.ok(matcher === undefined || typeof matcher === 'string');
    return matcher === undefined ? { commands } : { commands, matcher };
  });
}

interface InstallFixture {
  tmpHome: string;
  result: { stdout: string; stderr: string; status: number };
}

const fixtures: {
  fresh?: InstallFixture;
  reinstall?: string;
  merged?: string;
} = {};

function getFreshInstall(): InstallFixture {
  if (fixtures.fresh === undefined) {
    const tmpHome = makeTempHome();
    fixtures.fresh = { tmpHome, result: runInstall(tmpHome) };
  }
  return fixtures.fresh;
}

function getReinstallHome(): string {
  if (fixtures.reinstall === undefined) {
    const tmpHome = makeTempHome();
    runInstall(tmpHome);
    runInstall(tmpHome);
    fixtures.reinstall = tmpHome;
  }
  return fixtures.reinstall;
}

function getMergedInstallHome(): string {
  if (fixtures.merged === undefined) {
    const tmpHome = makeTempHome();
    const codexDir = path.join(tmpHome, '.codex');
    fs.mkdirSync(codexDir, { recursive: true });
    const existingCfg = {
      hooks: {
        SessionStart: [
          {
            hooks: [{ type: 'command', command: 'node /other/codex-hook.js', timeout: 3 }],
          },
        ],
      },
      someOtherConfig: { value: 42 },
    };
    fs.writeFileSync(path.join(codexDir, 'hooks.json'), JSON.stringify(existingCfg, null, 2));
    runInstall(tmpHome);
    fixtures.merged = tmpHome;
  }
  return fixtures.merged;
}

after(() => {
  for (const dir of tempHomes.splice(0)) rmrf(dir);
});

// -------------------------------------------------------------------------
// Test 1: Fresh install — empty HOME
// -------------------------------------------------------------------------
test('install.sh: fresh install (empty HOME): exits 0', () => {
  const { result } = getFreshInstall();
  assert.equal(result.status, 0, `install.sh failed: ${result.stderr}`);
});

test('install.sh: fresh install (empty HOME): creates codex hooks.json', () => {
  const { tmpHome } = getFreshInstall();
  const settingsPath = path.join(tmpHome, '.codex', 'hooks.json');
  assert.ok(fs.existsSync(settingsPath), 'codex hooks.json should be created');
});

test('install.sh: fresh install (empty HOME): settings.json contains a Codex SessionStart hook', () => {
  const { tmpHome } = getFreshInstall();
  assert.ok(sessionEntries(tmpHome).length >= 1, 'at least one session hook entry');
});

test('install.sh: fresh install (empty HOME): SessionStart hook entry points to feynman-session-start with absolute path', () => {
  const { tmpHome } = getFreshInstall();
  const sessionEntry = sessionEntries(tmpHome).find((entry) =>
    entry.commands.some((command) => command.includes('feynman-session-start.ts')),
  );
  assert.ok(sessionEntry, 'feynman-session-start.ts hook entry not found');
  const sessionHook = sessionEntry.commands[0];
  assertDefined(sessionHook);
  assert.ok(sessionHook.includes('/'), 'session hook command must contain absolute path');
  assert.ok(!sessionHook.includes('~/'), 'session hook command must not use tilde');
  const matcher = sessionEntry.matcher;
  assertString(matcher);
  assert.ok(matcher.includes('compact'), 'matcher must include compact');
  assert.ok(matcher.includes('clear'), 'matcher must include clear');
});

test('install.sh: fresh install (empty HOME): stdout mentions "hook: installed"', () => {
  const { result } = getFreshInstall();
  assert.ok(
    result.stdout.includes('hook: installed') || result.stdout.includes('installed'),
    `expected "installed" in stdout: ${result.stdout}`,
  );
});

// -------------------------------------------------------------------------
// Test 2: Re-install — idempotent (hook not duplicated)
// -------------------------------------------------------------------------
test('install.sh: re-install idempotency: SessionStart hook appears exactly once in settings.json', () => {
  const tmpHome = getReinstallHome();
  const sessionHooks = sessionEntries(tmpHome).filter((entry) =>
    entry.commands.some((command) => command.includes('feynman-session-start.ts')),
  );
  assert.equal(
    sessionHooks.length,
    1,
    `session hook should appear exactly once, found ${String(sessionHooks.length)}`,
  );
});

test('install.sh: re-install idempotency: second install stdout says "already installed"', () => {
  const tmpHome = getReinstallHome();
  // Run a third time and capture
  const result = runInstall(tmpHome);
  assert.ok(
    result.stdout.includes('already installed'),
    `expected "already installed", got: ${result.stdout}`,
  );
});

// -------------------------------------------------------------------------
// Test 3: Pre-existing settings.json with other hooks — merge preserves them
// -------------------------------------------------------------------------
test('install.sh: merge with existing settings.json: existing Codex SessionStart hook preserved after merge', () => {
  const tmpHome = getMergedInstallHome();
  const existing = sessionEntries(tmpHome).find((entry) =>
    entry.commands.some((command) => command.includes('codex-hook.js')),
  );
  assert.ok(
    existing,
    'pre-existing Codex SessionStart hook should be preserved in merged settings',
  );
});

test('install.sh: merge with existing settings.json: adds exactly one Feynman SessionStart hook', () => {
  const tmpHome = getMergedInstallHome();
  const feynman = sessionEntries(tmpHome).filter((entry) =>
    entry.commands.some((command) => command.includes('feynman-session-start.ts')),
  );
  assert.equal(feynman.length, 1, 'feynman must add one SessionStart hook');
});

test('install.sh: merge with existing settings.json: other config keys preserved', () => {
  const tmpHome = getMergedInstallHome();
  const cfg = readSettings(tmpHome);
  assert.deepEqual(cfg.someOtherConfig, { value: 42 }, 'non-hooks config should not be touched');
});

test('install.sh: merge with existing settings.json: preserves unrelated Codex hook groups', () => {
  const tmpHome = getMergedInstallHome();
  const entries = sessionEntries(tmpHome);
  assert.equal(
    entries.filter((entry) => entry.commands.some((command) => command.includes('codex-hook.js')))
      .length,
    1,
  );
  assert.equal(entries.length, 2, 'unrelated and Feynman SessionStart groups must both remain');
});

// -------------------------------------------------------------------------
// Test 4: Uninstall (if uninstall.sh exists; otherwise skip)
// -------------------------------------------------------------------------
const UNINSTALL_SH = path.resolve(import.meta.dirname, '..', '..', 'uninstall.sh');
const uninstallExists = fs.existsSync(UNINSTALL_SH);

test('install.sh: uninstall.sh (if present): uninstall.sh removes feynman hook and preserves state', () => {
  if (!uninstallExists) {
    assert.equal(uninstallExists, false, 'uninstall.sh does not exist yet (Phase 7 REL-04)');
    return;
  }
  const tmpHome = makeTempHome();
  runInstall(tmpHome);
  execFileSync('bash', [UNINSTALL_SH], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: tmpHome },
    cwd: REPO_DIR,
  });
  const feynmanSession = sessionEntries(tmpHome, true).find((entry) =>
    entry.commands.some((command) => command.includes('feynman-session-start.ts')),
  );
  assert.equal(
    feynmanSession,
    undefined,
    'feynman SessionStart hook should be removed by uninstall.sh',
  );
});

// -------------------------------------------------------------------------
// Edge: missing node binary
// -------------------------------------------------------------------------
test('install.sh: edge: node not found in PATH: exits non-zero with helpful error', () => {
  const tmpHome = makeTempHome();
  // Only what the script calls before it looks for node: some systems keep node in /usr/bin.
  const binWithoutNode = path.join(tmpHome, 'bin');
  fs.mkdirSync(binWithoutNode);
  for (const tool of ['bash', 'dirname']) {
    const source = ['/bin', '/usr/bin'].map((dir) => path.join(dir, tool)).find(fs.existsSync);
    assert.ok(source !== undefined, `${tool} is not installed`);
    fs.symlinkSync(source, path.join(binWithoutNode, tool));
  }
  const result = runInstall(tmpHome, { PATH: binWithoutNode });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /node not found/);
});

// -------------------------------------------------------------------------
// T05: Node version below 22.18 — install.sh must exit 1 with version message
// -------------------------------------------------------------------------
test('install.sh: node version check: below 22.18 exits 1 (T05): exits 1 with ">=22.18 required" when node version is below 22.18', () => {
  const tmpHome = makeTempHome();
  const fakeBinDir = path.join(tmpHome, 'fake-bin');
  fs.mkdirSync(fakeBinDir, { recursive: true });
  // Write a fake 'node' that reports v22.17.0 — below the 22.18 threshold.
  const fakeNodePath = path.join(fakeBinDir, 'node');
  fs.writeFileSync(fakeNodePath, '#!/bin/sh\necho "v22.17.0"\n');
  fs.chmodSync(fakeNodePath, 0o755);
  const result = runInstall(tmpHome, { PATH: `${fakeBinDir}:/usr/bin:/bin` });
  assert.equal(
    result.status,
    1,
    `expected exit 1, got ${String(result.status)}; stderr: ${result.stderr}`,
  );
  assert.ok(
    result.stderr.includes('>=22.18') || result.stderr.includes('22.18'),
    `expected ">=22.18 required" in stderr, got: ${result.stderr}`,
  );
});
