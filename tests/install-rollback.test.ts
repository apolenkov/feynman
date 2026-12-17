// Reinstall idempotency and uninstall rollback tests across supported clients.
// Every command runs strictly inside a temporary HOME or workspace under os.tmpdir().

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import * as assertions from './helpers/assertions.ts';

const REPO_DIR = path.resolve(import.meta.dirname, '..');
const INSTALL_SH = path.join(REPO_DIR, 'install.sh');
const UNINSTALL_SH = path.join(REPO_DIR, 'uninstall.sh');
const README_PATH = path.join(REPO_DIR, 'README.md');
const SKILL_SRC_DIR = path.join(REPO_DIR, 'plugins', 'feynman', 'skills', 'feynman');

const FOREIGN_CODEX_HOOKS = {
  model: 'example-model',
  hooks: {
    SessionStart: [
      {
        matcher: 'startup',
        hooks: [{ type: 'command', command: 'node /other/startup.js', timeout: 3 }],
      },
    ],
    Stop: [{ hooks: [{ type: 'command', command: 'node /other/stop.js' }] }],
  },
  custom: { enabled: true, items: ['a', 'b'] },
} as const;

interface ScriptResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly status: number;
}

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runBash(
  scriptArgs: readonly string[],
  cwd: string,
  env: Record<string, string | undefined>,
): ScriptResult {
  const result = spawnSync('bash', [...scriptArgs], {
    encoding: 'utf8',
    cwd,
    env: { PATH: process.env['PATH'], NO_COLOR: '1', ...env },
  });
  return {
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    status: result.status ?? 1,
  };
}

function runRepoScript(
  scriptPath: string,
  home: string,
  args: readonly string[] = [],
): ScriptResult {
  return runBash([scriptPath, ...args], REPO_DIR, { HOME: home });
}

