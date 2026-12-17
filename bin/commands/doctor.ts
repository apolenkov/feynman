import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  codexConfig,
  extractHookScriptPath,
  inspectJsonConfig,
  isSessionStartHookCommand,
  type ValidatedCodexConfig,
} from '../adapters/codex-config.ts';
import { readState } from '../adapters/state-store.ts';
import { c } from '../cli/ansi.ts';
import { printFrame } from '../cli/frame.ts';

const HOME = os.homedir();
const RULES_PATH = path.resolve(import.meta.dirname, '..', '..', 'rules', 'feynman-contract.md');

interface DoctorCheck {
  readonly label: string;
  readonly pass: boolean;
  readonly info?: boolean;
}

function renderCheck(check: DoctorCheck): string {
  if (check.info === true) return c.dim(`[INFO] ${check.label}`);
  return check.pass ? c.green(`[OK]   ${check.label}`) : c.red(`[FAIL] ${check.label}`);
}

function renderDoctorReport(checks: readonly DoctorCheck[]): void {
  printFrame('feynman doctor Codex', checks.map(renderCheck));
  const failCount = checks.filter((check) => check.info !== true && !check.pass).length;
  console.log(
    failCount === 0 ? c.green('Status: OK') : c.red(`Status: ISSUES (${String(failCount)})`),
  );
}

function findSessionHookPath(settings: ValidatedCodexConfig): string | null {
  const hook = (settings.hooks?.['SessionStart'] ?? [])
    .flatMap((group) => group.hooks)
    .find((candidate) => isSessionStartHookCommand(candidate['command']));
  if (!hook) return null;
  const command = hook['command'];
  if (typeof command !== 'string') return null;
  return (
    extractHookScriptPath(command, 'feynman-session-start.ts') ??
    extractHookScriptPath(command, 'feynman-session-start.js')
  );
}

function isReadable(filePath: string | null): boolean {
  if (filePath === null) return false;
  try {
    fs.accessSync(filePath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function isNonEmptyFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).size > 0;
  } catch {
    return false;
  }
}

function stateDoctorChecks(
  rootDir: string,
  statePath: string,
  flagPath: string,
): readonly DoctorCheck[] {
  const state = readState(rootDir);
  const stateOk = state !== null && 'enabled' in state;
  const enabled = state?.['enabled'] === true;
  const recovery = fs.existsSync(statePath + '.bak')
    ? [
        {
          label: 'state.json recovered from corruption (backup: state.json.bak)',
          pass: true,
          info: true,
        },
      ]
    : [];
  return [
    { label: 'state.json valid (has enabled field)', pass: stateOk },
    ...recovery,
    {
      label: enabled
        ? '.feynman-active flag present when enabled'
        : '.feynman-active flag absent when disabled',
      pass: enabled === fs.existsSync(flagPath),
    },
  ];
}

function collectDoctorChecks(): readonly DoctorCheck[] {
  const tc = codexConfig();
  const settingsExists = fs.existsSync(tc.settingsPath);
  const settings = settingsExists ? inspectJsonConfig(tc.settingsPath) : null;
  const hookPath = settings?.kind === 'ok' ? findSessionHookPath(settings.config) : null;
  const invalidConfig =
    settings?.kind === 'error'
      ? [{ label: `hook config invalid: ${settings.message}`, pass: false }]
      : [];
  return [
    { label: `${tc.settingsPath.replace(HOME, '~')} present`, pass: settingsExists },
    ...invalidConfig,
    { label: 'hook registered (feynman-session-start in SessionStart)', pass: hookPath !== null },
    { label: 'session hook script file exists and is readable', pass: isReadable(hookPath) },
    { label: 'rules/feynman-contract.md exists and non-empty', pass: isNonEmptyFile(RULES_PATH) },
    ...stateDoctorChecks(tc.rootDir, tc.statePath, tc.flagPath),
  ];
}

export function cmdDoctor(opts: Readonly<{ noExit?: boolean }> = {}): void {
  renderDoctorReport(collectDoctorChecks());
  if (opts.noExit !== true) process.exit(0);
}
