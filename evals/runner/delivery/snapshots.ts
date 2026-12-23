import fs from 'node:fs';
import path from 'node:path';

import { isRecord } from '../../../scripts/lib/is-record.ts';
import { fileHash } from '../generation/evidence.ts';

// Snapshots of an isolated Codex home, compared before and after setup and calls.
// The parameter types name only the fields read here, so this module does not
// import the delivery setup that uses it.
interface CodexHome {
  readonly codexHome: string;
}

interface SkillFiles {
  readonly path: string;
  readonly settingsPath: string;
}

const HOOKS_FILE = 'hooks.json';
const ACTIVE_FLAG_FILE = '.feynman-active';

function pathExists(file: string): boolean {
  return fs.existsSync(file);
}

export function baselineSnapshot(home: CodexHome): Readonly<Record<string, unknown>> {
  return {
    hooksPresent: pathExists(path.join(home.codexHome, HOOKS_FILE)),
    globalInstructionsPresent: pathExists(path.join(home.codexHome, 'AGENTS.md')),
    userSkillsPresent: pathExists(path.join(home.codexHome, 'skills')),
    feynmanStatePresent: pathExists(path.join(home.codexHome, '.feynman')),
    feynmanActivePresent: pathExists(path.join(home.codexHome, ACTIVE_FLAG_FILE)),
    pluginCachePresent: pathExists(path.join(home.codexHome, 'plugins', 'cache', 'feynman')),
  };
}

export function hookPreferenceSnapshot(home: CodexHome): Readonly<Record<string, unknown>> {
  const statePath = path.join(home.codexHome, '.feynman', 'state.json');
  const preferences = readHookPreferences(statePath);
  return {
    preferences,
    configHash: fileHash(path.join(home.codexHome, 'config.toml')),
    hooksHash: fileHash(path.join(home.codexHome, HOOKS_FILE)),
    activeFlagHash: fileHash(path.join(home.codexHome, ACTIVE_FLAG_FILE)),
  };
}

function readHookPreferences(statePath: string): unknown {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    return isRecord(parsed)
      ? {
          enabled: parsed.enabled,
          intensity: parsed.intensity,
          output_style: parsed.output_style,
        }
      : null;
  } catch {
    return null;
  }
}

export function nativeSnapshot(
  home: CodexHome,
  installed: SkillFiles,
): Readonly<Record<string, unknown>> {
  return {
    hooksPresent: pathExists(path.join(home.codexHome, HOOKS_FILE)),
    feynmanStatePresent: pathExists(path.join(home.codexHome, '.feynman')),
    feynmanActivePresent: pathExists(path.join(home.codexHome, ACTIVE_FLAG_FILE)),
    configHash: fileHash(path.join(home.codexHome, 'config.toml')),
    skillHash: fileHash(installed.path),
    settingsHash: fileHash(installed.settingsPath),
  };
}

export function sameSnapshot(
  left: Readonly<Record<string, unknown>>,
  right: Readonly<Record<string, unknown>>,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
