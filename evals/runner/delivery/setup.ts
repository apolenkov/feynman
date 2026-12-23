import fs from 'node:fs';
import path from 'node:path';

import { isRecord } from '../../../scripts/lib/is-record.ts';
import { type Arm } from '../comparison/call-plan.ts';
import type { EvaluationCommandRunner } from '../evaluate.ts';
import {
  fileHash,
  MAX_BUFFER_BYTES,
  type PackagedArtifact,
  runRecordedCommand,
  writeJson,
} from '../generation/evidence.ts';
import type { SkillDiscoveryRunner } from './app-server.ts';

const NATIVE_PLUGIN_ID = 'feynman@feynman';
export const PACKAGED_CLI_FILE = 'feynman.js';
const SETUP_TIMEOUT_MS = 30_000;
const PRIVATE_DIR_MODE = 0o700;

const PACKAGED_SOURCE_COMPARISONS: readonly (readonly [string, string])[] = [
  ['plugins/feynman/skills/feynman/SKILL.md', 'plugins/feynman/skills/feynman/SKILL.md'],
  [
    'plugins/feynman/skills/feynman/references/settings.md',
    'plugins/feynman/skills/feynman/references/settings.md',
  ],
  ['rules/feynman-contract.md', 'rules/feynman-contract.md'],
];

export interface IsolatedHome {
  readonly arm: Arm;
  readonly home: string;
  readonly codexHome: string;
  readonly environment: Readonly<NodeJS.ProcessEnv>;
}

export interface InstalledSkill {
  readonly path: string;
  readonly settingsPath: string;
}

interface SetupCommandSpec {
  readonly stem: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly home: IsolatedHome;
}

export function checkedSetupCommand(
  runner: EvaluationCommandRunner,
  output: string,
  spec: SetupCommandSpec,
): void {
  runRecordedCommand(runner, output, {
    stem: spec.stem,
    command: spec.command,
    args: spec.args,
    options: {
      cwd: spec.home.home,
      encoding: 'utf8',
      env: spec.home.environment,
      timeout: SETUP_TIMEOUT_MS,
      maxBuffer: MAX_BUFFER_BYTES,
    },
  });
}

function findDiscoveredSkillPath(result: unknown): string {
  if (!isRecord(result) || !Array.isArray(result.data)) {
    throw new Error('skills/list returned no data');
  }
  const skills = result.data.flatMap((entry: unknown): readonly unknown[] =>
    isRecord(entry) && Array.isArray(entry.skills) ? entry.skills : [],
  );
  const installed = skills.find(
    (skill) =>
      isRecord(skill) &&
      skill.pluginId === NATIVE_PLUGIN_ID &&
      skill.enabled === true &&
      typeof skill.path === 'string',
  );
  if (!isRecord(installed) || typeof installed.path !== 'string') {
    throw new Error('Installed feynman skill was not discovered');
  }
  return installed.path;
}

function installedSkillFromDiscovery(
  result: unknown,
  codexHome: string,
  sources: Readonly<{ skill: string; settings: string }>,
): InstalledSkill {
  const installedPath = fs.realpathSync(findDiscoveredSkillPath(result));
  const canonicalCodexHome = `${fs.realpathSync(codexHome)}${path.sep}`;
  if (!installedPath.startsWith(canonicalCodexHome)) {
    throw new Error('Discovered feynman skill is outside the isolated CODEX_HOME');
  }
  const settingsPath = path.join(path.dirname(installedPath), 'references', 'settings.md');
  if (!fs.existsSync(settingsPath))
    throw new Error('Installed feynman settings reference is missing');
  if (!fs.readFileSync(installedPath).equals(fs.readFileSync(sources.skill))) {
    throw new Error('Installed feynman SKILL.md differs from source');
  }
  if (!fs.readFileSync(settingsPath).equals(fs.readFileSync(sources.settings))) {
    throw new Error('Installed feynman settings reference differs from source');
  }
  return { path: installedPath, settingsPath };
}

