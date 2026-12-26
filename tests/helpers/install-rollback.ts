// Shared fixtures and shell runners for reinstall idempotency and uninstall rollback tests.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import * as assertions from './assertions.ts';
import { makeTempDir, REPO_ROOT } from './test-utils.ts';

export const INSTALL_SH = path.join(REPO_ROOT, 'install.sh');
export const UNINSTALL_SH = path.join(REPO_ROOT, 'uninstall.sh');
export const README_PATH = path.join(REPO_ROOT, 'README.md');
export const SKILL_SRC_DIR = path.join(REPO_ROOT, 'plugins', 'feynman', 'skills', 'feynman');

const FOREIGN_HOOK_TIMEOUT_SECONDS = 3;
const JSON_INDENT = 2;
const SAMPLE_INJECTIONS = 3;
const OPENCODE_UNINSTALL_BLOCK_INDEX = 3;
const HOOKS_FILE = 'hooks.json';
const FOREIGN_STOP_COMMAND = 'node /other/stop.js';
const FOREIGN_STARTUP_COMMAND = 'node /other/startup.js';

const FOREIGN_CODEX_HOOKS = {
  model: 'example-model',
  hooks: {
    SessionStart: [
      {
        matcher: 'startup',
        hooks: [
          {
            type: 'command',
            command: FOREIGN_STARTUP_COMMAND,
            timeout: FOREIGN_HOOK_TIMEOUT_SECONDS,
          },
        ],
      },
    ],
    Stop: [{ hooks: [{ type: 'command', command: FOREIGN_STOP_COMMAND }] }],
  },
  custom: { enabled: true, items: ['a', 'b'] },
} as const;

export interface ScriptResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly status: number;
}

export interface ReinstallFixture {
  readonly codexDir: string;
  readonly settingsPath: string;
  readonly configToml: string;
  readonly foreignNote: string;
  readonly statePath: string;
  readonly otherClients: readonly (readonly [string, string])[];
}

export interface ManualClientSpec {
  readonly name: string;
  readonly heading: string;
  readonly installBlockIndex: number;
  readonly uninstallBlockIndex: number;
  readonly skillDir: string;
  readonly siblingSkill: string;
  readonly foreignConfig: string;
}

