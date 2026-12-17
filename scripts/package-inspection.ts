import {
  commandDidFail,
  formatCommandFailure,
  type ScriptCommandResult,
} from './command-helpers.ts';

const PLUGIN_BRAND_COLOR = '#2563EB';

export type CommandResult = ScriptCommandResult;

export interface CommandOptions {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly shell?: boolean;
  readonly input?: string;
  readonly timeout?: number;
}

export type ReleaseCommandRunner = (
  command: string,
  args: readonly string[],
  options: Readonly<CommandOptions>,
) => CommandResult;

export interface TarballTarget {
  readonly runner: ReleaseCommandRunner;
  readonly root: string;
  readonly tarball: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertTarballEntryPresent(entries: ReadonlySet<string>, entry: string): void {
  const name = entry.replace(/\/$/, '');
  if (entry.endsWith('/')) {
    const hasPrefix = [...entries].some((item) => item === name || item.startsWith(`${name}/`));
    if (!hasPrefix) throw new Error(`tarball missing files[] directory: ${entry}`);
    return;
  }
  if (!entries.has(name)) throw new Error(`tarball missing files[] entry: ${entry}`);
}

export function verifyTarballManifest(target: TarballTarget, filesField: readonly string[]): void {
  const result = target.runner('tar', ['-tzf', target.tarball], {
    cwd: target.root,
    env: { ...process.env },
  });
  if (commandDidFail(result))
    throw new Error(formatCommandFailure('failed to list tarball contents', result, false));
  const entries = new Set(
    result.stdout.split('\n').map((entry) => entry.replace(/^package\//, '').replace(/\/$/, '')),
  );
  for (const entry of filesField) assertTarballEntryPresent(entries, entry);
}

function readTarballEntry(target: TarballTarget, entry: string): string {
  const result = target.runner('tar', ['-xOf', target.tarball, `package/${entry}`], {
    cwd: target.root,
    env: { ...process.env },
  });
  const { stdout } = result;
  if (commandDidFail(result) || stdout.length === 0) {
    throw new Error(
      formatCommandFailure(`tarball entry missing or unreadable: ${entry}`, result, false),
    );
  }
  return stdout;
}

function verifyNativeManifest(manifestValue: unknown, packageVersion: string): void {
  if (!isRecord(manifestValue))
    throw new Error('packed native Codex plugin manifest must contain an object');
  const interfaceMeta = manifestValue['interface'];
  const validManifest =
    manifestValue['name'] === 'feynman' &&
    manifestValue['version'] === packageVersion &&
    manifestValue['skills'] === './skills/' &&
    isRecord(interfaceMeta) &&
    interfaceMeta['brandColor'] === PLUGIN_BRAND_COLOR;
  if (!validManifest) {
    throw new Error('packed native Codex plugin manifest is incomplete or out of sync');
  }
}

function verifyNativeSkillFiles(skill: string, settings: string): void {
  if (
    !skill.includes('](references/settings.md)') ||
    !settings.includes('feynman state [status|on|off')
  ) {
    throw new Error('packed native Codex skill lacks its linked CLI settings reference');
  }
  if (/^(?:npx\s+(?:-y\s+)?@albinocrabs\/feynman|npm exec\b)/im.test(settings)) {
    throw new Error('packed native Codex skill settings contain an automatic remote runner');
  }
  if (/disable-model-invocation/i.test(skill)) {
    throw new Error('packed native Codex skill contains non-discoverable metadata');
  }
}

/** Verify the installable artifact, not merely the source-tree plugin files. */
export function verifyNativePlugin(target: TarballTarget, packageVersion: string): void {
  const manifestValue: unknown = JSON.parse(
    readTarballEntry(target, 'plugins/feynman/.codex-plugin/plugin.json'),
  );
  verifyNativeManifest(manifestValue, packageVersion);
  const skill = readTarballEntry(target, 'plugins/feynman/skills/feynman/SKILL.md');
  const settings = readTarballEntry(
    target,
    'plugins/feynman/skills/feynman/references/settings.md',
  );
  verifyNativeSkillFiles(skill, settings);
}