function listFilesRecursive(dir: string, base = ''): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const rel = base ? `${base}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? listFilesRecursive(full, rel) : [rel];
    });
}

function collectHookCommands(settings: Record<string, unknown>, eventName: string): string[] {
  const hooks = settings['hooks'];
  if (hooks === undefined) return [];
  assertions.assertRecord(hooks);
  const groups = hooks[eventName];
  if (groups === undefined) return [];
  assertions.assertUnknownArray(groups);
  return groups.flatMap((group) => {
    assertions.assertRecord(group);
    const items = group['hooks'];
    assertions.assertUnknownArray(items);
    return items.map((item) => {
      assertions.assertRecord(item);
      const command = item['command'];
      assertions.assertString(command);
      return command;
    });
  });
}

function extractBashBlocks(markdown: string, heading: string): string[] {
  const start = markdown.indexOf(heading);
  assert.ok(start >= 0, `heading not found in README: ${heading}`);
  const rest = markdown.slice(start + heading.length);
  const nextHeading = rest.search(/\n###? /);
  const section = nextHeading >= 0 ? rest.slice(0, nextHeading) : rest;
  return Array.from(section.matchAll(/```bash\n([\s\S]*?)```/g), (match) => {
    const body = match[1];
    assertions.assertString(body);
    return body.trim();
  });
}

function seedOtherClientFiles(home: string): readonly (readonly [string, string])[] {
  const files: readonly (readonly [string, string])[] = [
    [
      path.join(home, '.claude', 'settings.json'),
      JSON.stringify({ theme: 'dark', hooks: { Stop: [{ command: 'echo claude' }] } }) + '\n',
    ],
    [
      path.join(home, '.config', 'opencode', 'opencode.json'),
      JSON.stringify({ model: 'example', plugin: ['other-plugin'] }) + '\n',
    ],
    [
      path.join(home, '.gemini', 'config', 'skills', 'other', 'SKILL.md'),
      '---\nname: other\n---\nKeep untouched.\n',
    ],
  ];
  for (const [filePath, content] of files) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
  return files;
}

function assertFilesUnchanged(files: readonly (readonly [string, string])[]): void {
  for (const [filePath, expected] of files) {
    assert.equal(fs.readFileSync(filePath, 'utf8'), expected, `${filePath} must stay untouched`);
  }
}

function assertNoTempWriteDirs(dir: string): void {
  if (!fs.existsSync(dir)) return;
  const stray = fs.readdirSync(dir).filter((name) => name.startsWith('.feynman-write-'));
  assert.deepEqual(stray, [], `no atomicWrite temp dirs should remain in ${dir}`);
}

describe('reinstall idempotency and rollback proofs', () => {
  describe('Codex install.sh and uninstall.sh', () => {
    it('reinstalls idempotently with pre-existing settings, state, and foreign files', () => {
      const home = makeTempDir('feynman-codex-reinstall-');
      try {
        const codexDir = path.join(home, '.codex');
        const settingsPath = path.join(codexDir, 'hooks.json');
        const configToml = path.join(codexDir, 'config.toml');
        const foreignNote = path.join(codexDir, 'notes', 'keep.txt');
        const statePath = path.join(codexDir, '.feynman', 'state.json');

        fs.mkdirSync(path.dirname(foreignNote), { recursive: true });
        fs.mkdirSync(path.dirname(statePath), { recursive: true });
        fs.writeFileSync(settingsPath, JSON.stringify(FOREIGN_CODEX_HOOKS, null, 2) + '\n');
        fs.writeFileSync(configToml, 'model = "example"\n');
        fs.writeFileSync(foreignNote, 'do not touch\n');
        fs.writeFileSync(
          statePath,
          JSON.stringify(
            { enabled: true, intensity: 'lite', output_style: 'short', injections: 3 },
            null,
            2,
          ) + '\n',
        );
        const otherClients = seedOtherClientFiles(home);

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

        const parsed = assertions.parseJsonObject(afterForcedOne);
        assert.deepEqual(Object.keys(parsed), ['model', 'hooks', 'custom']);
        const sessionCommands = collectHookCommands(parsed, 'SessionStart');
        const feynmanCommands = sessionCommands.filter((cmd) =>
          cmd.includes('feynman-session-start.ts'),
        );
        assert.equal(feynmanCommands.length, 1);
        assert.equal(sessionCommands.filter((cmd) => cmd === 'node /other/startup.js').length, 1);
        assert.deepEqual(collectHookCommands(parsed, 'Stop'), ['node /other/stop.js']);
        assert.deepEqual(parsed['custom'], { enabled: true, items: ['a', 'b'] });

        const savedState = assertions.parseJsonObject(fs.readFileSync(statePath, 'utf8'));
        assert.equal(savedState['intensity'], 'lite');
        assert.equal(savedState['output_style'], 'short');
        assert.equal(fs.readFileSync(path.join(codexDir, '.feynman-active'), 'utf8'), 'lite');

        assertFilesUnchanged([
          [configToml, 'model = "example"\n'],
          [foreignNote, 'do not touch\n'],
          ...otherClients,
        ]);
        assertNoTempWriteDirs(codexDir);
        assertNoTempWriteDirs(path.join(codexDir, '.feynman'));
      } finally {
        fs.rmSync(home, { recursive: true, force: true });
      }
    });

    it('restores pre-existing hooks.json byte-for-byte after install and uninstall', () => {
      const cases = [
        { name: 'with foreign hooks and non-hook keys', settings: FOREIGN_CODEX_HOOKS },
        {
          name: 'without a hooks key',
          settings: { model: 'example-model', profile: { name: 'dev' } },
        },
        {
          name: 'with only a non-SessionStart hook event',
          settings: {
            hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node /other/stop.js' }] }] },
          },
        },
      ] as const;

      for (const testCase of cases) {
        const home = makeTempDir('feynman-codex-rollback-');
        try {
          const codexDir = path.join(home, '.codex');
          const settingsPath = path.join(codexDir, 'hooks.json');
          const configToml = path.join(codexDir, 'config.toml');
          fs.mkdirSync(codexDir, { recursive: true });
          const originalBytes = JSON.stringify(testCase.settings, null, 2) + '\n';
          fs.writeFileSync(settingsPath, originalBytes);
          fs.writeFileSync(configToml, 'approval = "on-request"\n');
          const otherClients = seedOtherClientFiles(home);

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
        } finally {
          fs.rmSync(home, { recursive: true, force: true });
        }
      }
    });

    it('leaves untouched hooks.json byte-for-byte intact when uninstall finds no feynman hook', () => {
      const home = makeTempDir('feynman-codex-noop-uninstall-');
      try {
        const codexDir = path.join(home, '.codex');
        const settingsPath = path.join(codexDir, 'hooks.json');
        fs.mkdirSync(codexDir, { recursive: true });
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
      } finally {
        fs.rmSync(home, { recursive: true, force: true });
      }
    });

    it('cleans up hook and active flag on empty HOME without creating other client dirs', () => {
      const home = makeTempDir('feynman-codex-empty-');
      try {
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
      } finally {
        fs.rmSync(home, { recursive: true, force: true });
      }
    });
  });

  describe('Claude Code plugin scope and isolation', () => {
    it('exposes one skill-only plugin entry and README update/uninstall commands without touching ~/.claude', () => {
      const home = makeTempDir('feynman-claude-isolation-');
      try {
        const readme = fs.readFileSync(README_PATH, 'utf8');
        assert.match(readme, /claude plugin update feynman@feynman/);
        assert.match(readme, /claude plugin uninstall feynman@feynman/);
        assert.match(readme, /claude plugin marketplace remove feynman/);

        const skillsDir = path.join(REPO_DIR, 'plugins', 'feynman', 'skills');
        assert.deepEqual(fs.readdirSync(skillsDir), ['feynman']);

        const emptyHomeResult = runRepoScript(INSTALL_SH, home);
        assert.equal(emptyHomeResult.status, 0, emptyHomeResult.stderr);
        assert.equal(fs.existsSync(path.join(home, '.claude')), false);
        assert.equal(runRepoScript(UNINSTALL_SH, home).status, 0);
        assert.equal(fs.existsSync(path.join(home, '.claude')), false);
      } finally {
        fs.rmSync(home, { recursive: true, force: true });
      }
    });
  });

  describe('OpenCode and Antigravity README manual skill install and rollback', () => {
    const manualClients = [
      {
        name: 'OpenCode',
        heading: '### Other agents via skills.sh',
        installBlockIndex: 2,
        uninstallBlockIndex: 3,
        skillDir: path.join('.opencode', 'skills', 'feynman'),
        siblingSkill: path.join('.opencode', 'skills', 'other', 'SKILL.md'),
        foreignConfig: path.join('.opencode', 'opencode.json'),
      },
      {
        name: 'Antigravity',
        heading: '### Antigravity manual skill setup',
        installBlockIndex: 0,
        uninstallBlockIndex: 1,
        skillDir: path.join('.agents', 'skills', 'feynman'),
        siblingSkill: path.join('.agents', 'skills', 'other', 'SKILL.md'),
        foreignConfig: path.join('.agents', 'custom.json'),
      },
    ] as const;

    for (const client of manualClients) {
      it(`${client.name} README manual copy is idempotent and rollback removes only feynman skill`, () => {
        const readme = fs.readFileSync(README_PATH, 'utf8');
        const blocks = extractBashBlocks(readme, client.heading);
        const installSnippet = blocks[client.installBlockIndex];
        const uninstallSnippet = blocks[client.uninstallBlockIndex];
        assertions.assertString(installSnippet, `${client.name} install snippet missing`);
        assertions.assertString(uninstallSnippet, `${client.name} uninstall snippet missing`);

        const expectedSkillFiles = listFilesRecursive(SKILL_SRC_DIR);
        assert.ok(expectedSkillFiles.includes('SKILL.md'));

        for (const prePopulated of [false, true]) {
          const workspace = makeTempDir(`feynman-${client.name.toLowerCase()}-`);
          try {
            fs.symlinkSync(REPO_DIR, path.join(workspace, 'feynman'));
            const siblingPath = path.join(workspace, client.siblingSkill);
            const configPath = path.join(workspace, client.foreignConfig);
            const foreignFiles: readonly (readonly [string, string])[] = prePopulated
              ? [
                  [siblingPath, '---\nname: other\n---\nForeign skill.\n'],
                  [configPath, '{"keep":true}\n'],
                ]
              : [];
            for (const [filePath, content] of foreignFiles) {
              fs.mkdirSync(path.dirname(filePath), { recursive: true });
              fs.writeFileSync(filePath, content);
            }

            const first = runBash(['-e', '-c', installSnippet], workspace, { HOME: workspace });
            assert.equal(first.status, 0, first.stderr);
            const second = runBash(['-e', '-c', installSnippet], workspace, { HOME: workspace });
            assert.equal(second.status, 0, second.stderr);

            const targetDir = path.join(workspace, client.skillDir);
            assert.deepEqual(
              listFilesRecursive(targetDir),
              expectedSkillFiles,
              `${client.name} repeat install must not create nested duplicates`,
            );
            assertFilesUnchanged(foreignFiles);

            const removed = runBash(['-e', '-c', uninstallSnippet], workspace, { HOME: workspace });
            assert.equal(removed.status, 0, removed.stderr);
            assert.equal(
              fs.existsSync(targetDir),
              false,
              `${client.name} uninstall must remove created skill directory`,
            );
            assertFilesUnchanged(foreignFiles);
          } finally {
            fs.rmSync(workspace, { recursive: true, force: true });
          }
        }
      });
    }

    it('Antigravity global skill path under temp HOME is idempotent and reversible', () => {
      const readme = fs.readFileSync(README_PATH, 'utf8');
      assert.match(readme, /~\/\.gemini\/config\/skills\/feynman\//);
      const expectedSkillFiles = listFilesRecursive(SKILL_SRC_DIR);
      const home = makeTempDir('feynman-antigravity-global-');
      try {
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
      } finally {
        fs.rmSync(home, { recursive: true, force: true });
      }
    });
  });
});