export function withTempDir(prefix: string, run: (dir: string) => void): void {
  const dir = makeTempDir(prefix);
  try {
    run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function runBash(
  scriptArgs: readonly string[],
  cwd: string,
  env: Record<string, string | undefined>,
): ScriptResult {
  const result = spawnSync('bash', [...scriptArgs], {
    encoding: 'utf8',
    cwd,
    env: { PATH: process.env.PATH, NO_COLOR: '1', ...env },
  });
  return {
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    status: result.status ?? 1,
  };
}

export function runRepoScript(
  scriptPath: string,
  home: string,
  args: readonly string[] = [],
): ScriptResult {
  return runBash([scriptPath, ...args], REPO_ROOT, { HOME: home });
}

export function listFilesRecursive(dir: string, base = ''): string[] {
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

function readGroupCommands(group: unknown): string[] {
  assertions.assertRecord(group);
  const items = group.hooks;
  assertions.assertUnknownArray(items);
  return items.map((item) => {
    assertions.assertRecord(item);
    const command = item.command;
    assertions.assertString(command);
    return command;
  });
}

export function collectHookCommands(
  settings: Record<string, unknown>,
  eventName: string,
): string[] {
  const hooks = settings.hooks;
  if (hooks === undefined) return [];
  assertions.assertRecord(hooks);
  const groups = hooks[eventName];
  if (groups === undefined) return [];
  assertions.assertUnknownArray(groups);
  return groups.flatMap(readGroupCommands);
}

export function extractBashBlocks(markdown: string, heading: string): string[] {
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

function writeFilePairs(files: readonly (readonly [string, string])[]): void {
  for (const [filePath, content] of files) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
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
  writeFilePairs(files);
  return files;
}

export function seedReinstallFixture(home: string): ReinstallFixture {
  const codexDir = path.join(home, '.codex');
  const settingsPath = path.join(codexDir, HOOKS_FILE);
  const configToml = path.join(codexDir, 'config.toml');
  const foreignNote = path.join(codexDir, 'notes', 'keep.txt');
  const statePath = path.join(codexDir, '.feynman', 'state.json');
  const stateJson = JSON.stringify(
    { enabled: true, intensity: 'lite', output_style: 'short', injections: SAMPLE_INJECTIONS },
    null,
    JSON_INDENT,
  );
  writeFilePairs([
    [settingsPath, JSON.stringify(FOREIGN_CODEX_HOOKS, null, JSON_INDENT) + '\n'],
    [configToml, 'model = "example"\n'],
    [foreignNote, 'do not touch\n'],
    [statePath, stateJson + '\n'],
  ]);
  return {
    codexDir,
    settingsPath,
    configToml,
    foreignNote,
    statePath,
    otherClients: seedOtherClientFiles(home),
  };
}

export function seedRollbackWorkspace(
  home: string,
  settings: Readonly<Record<string, unknown>>,
): Readonly<{
  codexDir: string;
  settingsPath: string;
  configToml: string;
  originalBytes: string;
  otherClients: readonly (readonly [string, string])[];
}> {
  const codexDir = path.join(home, '.codex');
  const settingsPath = path.join(codexDir, HOOKS_FILE);
  const configToml = path.join(codexDir, 'config.toml');
  const originalBytes = JSON.stringify(settings, null, JSON_INDENT) + '\n';
  writeFilePairs([
    [settingsPath, originalBytes],
    [configToml, 'approval = "on-request"\n'],
  ]);
  return {
    codexDir,
    settingsPath,
    configToml,
    originalBytes,
    otherClients: seedOtherClientFiles(home),
  };
}

export function seedManualWorkspace(
  workspace: string,
  client: ManualClientSpec,
  prePopulated: boolean,
): readonly (readonly [string, string])[] {
  fs.mkdirSync(path.join(workspace, 'src'));
  fs.symlinkSync(REPO_ROOT, path.join(workspace, 'src', 'feynman'));
  const foreignFiles: readonly (readonly [string, string])[] = prePopulated
    ? [
        [path.join(workspace, client.siblingSkill), '---\nname: other\n---\nForeign skill.\n'],
        [path.join(workspace, client.foreignConfig), '{"keep":true}\n'],
      ]
    : [];
  writeFilePairs(foreignFiles);
  return foreignFiles;
}

export function assertFilesUnchanged(files: readonly (readonly [string, string])[]): void {
  for (const [filePath, expected] of files) {
    assert.equal(fs.readFileSync(filePath, 'utf8'), expected, `${filePath} must stay untouched`);
  }
}

export interface RollbackCase {
  readonly name: string;
  readonly settings: Readonly<Record<string, unknown>>;
}

export const ROLLBACK_CASES: readonly RollbackCase[] = [
  { name: 'with foreign hooks and non-hook keys', settings: FOREIGN_CODEX_HOOKS },
  {
    name: 'without a hooks key',
    settings: { model: 'example-model', profile: { name: 'dev' } },
  },
  {
    name: 'with only a non-SessionStart hook event',
    settings: {
      hooks: { Stop: [{ hooks: [{ type: 'command', command: FOREIGN_STOP_COMMAND }] }] },
    },
  },
];

export const MANUAL_CLIENTS: readonly ManualClientSpec[] = [
  {
    name: 'OpenCode',
    heading: '### Other agents via skills.sh',
    installBlockIndex: 2,
    uninstallBlockIndex: OPENCODE_UNINSTALL_BLOCK_INDEX,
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
];

export function assertPreservedCodexArtifacts(
  fixture: ReinstallFixture,
  afterForcedOne: string,
): void {
  const parsed = assertions.parseJsonObject(afterForcedOne);
  assert.deepEqual(Object.keys(parsed), ['model', 'hooks', 'custom']);
  const sessionCommands = collectHookCommands(parsed, 'SessionStart');
  const feynmanCommands = sessionCommands.filter((cmd) => cmd.includes('feynman-session-start.ts'));
  assert.equal(feynmanCommands.length, 1);
  assert.equal(sessionCommands.filter((cmd) => cmd === FOREIGN_STARTUP_COMMAND).length, 1);
  assert.deepEqual(collectHookCommands(parsed, 'Stop'), [FOREIGN_STOP_COMMAND]);
  assert.deepEqual(parsed.custom, { enabled: true, items: ['a', 'b'] });

  const savedState = assertions.parseJsonObject(fs.readFileSync(fixture.statePath, 'utf8'));
  assert.equal(savedState.intensity, 'lite');
  assert.equal(savedState.output_style, 'short');
  assert.equal(fs.readFileSync(path.join(fixture.codexDir, '.feynman-active'), 'utf8'), 'lite');

  assertFilesUnchanged([
    [fixture.configToml, 'model = "example"\n'],
    [fixture.foreignNote, 'do not touch\n'],
    ...fixture.otherClients,
  ]);
  assertNoTempWriteDirs(fixture.codexDir);
  assertNoTempWriteDirs(path.join(fixture.codexDir, '.feynman'));
}

export function assertNoTempWriteDirs(dir: string): void {
  if (!fs.existsSync(dir)) return;
  const stray = fs.readdirSync(dir).filter((name) => name.startsWith('.feynman-write-'));
  assert.deepEqual(stray, [], `no atomicWrite temp dirs should remain in ${dir}`);
}
