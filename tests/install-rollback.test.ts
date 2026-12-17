// Reinstall idempotency and uninstall rollback tests across supported clients.
// Every command runs strictly inside a temporary HOME or workspace under os.tmpdir().

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as assertions from './helpers/assertions.ts';
import {
  assertFilesUnchanged,
  assertNoTempWriteDirs,
  assertPreservedCodexArtifacts,
  collectHookCommands,
  extractBashBlocks,
  INSTALL_SH,
  listFilesRecursive,
  MANUAL_CLIENTS,
  type ManualClientSpec,
  README_PATH,
  ROLLBACK_CASES,
  type RollbackCase,
  runBash,
  runRepoScript,
  seedManualWorkspace,
  seedReinstallFixture,
  seedRollbackWorkspace,
  SKILL_SRC_DIR,
  UNINSTALL_SH,
  withTempDir,
} from './helpers/install-rollback.ts';
import { REPO_ROOT } from './helpers/test-utils.ts';

function assertReinstallSequence(home: string, settingsPath: string): string {
  const first = runRepoScript(INSTALL_SH, home);
  assert.equal(first.status, 0, first.stderr);
  const afterFirstBytes = fs.readFileSync(settingsPath, 'utf8');

  const second = runRepoScript(INSTALL_SH, home);
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /already installed/);
  assert.equal(fs.readFileSync(settingsPath, 'utf8'), afterFirstBytes);

  const forcedOne = runRepoScript(INSTALL_SH, home, ['--force']);
  assert.equal(forcedOne.status, 0, forcedOne.stderr);
  const afterForcedOne = fs.readFileSync(settingsPath, 'utf8');
  const forcedTwo = runRepoScript(INSTALL_SH, home, ['--force']);
  assert.equal(forcedTwo.status, 0, forcedTwo.stderr);
  assert.equal(fs.readFileSync(settingsPath, 'utf8'), afterForcedOne);
  return afterForcedOne;
}

test('Codex install.sh and uninstall.sh: reinstalls idempotently with pre-existing settings, state, and foreign files', () => {
  withTempDir('feynman-codex-reinstall-', (home) => {
    const fixture = seedReinstallFixture(home);
    const afterForcedOne = assertReinstallSequence(home, fixture.settingsPath);
    assert.ok(afterForcedOne.length > 0);
    assertPreservedCodexArtifacts(fixture, afterForcedOne);
  });
});

function verifyCodexRollbackCase(testCase: RollbackCase): void {
  withTempDir('feynman-codex-rollback-', (home) => {
    const { codexDir, settingsPath, configToml, originalBytes, otherClients } =
      seedRollbackWorkspace(home, testCase.settings);
    assert.equal(runRepoScript(INSTALL_SH, home).status, 0);
    assert.equal(runRepoScript(INSTALL_SH, home).status, 0);
    assert.equal(fs.existsSync(path.join(codexDir, '.feynman-active')), true);

    const removed = runRepoScript(UNINSTALL_SH, home);
    assert.equal(removed.status, 0, `${testCase.name}: ${removed.stderr}`);
    assert.equal(
      fs.readFileSync(settingsPath, 'utf8'),
      originalBytes,
      `${testCase.name}: hooks.json must match original bytes`,
    );
    assert.equal(fs.existsSync(path.join(codexDir, '.feynman-active')), false);
    assert.equal(fs.existsSync(path.join(codexDir, '.feynman', 'state.json')), true);
    assertFilesUnchanged([[configToml, 'approval = "on-request"\n'], ...otherClients]);
    assertNoTempWriteDirs(codexDir);
  });
}

test('Codex install.sh and uninstall.sh: restores pre-existing hooks.json byte-for-byte after install and uninstall', () => {
  assert.equal(ROLLBACK_CASES.length, 3);
  for (const testCase of ROLLBACK_CASES) verifyCodexRollbackCase(testCase);
});