function saveDiscoveryEvidence(
  output: string,
  discovery: Awaited<ReturnType<SkillDiscoveryRunner>>,
): void {
  fs.writeFileSync(path.join(output, 'native-skills-list.events.jsonl'), discovery.stdout);
  fs.writeFileSync(path.join(output, 'native-skills-list.stderr.txt'), discovery.stderr);
  writeJson(path.join(output, 'native-skills-list.status.json'), {
    status: discovery.status,
    error: discovery.error ?? null,
  });
  if (discovery.status !== 0 || discovery.error !== undefined) {
    throw new Error(
      `skills/list failed${discovery.error === undefined ? '' : `: ${discovery.error}`}`,
    );
  }
}

function recordNativeVerification(output: string, installed: InstalledSkill): void {
  writeJson(path.join(output, 'native-skill-verification.json'), {
    pluginId: NATIVE_PLUGIN_ID,
    installedSkillPath: installed.path,
    underIsolatedCodexHome: true,
    skillMatchesSource: true,
    settingsMatchSource: true,
    skillHash: fileHash(installed.path),
    settingsHash: fileHash(installed.settingsPath),
  });
}

export async function setupNative(
  paths: Readonly<{ packageRoot: string; output: string }>,
  home: IsolatedHome,
  deps: Readonly<{ runner: EvaluationCommandRunner; discover: SkillDiscoveryRunner }>,
): Promise<InstalledSkill> {
  checkedSetupCommand(deps.runner, paths.output, {
    stem: 'native-marketplace-add',
    command: 'codex',
    args: ['plugin', 'marketplace', 'add', paths.packageRoot, '--json'],
    home,
  });
  checkedSetupCommand(deps.runner, paths.output, {
    stem: 'native-plugin-add',
    command: 'codex',
    args: ['plugin', 'add', NATIVE_PLUGIN_ID, '--json'],
    home,
  });
  const discovery = await deps.discover(home.environment, home.home);
  saveDiscoveryEvidence(paths.output, discovery);
  const skill = path.join(paths.packageRoot, 'plugins', 'feynman', 'skills', 'feynman', 'SKILL.md');
  const settings = path.join(path.dirname(skill), 'references', 'settings.md');
  const installed = installedSkillFromDiscovery(discovery.result, home.codexHome, {
    skill,
    settings,
  });
  recordNativeVerification(paths.output, installed);
  return installed;
}

function verifyExtractedFiles(root: string, packageRoot: string): void {
  for (const [packagedPath, sourcePath] of PACKAGED_SOURCE_COMPARISONS) {
    const packaged = path.join(packageRoot, packagedPath);
    const source = path.join(root, sourcePath);
    if (!fs.existsSync(packaged) || !fs.readFileSync(packaged).equals(fs.readFileSync(source))) {
      throw new Error(`Packaged delivery differs from recorded source: ${packagedPath}`);
    }
  }
  if (!fs.existsSync(path.join(packageRoot, 'bin', PACKAGED_CLI_FILE))) {
    throw new Error('Packaged feynman CLI is missing');
  }
}

function recordPackageVerification(output: string, arm: Arm, tarballHash: string): void {
  writeJson(path.join(output, `${arm}-package-verification.json`), {
    tarballHash,
    extractedUnderIsolatedHome: true,
    skillMatchesSource: true,
    settingsMatchSource: true,
    rulesMatchSource: true,
    packagedCliPresent: true,
  });
}

export function extractPackagedArtifact(
  paths: Readonly<{ root: string; output: string }>,
  artifact: PackagedArtifact,
  context: Readonly<{ home: IsolatedHome; runner: EvaluationCommandRunner }>,
): string {
  const extractionRoot = path.join(context.home.home, 'artifact');
  fs.mkdirSync(extractionRoot, { mode: PRIVATE_DIR_MODE });
  runRecordedCommand(context.runner, paths.output, {
    stem: `${context.home.arm}-package-extract`,
    command: 'tar',
    args: ['-xzf', artifact.tarball, '-C', extractionRoot],
    options: {
      cwd: paths.root,
      encoding: 'utf8',
      env: context.home.environment,
      timeout: SETUP_TIMEOUT_MS,
      maxBuffer: MAX_BUFFER_BYTES,
    },
  });
  const packageRoot = path.join(extractionRoot, 'package');
  verifyExtractedFiles(paths.root, packageRoot);
  recordPackageVerification(paths.output, context.home.arm, artifact.tarballHash);
  return packageRoot;
}
