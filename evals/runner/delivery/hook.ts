import fs from 'node:fs';
import path from 'node:path';

import { parseLiteralShellCommand } from '../../../bin/adapters/codex-config.ts';
import { isRecord } from '../../../scripts/lib/is-record.ts';
import { type GenerationCall } from '../comparison/call-plan.ts';
import type { EvaluationCommandRunner } from '../evaluate.ts';
import { fileHash, readInjectionCount, sha256, writeJson } from '../generation/evidence.ts';
import { type HookTrustRunner, listedHooks } from './app-server.ts';
import { checkedSetupCommand, type IsolatedHome, PACKAGED_CLI_FILE } from './setup.ts';

const CAPTURE_ADAPTER_DIRECTORY = ['evals', 'runner', 'delivery'] as const;
const CAPTURE_ADAPTER_FILE = 'capture-evaluation-hook.ts';
const PRIVATE_FILE_MODE = 0o600;
const ADAPTER_EXEC_MODE = 0o500;
const ADAPTER_READONLY_MODE = 0o400;

export interface HookWrapper {
  readonly originalCommand: string;
  readonly wrappedCommand: string;
  readonly adapterPath: string;
  readonly adapterHash: string;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function readInstalledSessionStart(hooksPath: string): Readonly<{
  parsed: Readonly<Record<string, unknown>>;
  hooks: Readonly<Record<string, unknown>>;
  groups: readonly unknown[];
  originalCommand: string;
}> {
  const parsed: unknown = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
  if (!isRecord(parsed) || !isRecord(parsed.hooks)) {
    throw new Error('Installed hooks.json has no hooks object');
  }
  const groups: unknown = parsed.hooks.SessionStart;
  if (!Array.isArray(groups)) throw new Error('Installed hooks.json has no SessionStart groups');
  const commands = groups.flatMap((group): readonly string[] => {
    if (!isRecord(group) || !Array.isArray(group.hooks)) return [];
    return group.hooks.flatMap((hook): readonly string[] =>
      isRecord(hook) &&
      typeof hook.command === 'string' &&
      hook.command.includes('feynman-session-start.')
        ? [hook.command]
        : [],
    );
  });
  if (commands.length !== 1 || commands[0] === undefined) {
    throw new Error('Expected exactly one installed Feynman SessionStart command');
  }
  return { parsed, hooks: parsed.hooks, groups, originalCommand: commands[0] };
}

function freezeCaptureAdapter(
  root: string,
  output: string,
  home: IsolatedHome,
): Readonly<{ adapterPath: string; adapterHash: string }> {
  const adapterBytes = fs.readFileSync(
    path.join(root, ...CAPTURE_ADAPTER_DIRECTORY, CAPTURE_ADAPTER_FILE),
  );
  const adapterHash = sha256(adapterBytes);
  const adapterPath = path.join(
    home.home,
    'artifact',
    ...CAPTURE_ADAPTER_DIRECTORY,
    CAPTURE_ADAPTER_FILE,
  );
  fs.mkdirSync(path.dirname(adapterPath), { recursive: true });
  fs.writeFileSync(adapterPath, adapterBytes, { flag: 'wx', mode: ADAPTER_EXEC_MODE });
  const evidenceCopy = path.join(output, CAPTURE_ADAPTER_FILE);
  fs.writeFileSync(evidenceCopy, adapterBytes, { flag: 'wx', mode: ADAPTER_READONLY_MODE });
  if (fileHash(adapterPath) !== adapterHash || fileHash(evidenceCopy) !== adapterHash) {
    throw new Error('Frozen hook capture adapter differs from its source bytes');
  }
  return { adapterPath, adapterHash };
}

function replaceGroupCommand(
  groups: readonly unknown[],
  originalCommand: string,
  wrappedCommand: string,
): readonly unknown[] {
  return groups.map((group): unknown => {
    if (!isRecord(group) || !Array.isArray(group.hooks)) return group;
    const groupHooks: readonly unknown[] = group.hooks;
    return {
      ...group,
      hooks: groupHooks.map((hook): unknown =>
        isRecord(hook) && hook.command === originalCommand
          ? { ...hook, command: wrappedCommand }
          : hook,
      ),
    };
  });
}

/** Put the adapter in front of the hook: the shell sets the same environment and splits the words. */
function wrapHookCommand(originalCommand: string, adapterPath: string): string {
  const parsed = parseLiteralShellCommand(originalCommand);
  if (parsed === null) throw new Error('Unsupported shell syntax in hook command');
  const encodedCommand = Buffer.from(originalCommand).toString('base64url');
  return [
    ...Object.entries(parsed.env).map(([name, value]) => `${name}=${shellQuote(value)}`),
    ...[process.execPath, adapterPath, encodedCommand, parsed.executable, ...parsed.args].map(
      shellQuote,
    ),
  ].join(' ');
}

function installHookCaptureWrapper(root: string, output: string, home: IsolatedHome): HookWrapper {
  const hooksPath = path.join(home.codexHome, 'hooks.json');
  const { parsed, hooks, groups, originalCommand } = readInstalledSessionStart(hooksPath);
  const { adapterPath, adapterHash } = freezeCaptureAdapter(root, output, home);
  const wrappedCommand = wrapHookCommand(originalCommand, adapterPath);
  const wrappedGroups = replaceGroupCommand(groups, originalCommand, wrappedCommand);
  writeJson(hooksPath, { ...parsed, hooks: { ...hooks, SessionStart: wrappedGroups } });
  const wrapper: HookWrapper = { originalCommand, wrappedCommand, adapterPath, adapterHash };
  writeJson(path.join(output, 'hook-capture-wrapper.json'), wrapper);
  return wrapper;
}

function verifyHookTrust(
  output: string,
  trust: Awaited<ReturnType<HookTrustRunner>>,
  wrapper: HookWrapper,
): void {
  fs.writeFileSync(path.join(output, 'hook-trust.events.jsonl'), trust.stdout);
  fs.writeFileSync(path.join(output, 'hook-trust.stderr.txt'), trust.stderr);
  writeJson(path.join(output, 'hook-trust.status.json'), {
    status: trust.status,
    error: trust.error ?? null,
  });
  if (trust.status !== 0 || trust.error !== undefined) {
    throw new Error(`Hook trust failed${trust.error === undefined ? '' : `: ${trust.error}`}`);
  }
  const sessionStartHooks = listedHooks(trust.verified).filter(
    (hook) => hook.eventName === 'sessionStart' && hook.command === wrapper.wrappedCommand,
  );
  const trustedCount = sessionStartHooks.filter((hook) => hook.trustStatus === 'trusted').length;
  if (sessionStartHooks.length === 0 || trustedCount !== sessionStartHooks.length) {
    throw new Error('Hook trust verification did not prove every SessionStart hook trusted');
  }
  writeJson(path.join(output, 'hook-trust-verification.json'), {
    sessionStartHooks: sessionStartHooks.length,
    trustedSessionStartHooks: trustedCount,
    allSessionStartHooksTrusted: true,
  });
}

function verifyHookInstallFiles(codexHome: string, output: string): void {
  if (
    !fs.existsSync(path.join(codexHome, 'hooks.json')) ||
    !fs.existsSync(path.join(codexHome, '.feynman', 'state.json')) ||
    !fs.existsSync(path.join(codexHome, '.feynman-active'))
  ) {
    throw new Error('Hook install did not create its isolated hook and state files');
  }
  writeJson(path.join(output, 'hook-install-verification.json'), {
    hooksFeatureEnabled: true,
    hooksPresent: true,
    statePresent: true,
    activeFlagPresent: true,
    injectionsBeforeRequests: readInjectionCount(codexHome),
  });
}

export async function setupHook(
  paths: Readonly<{ root: string; packageRoot: string; output: string }>,
  home: IsolatedHome,
  deps: Readonly<{ runner: EvaluationCommandRunner; trustHooks: HookTrustRunner }>,
): Promise<HookWrapper> {
  fs.appendFileSync(path.join(home.codexHome, 'config.toml'), 'hooks = true\n', {
    mode: PRIVATE_FILE_MODE,
  });
  checkedSetupCommand(deps.runner, paths.output, {
    stem: 'hook-install',
    command: process.execPath,
    args: [path.join(paths.packageRoot, 'bin', PACKAGED_CLI_FILE), 'install'],
    home,
  });
  verifyHookInstallFiles(home.codexHome, paths.output);
  const wrapper = installHookCaptureWrapper(paths.root, paths.output, home);
  verifyHookTrust(paths.output, await deps.trustHooks(home.environment, home.home), wrapper);
  return wrapper;
}

export function applySetting(
  packageRoot: string,
  output: string,
  context: Readonly<{
    call: GenerationCall;
    home: IsolatedHome;
    runner: EvaluationCommandRunner;
  }>,
): void {
  const { call, home, runner } = context;
  if (call.setting === null) return;
  checkedSetupCommand(runner, output, {
    stem: `${call.id}-set-intensity`,
    command: process.execPath,
    args: [path.join(packageRoot, 'bin', PACKAGED_CLI_FILE), 'state', call.setting.intensity],
    home,
  });
  checkedSetupCommand(runner, output, {
    stem: `${call.id}-set-style`,
    command: process.execPath,
    args: [
      path.join(packageRoot, 'bin', PACKAGED_CLI_FILE),
      'state',
      'style',
      call.setting.outputStyle,
    ],
    home,
  });
}