test('Codex install.sh and uninstall.sh: leaves untouched hooks.json byte-for-byte intact when uninstall finds no feynman hook', () => {
  withTempDir('feynman-codex-noop-uninstall-', (home) => {
    const settingsPath = path.join(home, '.codex', 'hooks.json');
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    const compactBytes =
      '{"model":"example","hooks":{"Stop":[{"hooks":[{"command":"node /other/stop.js"}]}]}}';
    fs.writeFileSync(settingsPath, compactBytes);

    const result = runRepoScript(UNINSTALL_SH, home);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /nothing to uninstall/);
    assert.equal(
      fs.readFileSync(settingsPath, 'utf8'),
      compactBytes,
      'no-op uninstall must not rewrite an unrelated hooks.json',
    );

    // After install + uninstall on compact JSON, content and key order stay semantically equal.
    assert.equal(runRepoScript(INSTALL_SH, home).status, 0);
    assert.equal(runRepoScript(UNINSTALL_SH, home).status, 0);
    const restored = assertions.parseJsonObject(fs.readFileSync(settingsPath, 'utf8'));
    const original = assertions.parseJsonObject(compactBytes);
    assert.deepEqual(restored, original);
    assert.deepEqual(Object.keys(restored), Object.keys(original));
  });
});

test('Codex install.sh and uninstall.sh: preserves model and removes feynman entries on compact empty-hooks boundary', () => {
  withTempDir('feynman-codex-empty-hooks-boundary-', (home) => {
    const codexDir = path.join(home, '.codex');
    const settingsPath = path.join(codexDir, 'hooks.json');
    fs.mkdirSync(codexDir, { recursive: true });
    fs.writeFileSync(settingsPath, '{"model":"example","hooks":{}}');

    assert.equal(runRepoScript(INSTALL_SH, home).status, 0);
    assert.equal(runRepoScript(UNINSTALL_SH, home).status, 0);

    const restored = assertions.parseJsonObject(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(restored['model'], 'example');
    assert.deepEqual(collectHookCommands(restored, 'SessionStart'), []);
    assert.equal(JSON.stringify(restored).includes('feynman'), false);
    assert.equal(fs.existsSync(path.join(codexDir, '.feynman-active')), false);
    assertNoTempWriteDirs(codexDir);
  });
});

test('Codex install.sh and uninstall.sh: cleans up hook and active flag on empty HOME without creating other client dirs', () => {
  withTempDir('feynman-codex-empty-', (home) => {
    const noop = runRepoScript(UNINSTALL_SH, home);
    assert.equal(noop.status, 0, noop.stderr);
    assert.deepEqual(fs.readdirSync(home), []);

    assert.equal(runRepoScript(INSTALL_SH, home).status, 0);
    assert.deepEqual(fs.readdirSync(home), ['.codex']);

    const removed = runRepoScript(UNINSTALL_SH, home);
    assert.equal(removed.status, 0, removed.stderr);

    const codexDir = path.join(home, '.codex');
    assert.deepEqual(fs.readdirSync(home), ['.codex']);
    assert.deepEqual(
      assertions.parseJsonObject(fs.readFileSync(path.join(codexDir, 'hooks.json'), 'utf8')),
      {},
    );
    assert.equal(fs.existsSync(path.join(codexDir, '.feynman-active')), false);
    assert.equal(fs.existsSync(path.join(codexDir, '.feynman', 'state.json')), true);
    assertNoTempWriteDirs(codexDir);

    const repeatUninstall = runRepoScript(UNINSTALL_SH, home);
    assert.equal(repeatUninstall.status, 0, repeatUninstall.stderr);
    assert.match(repeatUninstall.stdout, /nothing to uninstall/);
  });
});

test('Claude Code plugin scope and isolation: exposes one skill-only plugin entry and README update/uninstall commands without touching ~/.claude', () => {
  withTempDir('feynman-claude-isolation-', (home) => {
    const readme = fs.readFileSync(README_PATH, 'utf8');
    assert.match(readme, /claude plugin update feynman@feynman/);
    assert.match(readme, /claude plugin uninstall feynman@feynman/);
    assert.match(readme, /claude plugin marketplace remove feynman/);

    const skillsDir = path.join(REPO_ROOT, 'plugins', 'feynman', 'skills');
    assert.deepEqual(fs.readdirSync(skillsDir), ['feynman']);

    const emptyHomeResult = runRepoScript(INSTALL_SH, home);
    assert.equal(emptyHomeResult.status, 0, emptyHomeResult.stderr);
    assert.equal(fs.existsSync(path.join(home, '.claude')), false);
    assert.equal(runRepoScript(UNINSTALL_SH, home).status, 0);
    assert.equal(fs.existsSync(path.join(home, '.claude')), false);
  });
});

interface ManualSnippetRun {
  readonly client: ManualClientSpec;
  readonly installSnippet: string;
  readonly uninstallSnippet: string;
  readonly expectedSkillFiles: readonly string[];
}

function verifyManualClientWorkspace(spec: ManualSnippetRun, prePopulated: boolean): void {
  withTempDir(`feynman-${spec.client.name.toLowerCase()}-`, (workspace) => {
    const foreignFiles = seedManualWorkspace(workspace, spec.client, prePopulated);
    const first = runBash(['-e', '-c', spec.installSnippet], workspace, { HOME: workspace });
    assert.equal(first.status, 0, first.stderr);
    const second = runBash(['-e', '-c', spec.installSnippet], workspace, { HOME: workspace });
    assert.equal(second.status, 0, second.stderr);

    const targetDir = path.join(workspace, spec.client.skillDir);
    assert.deepEqual(
      listFilesRecursive(targetDir),
      spec.expectedSkillFiles,
      `${spec.client.name} repeat install must not create nested duplicates`,
    );
    assertFilesUnchanged(foreignFiles);

    const removed = runBash(['-e', '-c', spec.uninstallSnippet], workspace, { HOME: workspace });
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal(
      fs.existsSync(targetDir),
      false,
      `${spec.client.name} uninstall must remove created skill directory`,
    );
    assertFilesUnchanged(foreignFiles);
  });
}

for (const client of MANUAL_CLIENTS) {
  test(`OpenCode and Antigravity README manual skill install and rollback: ${client.name} README manual copy is idempotent and rollback removes only feynman skill`, () => {
    const blocks = extractBashBlocks(fs.readFileSync(README_PATH, 'utf8'), client.heading);
    const installSnippet = blocks[client.installBlockIndex];
    const uninstallSnippet = blocks[client.uninstallBlockIndex];
    assertions.assertString(installSnippet, `${client.name} install snippet missing`);
    assertions.assertString(uninstallSnippet, `${client.name} uninstall snippet missing`);

    const expectedSkillFiles = listFilesRecursive(SKILL_SRC_DIR);
    assert.ok(expectedSkillFiles.includes('SKILL.md'));
    const runSpec: ManualSnippetRun = {
      client,
      installSnippet,
      uninstallSnippet,
      expectedSkillFiles,
    };
    for (const prePopulated of [false, true]) verifyManualClientWorkspace(runSpec, prePopulated);
  });
}

test('OpenCode and Antigravity README manual skill install and rollback: Antigravity global skill path under temp HOME is idempotent and reversible', () => {
  const readme = fs.readFileSync(README_PATH, 'utf8');
  assert.match(readme, /~\/\.gemini\/config\/skills\/feynman\//);
  const expectedSkillFiles = listFilesRecursive(SKILL_SRC_DIR);
  withTempDir('feynman-antigravity-global-', (home) => {
    const siblingPath = path.join(home, '.gemini', 'config', 'skills', 'other', 'SKILL.md');
    fs.mkdirSync(path.dirname(siblingPath), { recursive: true });
    fs.writeFileSync(siblingPath, '---\nname: other\n---\nKeep.\n');

    const installCmd = `mkdir -p "$HOME/.gemini/config/skills/feynman" && cp -R "${SKILL_SRC_DIR}/." "$HOME/.gemini/config/skills/feynman/"`;
    const uninstallCmd = 'rm -rf "$HOME/.gemini/config/skills/feynman"';
    const targetDir = path.join(home, '.gemini', 'config', 'skills', 'feynman');

    assert.equal(runBash(['-e', '-c', installCmd], home, { HOME: home }).status, 0);
    assert.equal(runBash(['-e', '-c', installCmd], home, { HOME: home }).status, 0);
    assert.deepEqual(listFilesRecursive(targetDir), expectedSkillFiles);
    assert.equal(fs.readFileSync(siblingPath, 'utf8'), '---\nname: other\n---\nKeep.\n');

    assert.equal(runBash(['-e', '-c', uninstallCmd], home, { HOME: home }).status, 0);
    assert.equal(fs.existsSync(targetDir), false);
    assert.equal(fs.readFileSync(siblingPath, 'utf8'), '---\nname: other\n---\nKeep.\n');
  });
});
